import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { tools, type StudioState } from '../../../shared/contracts/studio.js'
import { initialize, prices, problem } from './credits.js'

const reason = z.string().trim().min(1).max(500)
const userId = z.string().min(1).max(256)
const credits = z.int().min(0).max(1000000)
export const adminSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('admin.adjust'), userId, currency: z.enum(['creation', 'voice']),
    amount: z.int().min(-1000000).max(1000000).refine(v => v !== 0), reason, requestId: z.uuid() }),
  z.object({ action: z.literal('admin.user'), userId, enabled: z.boolean(), reason }),
  z.object({ action: z.literal('admin.tool'), tool: z.enum(tools), amount: credits.min(1), enabled: z.boolean(), reason }),
  z.object({ action: z.literal('admin.grants'), creation: credits, voice: credits, reason }),
])

type AdminData = Omit<NonNullable<StudioState['admin']>, 'tasks'>

export async function adminState(c: PoolClient): Promise<AdminData> {
  const users = await c.query(`SELECT u.id,u.name,u.email,u.status,u.role,
      coalesce(max(a.available) filter(where currency='creation'),0)::float8 creation,
      coalesce(max(a.available) filter(where currency='voice'),0)::float8 voice
    FROM users u LEFT JOIN credit_accounts a ON a.owner_id=u.id
    GROUP BY u.id ORDER BY u.created_at DESC`)
  const audit = await c.query(`SELECT action,actor_id "actorId",target_id "targetId",reason,created_at "createdAt"
    FROM audit_logs ORDER BY created_at DESC LIMIT 100`)
  const grants = await c.query(`SELECT
    coalesce(max(value) filter(where key='grant.creation'),100) creation,
    coalesce(max(value) filter(where key='grant.voice'),100) voice FROM studio_settings`)
  return { users: users.rows, audit: audit.rows, tools: await prices(c), grants: grants.rows[0] }
}

export async function adminAction(c: PoolClient, actor: string, input: Record<string, unknown>) {
  const result = adminSchema.safeParse(input)
  if (!result.success) problem(400, '请检查操作参数并填写原因')
  const data = result.data
  // Serialize low-frequency admin writes, including price version increments.
  await c.query('SELECT pg_advisory_xact_lock(77720,7)')
  const actorRow = await c.query("SELECT 1 FROM users WHERE id=$1 AND role='admin' AND status='active'", [actor])
  if (!actorRow.rowCount) problem(403, '需要管理员权限')
  if ('userId' in data) {
    if (!(await c.query('SELECT 1 FROM users WHERE id=$1', [data.userId])).rowCount) problem(404, '找不到用户')
  }
  switch (data.action) {
    case 'admin.adjust': {
      const key = 'adjust:' + actor + ':' + data.requestId
      const prior = (await c.query(`SELECT e.owner_id,a.currency,e.available_delta,e.reason
        FROM credit_entries e JOIN credit_accounts a ON a.id=e.account_id WHERE operation_key=$1`, [key])).rows[0]
      if (prior) {
        if (prior.owner_id !== data.userId || prior.currency !== data.currency
          || Number(prior.available_delta) !== data.amount || prior.reason !== data.reason) problem(409, '请求编号已使用')
        return
      }
      await initialize(c, data.userId)
      const account = await c.query(`UPDATE credit_accounts SET available=available+$3,version=version+1,updated_at=now()
        WHERE owner_id=$1 AND currency=$2 AND available+$3>=0 RETURNING id`, [data.userId, data.currency, data.amount])
      if (!account.rowCount) problem(409, '调整后余额不能为负')
      await c.query(`INSERT INTO credit_entries(owner_id,account_id,kind,available_delta,held_delta,operation_key,operator_id,reason)
        VALUES ($1,$2,'adjust',$3,0,$4,$5,$6)`, [data.userId, account.rows[0].id, data.amount, key, actor, data.reason])
      break
    }
    case 'admin.user':
      if (data.userId === actor && !data.enabled) problem(409, '不能停用自己')
      await c.query('UPDATE users SET status=$1,updated_at=now() WHERE id=$2', [data.enabled ? 'active' : 'disabled', data.userId])
      if (!data.enabled) await c.query('DELETE FROM sessions WHERE user_id=$1', [data.userId])
      break
    case 'admin.grants':
      await c.query(`INSERT INTO studio_settings(key,value) VALUES ('grant.creation',$1),('grant.voice',$2)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [data.creation, data.voice])
      break
    case 'admin.tool': {
      const rule = await c.query(`INSERT INTO price_rules(tool_name,version,currency,specification,amount,active_from)
        SELECT tool_name,version+1,currency,specification,$2,now() FROM price_rules
        WHERE tool_name=$1 ORDER BY version DESC LIMIT 1`, [data.tool, data.amount])
      const tool = await c.query(`INSERT INTO tool_configs(tool_name,version,enabled,input_schema_version,capabilities,provider_kind,provider_ref)
        SELECT tool_name,version+1,$2,input_schema_version,capabilities,provider_kind,provider_ref FROM tool_configs
        WHERE tool_name=$1 ORDER BY version DESC LIMIT 1`, [data.tool, data.enabled])
      if (!rule.rowCount || !tool.rowCount) problem(409, '工具尚未初始化')
      break
    }
  }
  const target = 'userId' in data ? ['user', data.userId] : 'tool' in data ? ['tool', data.tool] : ['settings', 'grants']
  await c.query(`INSERT INTO audit_logs(actor_id,action,target_type,target_id,reason,change_summary,request_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`, [actor, data.action, ...target, data.reason, data, 'requestId' in data ? data.requestId : randomUUID()])
}
