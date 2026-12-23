import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'

it.skipIf(process.env.RUN_ACCOUNTS_DB !== '1')('recovers a stale mock task and releases undeliverable work exactly once', async () => {
  const url = process.env.TEST_DATABASE_URL
  if (!url || !/test/i.test(new URL(url).pathname)) throw new Error('Use a migrated TEST_DATABASE_URL')
  vi.stubEnv('MUSEFLOW_MODE', 'mock')
  vi.stubEnv('NUXT_DATABASE_URL', url)
  const { database, transaction } = await import('../../server/services/db.js')
  const { propose, confirm, finish } = await import('../../server/services/studio/tasks.js')
  const { executeNext } = await import('../../server/services/studio/worker.js')
  const { initialize } = await import('../../server/services/accounts/credits.js')
  const db = database()
  const owner = randomUUID()
  try {
    await db.pool.query('insert into users(id,name,email) values($1,$1,$2)', [owner, owner + '@example.test'])
    await initialize(db.pool, owner)
    async function enqueue() {
      const { conversationId } = await propose(owner, { tool: 'lyrics.generate', prompt: '测试歌词' })
      const quote = (await db.pool.query('select q.id from quotes q join tool_calls t on q.tool_call_id=t.id where t.conversation_id=$1', [conversationId])).rows[0].id
      await transaction(c => confirm(c, owner, quote))
      return (await db.pool.query('select id from generation_tasks where quote_id=$1', [quote])).rows[0].id
    }
    const stale = await enqueue()
    await db.pool.query("update generation_tasks set status='running', updated_at=now()-interval '5 min' where id=$1", [stale])
    await Promise.all([executeNext(stale), executeNext(stale)])
    expect((await db.pool.query("select id from assets where task_id=$1 and kind='lyrics'", [stale])).rowCount).toBe(1)
    const disabled = await enqueue()
    await db.pool.query("update users set status='disabled' where id=$1", [owner])
    await executeNext(disabled)
    await transaction(c => finish(c, disabled, 'cancelled'))
    const result = await db.pool.query('select state from credit_reservations where owner_id=$1 order by created_at', [owner])
    expect(result.rows.map(r => r.state)).toEqual(['captured', 'released'])
    expect((await db.pool.query("select id from credit_entries where task_id=$1 and kind='release'", [disabled])).rowCount).toBe(1)
  }
  finally {
    await db.close()
    vi.unstubAllEnvs()
  }
}, 30000)

