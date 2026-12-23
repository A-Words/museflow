import type { PoolClient } from 'pg'
import { createDatabase } from '../database/index.js'

let shared: ReturnType<typeof createDatabase> | undefined
export function database() {
  return shared ??= createDatabase(process.env.NUXT_DATABASE_URL!)
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const c = await database().pool.connect()
  try {
    await c.query('BEGIN')
    const result = await work(c)
    await c.query('COMMIT')
    return result
  }
  catch (error) {
    await c.query('ROLLBACK')
    throw error
  }
  finally {
    c.release()
  }
}

