import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createDatabase } from '../server/database/index.js'
import type { StudioState } from '../shared/contracts/studio.js'

const base = new URL(process.env.BETTER_AUTH_URL || 'http://127.0.0.1:3000')
const url = process.env.NUXT_DATABASE_URL
const local = ['localhost', '127.0.0.1', '[::1]']
if (!url || !local.includes(base.hostname) || !local.includes(new URL(url).hostname)
  || process.env.MUSEFLOW_MODE === 'real' || process.env.RUN_ACCOUNTS_SMOKE !== '1') {
  throw new Error('Opt in with RUN_ACCOUNTS_SMOKE=1 and use a local test instance with simulated AI')
}

const db = createDatabase(url)
const adminEmail = randomUUID() + '@example.test'
const email = randomUUID() + '@example.test'
const password = randomUUID()
const reason = '账户流程集成测试'

async function request(path: string, cookie = '', body?: object, expected = true) {
  const res = await fetch(new URL('/api/' + path, base), {
    method: body ? 'POST' : 'GET',
    headers: { cookie, 'origin': base.origin, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
  })
  if (expected) assert.ok(res.ok, path + ' failed with ' + res.status)
  else assert.ok(res.status >= 400 && res.status < 500, path + ' should deny access, got ' + res.status)
  return res
}

async function session(account: string, create: boolean) {
  const res = await request(create ? 'auth/sign-up/email' : 'auth/sign-in/email', '', {
    email: account, password, ...(create ? { name: '账户验收' } : {}),
  })
  const cookie = res.headers.getSetCookie().map(row => row.split(';')[0]).join('; ')
  assert.ok(cookie)
  return cookie
}

async function state(cookie: string) {
  const text = await (await request('studio', cookie)).text()
  return JSON.parse(text || 'null') as StudioState
}

try {
  const operator = await session(adminEmail, true)
  const guest = await session(email, true)
  const before = await state(guest)
  assert.equal(before.user.email, email)
  assert.equal(before.user.role, 'creator')
  assert.equal(before.wallet.balances.length, 2)
  assert.ok(!before.admin)
  await request('auth/sign-out', guest, {})
  assert.ok(!await state(guest))
  const creator = await session(email, false)
  const userId = before.user.id
  const adjusted = { action: 'admin.adjust', userId, amount: 5, currency: 'voice', requestId: randomUUID(), reason }
  await request('studio', creator, adjusted, false)
  await db.pool.query("UPDATE users SET role='admin' WHERE email=$1", [adminEmail])
  const admin = (await state(operator)).admin
  assert.ok(admin)
  const original = admin.tools.find(item => item.tool === 'lyrics.generate')
  assert.ok(original)
  const rule = { action: 'admin.tool', tool: original.tool, amount: original.amount, enabled: original.enabled, reason }
  try {
    const amount = rule.amount === 10 ? 11 : 10
    await request('studio', operator, { ...rule, amount })
    const changed = (await state(creator)).tools.find(item => item.tool === rule.tool)
    assert.equal(changed?.amount, amount)
    assert.ok(changed.version > original.version)
  }
  finally {
    await request('studio', operator, rule)
  }
  await request('studio', operator, adjusted)
  await request('studio', operator, adjusted)
  const after = await state(creator)
  assert.equal(after.wallet.entries.filter(row => row.kind === 'adjust').length, 1)
  assert.equal(after.wallet.balances.find(row => row.currency === 'voice')?.available,
    before.wallet.balances.find(row => row.currency === 'voice')!.available + 5)
  await request('studio', operator, { action: 'admin.user', userId, enabled: false, reason })
  assert.ok(!await state(creator))
  await request('auth/sign-in/email', '', { email, password }, false)
  await request('studio', operator, { action: 'admin.user', userId, enabled: true, reason })
  assert.equal((await state(await session(email, false))).user.id, userId)
  console.info('Account smoke test passed: session lifecycle, admin isolation, pricing, idempotent adjustment, disable and restore.')
}
finally {
  await db.pool.query("UPDATE users SET role='creator',status='disabled' WHERE email IN ($1,$2)", [email, adminEmail])
  await db.pool.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email IN ($1,$2))', [email, adminEmail])
  await db.close()
}
