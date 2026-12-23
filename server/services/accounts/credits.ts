import type { Pool, PoolClient } from 'pg'
import type { Price, StudioState } from '../../../shared/contracts/studio.js'

export function problem(statusCode: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode, data: { message } })
}

// The signup hook and a first session read may race. Only newly inserted
// accounts produce ledger entries. Both currencies use one statement snapshot.
export async function initialize(c: PoolClient | Pool, owner: string) {
  await c.query(`
    WITH created AS (
      INSERT INTO credit_accounts(owner_id,currency,available)
      SELECT $1,k,coalesce(s.value,100)
      FROM unnest(array['creation','voice']) k
      LEFT JOIN studio_settings s ON s.key='grant.'||k
      ORDER BY k ON CONFLICT(owner_id,currency) DO NOTHING
      RETURNING id,owner_id,available
    )
    INSERT INTO credit_entries(owner_id,account_id,kind,available_delta,held_delta,operation_key,reason)
    SELECT owner_id,id,'grant',available,0,'grant:'||id,'注册赠送' FROM created`, [owner])
}

export async function wallet(c: PoolClient, owner: string): Promise<StudioState['wallet']> {
  const balances = await c.query(`SELECT currency,available::float8,held::float8
    FROM credit_accounts WHERE owner_id=$1 ORDER BY currency`, [owner])
  const entries = await c.query(`SELECT e.id,e.kind,a.currency,e.available_delta::float8 "availableDelta",
    e.held_delta::float8 "heldDelta",e.reason,e.task_id "taskId",e.created_at "createdAt"
    FROM credit_entries e JOIN credit_accounts a ON a.id=e.account_id
    WHERE e.owner_id=$1 ORDER BY e.created_at DESC,e.id DESC`, [owner])
  return { balances: balances.rows, entries: entries.rows }
}

export async function prices(c: PoolClient): Promise<Price[]> {
  return (await c.query(`SELECT DISTINCT ON (p.tool_name) p.tool_name tool,p.currency,
      p.amount::int,p.version,t.enabled
    FROM price_rules p JOIN tool_configs t USING(tool_name)
    WHERE p.active_from<=now()
    ORDER BY p.tool_name,p.version DESC,t.version DESC`)).rows
}

export async function price(c: PoolClient, tool: string) {
  const row = (await prices(c)).find(p => p.tool === tool)
  if (!row) problem(409, '此工具尚未配置价格')
  return row
}

// All mutations below must run inside the caller's task transaction.
export async function hold(c: PoolClient, owner: string, taskId: string, currency: string, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) problem(400, '无效报价')
  const reserved = await c.query(`INSERT INTO credit_reservations(owner_id,task_id,account_id,amount)
    SELECT $1,$2,id,$4 FROM credit_accounts WHERE owner_id=$1 AND currency=$3
    ON CONFLICT(task_id) DO NOTHING RETURNING id,account_id`, [owner, taskId, currency, amount])
  if (!reserved.rowCount) {
    const existing = await c.query(`SELECT 1 FROM credit_reservations r JOIN credit_accounts a ON r.account_id=a.id
      WHERE r.owner_id=$1 AND r.task_id=$2 AND a.currency=$3 AND r.amount=$4 AND r.state='held'`,
    [owner, taskId, currency, amount])
    if (!existing.rowCount) problem(409, '冻结记录冲突')
    return
  }
  const { id, account_id } = reserved.rows[0]
  const updated = await c.query(`UPDATE credit_accounts SET available=available-$2,held=held+$2,
    version=version+1,updated_at=now() WHERE id=$1 AND available>=$2`, [account_id, amount])
  if (!updated.rowCount) problem(409, '可用积分不足')
  await c.query(`INSERT INTO credit_entries(owner_id,account_id,task_id,reservation_id,kind,available_delta,held_delta,operation_key)
    VALUES ($1,$2,$3,$4,'hold',-$5::bigint,$5,$6)`, [owner, account_id, taskId, id, amount, 'hold:' + taskId])
}

export async function settle(c: PoolClient, taskId: string, capture: boolean) {
  const state = capture ? 'captured' : 'released'
  const reservation = await c.query(`UPDATE credit_reservations SET state=$2,finalized_at=now()
    WHERE task_id=$1 AND state='held' RETURNING *`, [taskId, state])
  if (!reservation.rowCount) {
    const matching = await c.query('SELECT 1 FROM credit_reservations WHERE task_id=$1 AND state=$2', [taskId, state])
    if (!matching.rowCount) problem(409, '任务结算状态冲突')
    return
  }
  const { id, owner_id, account_id, amount } = reservation.rows[0]
  const refund = capture ? 0 : amount
  await c.query(`UPDATE credit_accounts SET available=available+$2,held=held-$3,
    version=version+1,updated_at=now() WHERE id=$1`, [account_id, refund, amount])
  await c.query(`INSERT INTO credit_entries(owner_id,account_id,task_id,reservation_id,kind,available_delta,held_delta,operation_key)
    VALUES ($1,$2,$3,$4,$5,$6,-$7::bigint,$8)`,
  [owner_id, account_id, taskId, id, capture ? 'capture' : 'release', refund, amount, 'final:' + taskId])
}
