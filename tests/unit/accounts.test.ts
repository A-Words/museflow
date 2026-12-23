import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { describe, expect, it } from 'vitest'
import { adminAction, adminSchema, adminState } from '../../server/services/accounts/admin.js'
import { hold, initialize, price, settle, wallet } from '../../server/services/accounts/credits.js'
import { createDatabase } from '../../server/database/index.js'

describe('administrator commands', () => {
  it('validates adjustments and strips untrusted role fields', () => {
    const action = { action: 'admin.adjust', userId: 'a', requestId: randomUUID(), currency: 'voice', amount: -3, reason: '核对', role: 'admin' }
    expect(adminSchema.parse(action)).not.toHaveProperty('role')
    for (const bad of [{ amount: 0 }, { amount: 3.5 }, { reason: ' ' }, { currency: 'money' }, { requestId: null }]) {
      expect(adminSchema.safeParse({ ...action, ...bad }).success).toBe(false)
    }
  })
  it('requires supported, positive tool prices', () => {
    const action = { action: 'admin.tool', tool: 'music.generate', amount: 10, reason: '价格变更', enabled: true }
    expect(adminSchema.parse(action)).toEqual(action)
    expect(adminSchema.safeParse({ ...action, amount: 0 }).success).toBe(false)
    expect(adminSchema.safeParse({ ...action, tool: 'unknown' }).success).toBe(false)
  })
})

const url = process.env.TEST_DATABASE_URL
it.skipIf(process.env.RUN_ACCOUNTS_DB !== '1')('serializes conflicting reservations and audits adjustments on PostgreSQL', async () => {
  if (!url || !/test/i.test(new URL(url).pathname)) throw new Error('Use an isolated, migrated TEST_DATABASE_URL')
  const db = createDatabase(url)
  const owner = randomUUID()
  const actor = randomUUID()
  const ids = [randomUUID(), randomUUID()] as const
  async function tx<T>(fn: (c: PoolClient) => Promise<T>) {
    const c = await db.pool.connect()
    try {
      await c.query('BEGIN')
      const value = await fn(c)
      await c.query('COMMIT')
      return value
    }
    catch (error) {
      await c.query('ROLLBACK')
      throw error
    }
    finally {
      c.release()
    }
  }
  try {
    await db.pool.query(`INSERT INTO users(id,email,name,role)
      VALUES ($1,$2,'account test','creator'),($3,$4,'admin test','admin')`,
    [owner, owner + '@example.test', actor, actor + '@example.test'])
    await Promise.all([initialize(db.pool, owner), initialize(db.pool, owner)])
    // Exercise real catalog writes without leaving modified defaults behind.
    await tx(async (c) => {
      await c.query('SAVEPOINT configuration')
      const initial = await price(c, 'music.generate')
      await adminAction(c, actor, { action: 'admin.tool', tool: initial.tool, amount: 37, enabled: false, reason: '试调' })
      expect(await price(c, initial.tool)).toEqual({ ...initial, amount: 37, enabled: false, version: initial.version + 1 })
      await adminAction(c, actor, { action: 'admin.grants', creation: 42, voice: 0, reason: '新用户配置' })
      await initialize(c, actor)
      expect((await wallet(c, actor)).balances).toEqual([
        { currency: 'creation', available: 42, held: 0 },
        { currency: 'voice', available: 0, held: 0 },
      ])
      expect((await wallet(c, owner)).balances.every(row => row.available === 100)).toBe(true)
      await c.query('ROLLBACK TO SAVEPOINT configuration')
    })
    await tx(async (c) => {
      expect((await wallet(c, owner)).entries).toHaveLength(2)
      const tool = await price(c, 'lyrics.generate')
      expect(tool.currency).toBe('creation')
      for (const id of ids) {
        await c.query('INSERT INTO conversations(id,owner_id,title) VALUES ($1,$2,\'Test\')', [id, owner])
        await c.query(`INSERT INTO tool_calls(id,owner_id,conversation_id,tool_name,input_snapshot,input_hash,status)
          VALUES ($1,$2,$1,'lyrics.generate','{}','hash','confirmed')`, [id, owner])
        await c.query(`INSERT INTO quotes(id,owner_id,tool_call_id,input_hash,input_snapshot,provider_snapshot,capability_snapshot,
          price_version,currency,amount,expires_at) VALUES ($1,$2,$1,'hash','{}','{}','{}',1,'creation',80,now())`, [id, owner])
        await c.query(`INSERT INTO generation_tasks(id,owner_id,conversation_id,tool_call_id,quote_id,tool_name,status,source_mode,
          input_snapshot,provider_snapshot,entitlement_snapshot) VALUES ($1,$2,$1,$1,$1,'lyrics.generate','queued','mock','{}','{}','{}')`, [id, owner])
      }
    })
    const requests = await Promise.allSettled(ids.map(id => tx(async (c) => {
      await hold(c, owner, id, 'creation', 80)
      return id
    })))
    expect(requests.filter(v => v.status === 'rejected')).toHaveLength(1)
    const winner = requests.find(v => v.status === 'fulfilled')!.value
    const retry = ids.find(id => id !== winner)!
    await Promise.all([tx(c => settle(c, winner, false)), tx(c => settle(c, winner, false))])
    await tx(async (c) => {
      await hold(c, owner, retry, 'creation', 80)
      await settle(c, retry, true)
      await settle(c, retry, true)
      const adjustment = { action: 'admin.adjust', userId: owner, amount: 5, reason: '对账', requestId: randomUUID(), currency: 'creation' }
      await expect(adminAction(c, owner, adjustment)).rejects.toMatchObject({ statusCode: 403 })
      await adminAction(c, actor, adjustment)
      await adminAction(c, actor, adjustment)
      const result = await wallet(c, owner)
      expect(result.balances).toContainEqual({ currency: 'creation', available: 25, held: 0 })
      expect(result.entries).toHaveLength(7)
      expect((await adminState(c)).audit.filter(v => v.targetId === owner)).toHaveLength(1)
    })
  }
  finally {
    await db.close()
  }
})
