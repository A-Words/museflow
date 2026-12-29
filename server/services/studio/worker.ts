import { database, transaction } from '../db.js'
import { generate, mode, provider } from '../ai/index.js'
import { price } from '../accounts/index.js'
import { finish, inputs, record } from './tasks.js'
import { save, erase, loadFile } from './storage.js'
import { sleeve } from './cover.js'
import type { Proposal } from '../../../shared/contracts/studio.js'

async function claim(taskId?: string) {
  return transaction(async (c) => {
    // A lost heartbeat permits polling an existing job, never blind re-submission.
    const task = (await c.query(`select t.*,a.provider_request_id from generation_tasks t
      join credit_reservations r on r.task_id=t.id and r.state='held'
      left join task_attempts a on a.task_id=t.id and a.attempt_no=1
      where t.source_mode=$1 and ($2::uuid is null or t.id=$2) and (t.status='queued' or (t.status='running' and t.updated_at<now()-interval '2 minutes'))
      order by t.created_at limit 1 for update of t skip locked`, [mode, taskId])).rows[0]
    if (!task) return
    const { id, owner_id: owner, tool_name: tool } = task
    const input: Proposal = task.input_snapshot
    if (task.status === 'running' && !task.provider_request_id && mode === 'real') {
      await finish(c, id, 'unknown', 'DISPATCH_UNCONFIRMED')
      return
    }
    const active = (await c.query("select id from users where id=$1 and status='active'", [owner])).rowCount
    const refs = await inputs(c, owner, input).catch((e) => {
      if (!e.statusCode) throw e
    })
    if (!active || !refs || !(await price(c, tool)).enabled || task.provider_snapshot.name !== provider(tool, input.voiceId)) {
      await finish(c, id, 'cancelled', 'PERMISSION_CHANGED')
      return
    }
    const version = (await c.query("update generation_tasks set status='running',version=version+1,updated_at=now() where id=$1 returning version", [id])).rows[0].version
    await c.query(`insert into task_attempts(task_id,attempt_no,dispatch_phase,provider_request_key)
      values($1,1,'dispatching',$2) on conflict(task_id,attempt_no) do nothing`, [id, id])
    await record(c, id, task.status, 'running')
    return { id, owner, input, refs, version, job: task.provider_request_id }
  })
}

export async function executeNext(taskId?: string) {
  const task = await claim(taskId)
  if (!task) return
  const { id, owner, input, refs: { source, voice, reference }, version } = task
  const pool = database().pool
  const heartbeat = setInterval(() => {
    pool.query("update generation_tasks set updated_at=now() where id=$1 and status='running' and version=$2", [id, version]).catch(() => {})
  }, 20000)
  let file: string | undefined
  let coverKey: string | undefined
  try {
    const result = await generate({
      reference: reference ? { audio: await loadFile(reference.storage_key), mime: reference.mime_type } : undefined,
      ...input, voice, lyrics: source?.text_content, mime: source?.mime_type,
      audio: source?.storage_key ? await loadFile(source.storage_key) : undefined,
    }, async (job) => {
      await transaction(async (c) => {
        // An acceptance may arrive after a timeout. Preserve the first ID for reconciliation.
        const accepted = await c.query(`update task_attempts set provider_request_id=$2,dispatch_phase='accepted'
          where task_id=$1 and provider_request_id is null`, [id, job])
        if (accepted.rowCount && input.tool === 'voice.clone') {
          await c.query('update voice_permissions set external_id=$2 where task_id=$1 and external_id is null', [id, job])
        }
      })
    }, task.job || undefined)
    const remote = result.voice
    if (result.audio) file = await save(result.audio)
    const art = input.tool.startsWith('music.') ? sleeve(id) : null
    if (art) coverKey = await save(art)
    if (!file && !result.text) throw new Error('Missing result')
    const delivered = await transaction(async (c) => {
      const active = (await c.query("select id from generation_tasks where id=$1 and status='running' and version=$2 for update", [id, version])).rowCount
      if (!active) return false
      await inputs(c, owner, input)
      const kind = remote ? 'voice' : result.text ? 'lyrics' : 'audio'
      const tags = [input.style || input.prompt.match(/民谣|国风|爵士|电子|流行|摇滚/)?.[0] || '原创', input.tool]
      const cover = art ? (await c.query(`insert into assets(owner_id,task_id,output_slot,kind,title,storage_key,mime_type,bytes,source_mode,status)
        values($1,$2,'sleeve','cover',$3,$4,'image/svg+xml',$5,$6,'ready') returning id`,
      [owner, id, input.title + ' · 封面', coverKey, art.length, mode])).rows[0].id : null
      await c.query(`insert into assets(owner_id,task_id,output_slot,kind,title,storage_key,text_content,mime_type,bytes,tags,source_mode,parent_asset_id,cover_asset_id,status)
        values($1,$2,'primary',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ready')`,
      [owner, id, kind, input.title, file, result.text, result.mime, result.audio?.length, JSON.stringify(tags), mode, input.sourceId || input.voiceId, cover])
      if (remote) await c.query('update voice_permissions set external_id=$2 where task_id=$1', [id, remote])
      await finish(c, id, 'succeeded')
      return true
    })
    if (delivered) {
      file = undefined
      coverKey = undefined
    }
  }
  catch (error) {
    const { unknownOutcome: unknown, connectionFailed } = (error ?? {}) as { unknownOutcome?: boolean, connectionFailed?: boolean }
    const code = unknown ? 'PROVIDER_UNKNOWN' : connectionFailed ? 'PROVIDER_UNREACHABLE' : 'GENERATION_FAILED'
    console.warn('[studio]', id, input.tool, code)
    await transaction(async (c) => {
      if ((await c.query('select id from generation_tasks where id=$1 and version=$2 for update', [id, version])).rowCount) {
        await finish(c, id, unknown ? 'unknown' : 'failed', code)
      }
    })
  }
  finally {
    clearInterval(heartbeat)
    if (file) await erase(file)
    if (coverKey) await erase(coverKey)
  }
}
