import { randomUUID } from 'node:crypto'
import { deleteVoice, mode, provider } from '../ai/index.js'
import { transaction } from '../db.js'

// A failed or unconfirmed clone cannot be delivered by a worker anymore.
// The saved external ID is the durable work item, independent of credit settlement.
export async function cleanupVoice(taskId?: string) {
  const pending = await transaction(async (c) => {
    const { rows } = await c.query<{ id: string, external_id: string, status: string }>(`
      select t.id,v.external_id,t.status from voice_permissions v
      join generation_tasks t on t.id=v.task_id
      where t.tool_name='voice.clone' and t.source_mode=$1 and t.provider_snapshot->>'name'=$2
        and ($3::uuid is null or t.id=$3) and v.external_id is not null
        and t.status in ('unknown','failed','cancelled')
        and not exists (select 1 from assets where task_id=t.id and kind='voice')
        and not exists (select 1 from task_events e where e.task_id=t.id
          and e.actor='voice.cleanup' and e.created_at > now()-interval '5 minutes')
      order by t.updated_at limit 1 for update of t,v skip locked`, [mode, provider('voice.clone'), taskId])
    const job = rows[0]
    if (!job) return
    // READ COMMITTED may have taken the candidate snapshot before a competing
    // transaction recorded its lease. Check again under the task lock.
    const leased = await c.query(`select 1 from task_events where task_id=$1
      and actor='voice.cleanup' and created_at > now()-interval '5 minutes'`, [job.id])
    if (leased.rowCount) return
    // Lease survives restarts. A provider timeout is shorter than this retry interval.
    await c.query(`insert into task_events(task_id,event_key,from_status,to_status,actor)
      values($1,$2,$3,$3,'voice.cleanup')`, [job.id, randomUUID(), job.status])
    return job
  })
  if (!pending) return
  try {
    await deleteVoice(pending.external_id)
  }
  catch {
    console.warn('Remote voice deletion pending for task', pending.id)
    return
  }
  await transaction(async (c) => {
    await c.query(`update voice_permissions set external_id=null,revoked_at=coalesce(revoked_at,now())
      where task_id=$1 and external_id=$2`, [pending.id, pending.external_id])
  })
}
