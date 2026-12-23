import type { H3Event } from 'h3'
import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { fromNodeHeaders } from 'better-auth/node'
import { authSchema } from '../../database/schema.js'
import { database } from '../db.js'
import { initialize, problem } from './credits.js'

export { wallet, price, prices, hold, settle } from './credits.js'
export { adminAction, adminState } from './admin.js'

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || secret.length < 32) problem(503, '请设置至少 32 位的 BETTER_AUTH_SECRET')
  const { pool, db } = database()
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL || 'http://127.0.0.1:3000',
    secret,
    database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    databaseHooks: {
      user: { create: { after: async (user) => {
        await initialize(pool, user.id)
      } } },
      session: { create: { before: async (session) => {
        const user = await pool.query('SELECT status FROM users WHERE id=$1', [session.userId])
        if (user.rows[0]?.status === 'disabled') throw new APIError('FORBIDDEN', { message: '账号已停用' })
      } } },
    },
  })
}

let instance: ReturnType<typeof createAuth> | undefined
export function auth() {
  return instance ??= createAuth()
}

export interface Identity { id: string, email: string, name: string, role: string }

export async function current(event: H3Event): Promise<Identity | null> {
  if (!event.node.req.headers.cookie) return null
  const session = await auth().api.getSession({ headers: fromNodeHeaders(event.node.req.headers) })
  if (!session) return null
  const { pool } = database()
  const result = await pool.query<Identity & { provisioned: boolean }>(`
    SELECT id,email,name,role,
      (SELECT count(*)=2 FROM credit_accounts WHERE owner_id=users.id) AS provisioned
    FROM users WHERE id=$1 AND status='active'`, [session.user.id])
  if (!result.rows[0]) return null
  const { provisioned, ...user } = result.rows[0]
  // A legacy account may predate the signup hook. Never write on a normal
  // status poll or audio range request.
  if (!provisioned) await initialize(pool, user.id)
  return user
}
