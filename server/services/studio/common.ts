import { createError, getHeader, setHeader, type H3Event } from 'h3'
import type { PoolClient } from 'pg'
import { current } from '../accounts/index.js'

export function check(value: unknown, message: string, statusCode = 400): asserts value {
  if (!value) throw createError({ statusCode, data: { message }, message })
}

export async function identity(event: H3Event) {
  setHeader(event, 'Cache-Control', 'private, no-store')
  const origin = getHeader(event, 'origin')
  if (event.method === 'POST') {
    check(!origin || origin === new URL(process.env.BETTER_AUTH_URL || 'http://127.0.0.1:3000').origin, '来源不匹配', 403)
    check(getHeader(event, 'sec-fetch-site') !== 'cross-site', '请求来源无效', 403)
  }
  const user = await current(event)
  check(user, '请先登录', 401)
  return user
}

export async function asset(c: PoolClient, owner: string, id: string, allowRevoked = false) {
  const row = (await c.query('select * from assets where id=$1 and owner_id=$2 and deleted_at is null for update', [id, owner])).rows[0]
  check(row && (row.status === 'ready' || allowRevoked), '作品不存在或已失效', 404)
  return row
}

