import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { transaction } from '../services/db'
import { identity, asset, check } from '../services/studio/common'
import { adminAction } from '../services/accounts'
import { confirm, finish, propose } from '../services/studio/tasks'
import { erase } from '../services/studio/storage'
import { collection } from '../services/studio/library'
import { deleteVoice } from '../services/ai'

export default defineEventHandler(async (event) => {
  const user = await identity(event)
  const owner = user.id
  check(getHeader(event, 'content-type')?.startsWith('application/json'), '请提交 JSON 数据', 415)
  const body = await readBody<Record<string, unknown>>(event)
  const action = body?.action
  check(typeof action === 'string', '操作无效')
  if (action === 'chat') return propose(owner, body)
  const remove: string[] = []
  let voice: string | undefined
  await transaction(async (c) => {
    if (action.startsWith('admin.')) {
      check(user.role === 'admin', '需要管理员权限', 403)
      if (action !== 'admin.release') return adminAction(c, owner, body)
      check(z.uuid().safeParse(body.id).success && typeof body.reason === 'string' && body.reason.trim(), '请填写核对原因')
      const t = (await c.query("select id from generation_tasks where id=$1 and status='unknown' for update", [body.id])).rows[0]
      check(t, '任务无需核对', 409)
      await finish(c, t.id, 'failed', 'ADMIN_RELEASE')
      await c.query(`insert into audit_logs(actor_id,action,target_type,target_id,reason,change_summary,request_id)
        values($1,'admin.release','task',$2,$3,'{"status":"failed"}',$4)`, [owner, t.id, body.reason, randomUUID()])
      return
    }
    if (action === 'personalize') {
      check(typeof body.enabled === 'boolean', '参数无效')
      await c.query('update users set personalization_enabled=$1 where id=$2', [body.enabled, owner])
      return
    }
    const id = body.id
    check(typeof id === 'string', '缺少目标')
    if (action === 'favorite') {
      if (!collection.some(item => item.id === id)) {
        check(z.uuid().safeParse(id).success, '编号无效')
        await asset(c, owner, id)
      }
      const deleted = await c.query('delete from favorites where owner=$1 and item=$2', [owner, id])
      if (!deleted.rowCount) await c.query('insert into favorites(owner,item) values($1,$2) on conflict do nothing', [owner, id])
      return
    }
    check(z.uuid().safeParse(id).success, '编号无效')
    if (action === 'confirm') return confirm(c, owner, id)
    if (action === 'cancel') {
      check((await c.query("select id from generation_tasks where id=$1 and owner_id=$2 and status='queued' for update", [id, owner])).rowCount, '仅能取消排队任务', 409)
      await finish(c, id, 'cancelled')
      return
    }
    const a = await asset(c, owner, id, action === 'delete')
    if (action === 'rename') {
      check(typeof body.title === 'string' && body.title.trim() && body.title.length <= 180, '请输入作品名称')
      await c.query('update assets set title=$1 where id=$2', [body.title.trim(), id])
      return
    }
    if (action === 'cover') {
      check(typeof body.coverId === 'string' && z.uuid().safeParse(body.coverId).success && (await asset(c, owner, body.coverId)).kind === 'cover' && a.kind === 'audio', '请选择封面和音频')
      await c.query('update assets set cover_asset_id=$1 where id=$2', [body.coverId, id])
      return
    }
    check(action === 'delete' || (action === 'revoke' && a.kind === 'voice'), '操作无效')
    if (a.kind === 'voice') {
      const permission = (await c.query('update voice_permissions set revoked_at=coalesce(revoked_at,now()) where task_id=$1 returning *', [a.task_id])).rows[0]
      const affected = await c.query(`with recursive children as (
          select id from assets where id=$1 union select a.id from assets a join children d on a.parent_asset_id=d.id
        ) update assets set status='revoked' where id in (select id from children) and deleted_at is null returning id`, [id])
      const ids = affected.rows.map(r => r.id)
      const tasks = await c.query(`select id from generation_tasks where owner_id=$1 and status in ('queued','running','unknown') and
        (input_snapshot->>'voiceId'=any($2::text[]) or input_snapshot->>'sourceId'=any($2::text[])) for update`, [owner, ids])
      for (const t of tasks.rows) await finish(c, t.id, 'cancelled', 'AUTHORIZATION_REVOKED')
      if (action === 'revoke') return
      voice = permission?.external_id
      if (permission) {
        // Confirmation locks the same sample. Re-read references after acquiring the lock
        // so concurrent confirmations and deletions cannot race the last reference.
        await c.query("select id from assets where id=$1 and owner_id=$2 and kind='sample' for update", [permission.source_id, owner])
        const samples = await c.query(`update assets set deleted_at=now(),status='deleted'
          where id=$1 and owner_id=$2 and kind='sample' and deleted_at is null
          and not exists (
            select 1 from voice_permissions v join generation_tasks t on t.id=v.task_id
            where v.source_id=$1 and t.id<>$3 and t.tool_name='voice.clone' and (
              t.status in ('queued','running','unknown') or exists (
                select 1 from assets a where a.task_id=t.id and a.kind='voice'
                  and a.deleted_at is null and a.status<>'deletion_pending'
              )
            )
          ) returning storage_key`, [permission.source_id, owner, a.task_id])
        for (const sample of samples.rows) remove.push(sample.storage_key)
      }
    }
    await c.query('update assets set cover_asset_id=null where cover_asset_id=$1', [id])
    await c.query(`update assets set status=$2::varchar,deleted_at=case when $2::varchar='deleted' then now() end,text_content=null where id=$1`, [id, voice ? 'deletion_pending' : 'deleted'])
    if (a.storage_key) remove.push(a.storage_key)
  })
  for (const key of remove) await erase(key)
  if (voice) {
    try {
      await deleteVoice(voice)
      await transaction(async (c) => {
        await c.query("update assets set deleted_at=now(),status='deleted' where id=$1 and status='deletion_pending'", [body.id])
      })
    }
    catch { return { ok: true, pending: true } }
  }
  return { ok: true }
})
