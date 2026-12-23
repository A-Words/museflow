import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'

it.skipIf(process.env.RUN_ACCOUNTS_DB !== '1')('retries orphan deletion but protects the voice delivered by a takeover', async () => {
  const url = process.env.TEST_DATABASE_URL
  if (!url || !/test/i.test(new URL(url).pathname)) throw new Error('Use a migrated TEST_DATABASE_URL')
  vi.stubEnv('MUSEFLOW_MODE', 'mock')
  vi.stubEnv('NUXT_DATABASE_URL', url)
  const ai = await import('../../server/services/ai/index.js')
  const storage = await import('../../server/services/studio/storage.js')
  const { database, transaction } = await import('../../server/services/db.js')
  const { propose, confirm, finish } = await import('../../server/services/studio/tasks.js')
  const { executeNext } = await import('../../server/services/studio/worker.js')
  const { cleanupVoice } = await import('../../server/services/studio/cleanup.js')
  const { initialize } = await import('../../server/services/accounts/credits.js')
  const db = database()
  const owner = randomUUID()
  const remove = vi.spyOn(ai, 'deleteVoice').mockResolvedValue()
  const generate = vi.spyOn(ai, 'generate')
  vi.spyOn(storage, 'save').mockImplementation(async () => randomUUID())
  vi.spyOn(storage, 'erase').mockResolvedValue()
  try {
    await db.pool.query('insert into users(id,name,email) values($1,$1,$2)', [owner, owner + '@example.test'])
    await initialize(db.pool, owner)
    const sourceId = (await db.pool.query(`insert into assets(owner_id,kind,title,source_mode,status)
      values($1,'sample','test','mock','ready') returning id`, [owner])).rows[0].id
    async function enqueue() {
      const { conversationId } = await propose(owner, { tool: 'voice.clone', prompt: '克隆', consent: true, sourceId })
      const quote = (await db.pool.query('select q.id from quotes q join tool_calls t on q.tool_call_id=t.id where t.conversation_id=$1', [conversationId])).rows[0].id
      await transaction(c => confirm(c, owner, quote))
      return (await db.pool.query('select id from generation_tasks where quote_id=$1', [quote])).rows[0].id
    }
    const failed = await enqueue()
    generate.mockImplementationOnce(async (_, accepted) => {
      await accepted('mock-orphan')
      throw Object.assign(new Error('preview timeout'), { unknownOutcome: true })
    })
    await executeNext(failed)
    expect((await db.pool.query('select status from generation_tasks where id=$1', [failed])).rows[0].status).toBe('unknown')
    await transaction(c => finish(c, failed, 'failed', 'ADMIN_RELEASE'))
    remove.mockRejectedValueOnce(new Error('offline'))
    await Promise.all([cleanupVoice(failed), cleanupVoice(failed)])
    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith('mock-orphan')
    await db.pool.query("update task_events set created_at=now()-interval '6 minutes' where task_id=$1 and actor='voice.cleanup'", [failed])
    await cleanupVoice(failed)
    await cleanupVoice(failed)
    expect(remove).toHaveBeenCalledTimes(2)
    expect((await db.pool.query('select external_id from voice_permissions where task_id=$1', [failed])).rows[0].external_id).toBeNull()

    const stale = await enqueue()
    const output = { voice: 'mock-shared', mime: 'audio/wav', audio: Buffer.from('audio') }
    generate.mockImplementationOnce(async (_, accepted) => {
      await accepted(output.voice)
      await db.pool.query("update generation_tasks set updated_at=now()-interval '5 minutes' where id=$1", [stale])
      await executeNext(stale)
      return output
    }).mockResolvedValueOnce(output)
    await executeNext(stale)
    expect(generate.mock.calls.at(-1)?.[2]).toBe(output.voice)
    await cleanupVoice(stale)
    expect(remove).not.toHaveBeenCalledWith(output.voice)
    expect((await db.pool.query("select id from assets where task_id=$1 and status='ready'", [stale])).rowCount).toBe(1)
    expect((await db.pool.query('select external_id from voice_permissions where task_id=$1', [stale])).rows[0].external_id).toBe(output.voice)
  }
  finally {
    await db.close()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  }
}, 30000)
