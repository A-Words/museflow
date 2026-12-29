import { randomUUID } from 'node:crypto'
import { it, expect, vi } from 'vitest'

it.skipIf(process.env.RUN_ACCOUNTS_DB !== '1')('delivers a clone, reuses its private sample and converts authorized vocals', async () => {
  const url = process.env.TEST_DATABASE_URL
  if (!url || !/test/i.test(new URL(url).pathname)) throw new Error('Use a migrated TEST_DATABASE_URL')
  for (const [key, value] of Object.entries({
    MUSEFLOW_MODE: 'real', NUXT_DATABASE_URL: url, OPENROUTER_API_KEY: 'test', HF_TOKEN: 'test',
    SPEECH_PROVIDER: 'openrouter', CLONE_PROVIDER: 'openrouter', COVER_PROVIDER: 'huggingface',
  })) vi.stubEnv(key, value)
  const { database, transaction } = await import('../../server/services/db.js')
  const { propose, confirm } = await import('../../server/services/studio/tasks.js')
  const { executeNext } = await import('../../server/services/studio/worker.js')
  const { initialize } = await import('../../server/services/accounts/credits.js')
  const storage = await import('../../server/services/studio/storage.js')
  const db = database()
  const owner = randomUUID()
  const wav = Buffer.alloc(100)
  wav.write('RIFF')
  wav.write('WAVE', 8)
  const load = vi.spyOn(storage, 'loadFile').mockResolvedValue(wav)
  vi.spyOn(storage, 'save').mockImplementation(async () => randomUUID())
  const network = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', network)
  try {
    await db.pool.query('insert into users(id,name,email) values($1,$1,$2)', [owner, owner + '@example.test'])
    await initialize(db.pool, owner)
    const sampleKey = randomUUID()
    const sample = (await db.pool.query(`insert into assets(owner_id,kind,title,storage_key,mime_type,bytes,source_mode,status)
      values ($1,'sample','test',$2,'audio/wav',100,'manual','ready') returning id`, [owner, sampleKey])).rows[0].id
    async function submit(tool: string, sourceId?: string, voiceId?: string) {
      const { conversationId } = await propose(owner, { tool, prompt: '试听', sourceId, voiceId, consent: !!sourceId })
      const quote = (await db.pool.query('select q.id from quotes q join tool_calls t on q.tool_call_id=t.id where t.conversation_id=$1', [conversationId])).rows[0].id
      await transaction(c => confirm(c, owner, quote))
      const task = (await db.pool.query('select id from generation_tasks where quote_id=$1', [quote])).rows[0].id
      await executeNext(task)
      const output = await db.pool.query("select id from assets where task_id=$1 and output_slot='primary'", [task])
      expect(output.rowCount).toBe(1)
      return output.rows[0].id
    }
    network.mockResolvedValueOnce(new Response(Uint8Array.from(wav))).mockResolvedValueOnce(new Response(Uint8Array.from(wav)))
    const voice = await submit('voice.clone', sample)
    const audio = await submit('speech.synthesize', undefined, voice)
    expect(load.mock.calls).toEqual([[sampleKey], [sampleKey]])
    await expect(submit('music.cover', audio)).rejects.toThrow(/目标音色/)
    network.mockResolvedValueOnce(Response.json(['/tmp/a', '/tmp/b']))
      .mockResolvedValueOnce(Response.json({ event_id: 'event1' }))
      .mockResolvedValueOnce(new Response('event: complete\ndata: [null,{"path":"/tmp/gradio/abc/audio.wav"}]\n\n'))
      .mockResolvedValueOnce(new Response(Uint8Array.from(wav)))
    await submit('music.cover', audio, sample)
    await db.pool.query("update assets set status='revoked' where id=$1", [voice])
    await expect(submit('speech.synthesize', undefined, voice)).rejects.toThrow(/失效/)
    expect(network).toHaveBeenCalledTimes(6)
  }
  finally {
    await db.close()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
}, 30000)
