import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import type { StudioState } from '../shared/contracts/studio.js'

const host = new URL(process.env.BETTER_AUTH_URL || 'http://127.0.0.1:3000')
assert(['localhost', '127.0.0.1'].includes(host.hostname) && process.env.RUN_STUDIO_SMOKE === '1')
async function api(path: string, cookie = '', body?: object, status = 200, range = '') {
  const form = body instanceof FormData
  const r = await fetch(new URL('/api/' + path, host), {
    method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { cookie, origin: host.origin, ...(range ? { range } : {}), ...(form ? {} : { 'content-type': 'application/json' }) },
    body: form ? body : JSON.stringify(body),
  })
  if (r.status !== status) throw new Error(path + ' ' + r.status + ' ' + (await r.text()).slice(0, 250))
  return r
}
async function signup() {
  const r = await api('auth/sign-up/email', '', { name: '创作验收', email: randomUUID() + '@example.test', password: randomUUID() })
  return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
}
const user = await signup()
const other = await signup()
const state = async (): Promise<StudioState> => (await api('studio', user)).json()
const post = (body: object, status = 200) => api('studio', user, body, status)
const start = await state()
assert.equal(start.mode, 'mock')
const prompt = '写一段爵士歌词'
const run = async (tool: string, options: object) => {
  const { conversationId } = await (await post({ action: 'chat', prompt, ...options })).json()
  const q = (await state()).messages.filter(m => m.conversationId === conversationId).at(-1)?.quote
  assert.equal(q?.input.tool, tool)
  const confirm = { action: 'confirm', id: q!.id }
  await Promise.all([post(confirm), post(confirm)])
  for (let n = 0; n < 50; n++) {
    await wait(300)
    const s = await state()
    const tasks = s.tasks.filter(t => t.conversationId === conversationId && t.tool === tool)
    assert.equal(tasks.length, 1)
    const t = tasks[0]!
    if (['queued', 'running'].includes(t.status)) continue
    assert.equal(t.status, 'succeeded', JSON.stringify(t))
    assert.equal(s.wallet.entries.filter(e => e.taskId === t.id && e.kind === 'capture').length, 1)
    const result = s.assets.find(a => a.taskId === t.id && a.kind !== 'cover')!
    assert.ok(result)
    console.log(tool, 'delivered once')
    return { result, conversationId }
  }
  throw new Error('Queue timeout')
}
const first = await run('lyrics.generate', {})
assert.equal((await state()).recommendations[0]?.style, '爵士')
await post({ action: 'personalize', enabled: false })
assert.equal((await state()).recommendations[0]?.id, start.recommendations[0]?.id)
const song = await run('music.generate', { conversationId: first.conversationId, prompt: '帮我配乐' })
const path = 'assets/' + song.result.id
assert.ok(song.result.coverId)
assert.equal((await api('assets/' + song.result.coverId, user)).headers.get('content-type')?.split(';')[0], 'image/svg+xml')
await api(path, other, undefined, 404)
assert.equal((await (await api(path, user, undefined, 206, 'bytes=0-43')).arrayBuffer()).byteLength, 44)
const upload = async (kind: string, blob: Blob) => {
  const form = new FormData()
  form.set('kind', kind)
  form.set('file', blob, kind === 'sample' ? 'sample.wav' : 'cover.png')
  return (await (await api('upload', user, form)).json()).id
}
const coverId = await upload('cover', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64')]))
await post({ action: 'cover', id: song.result.id, coverId })
assert.equal((await state()).assets.find(a => a.id === song.result.id)?.coverId, coverId)
const sourceId = await upload('sample', await (await api(path + '?download=1', user)).blob())
await post({ action: 'chat', tool: 'voice.clone', prompt, sourceId }, 400)
const voiceId = (await run('voice.clone', { tool: 'voice.clone', sourceId, consent: true })).result.id
const shared = (await run('voice.clone', { tool: 'voice.clone', sourceId, consent: true })).result.id
const spoken = await run('speech.synthesize', { tool: 'speech.synthesize', voiceId })
const cover = await run('music.cover', { tool: 'music.cover', sourceId: spoken.result.id, consent: true })
await post({ action: 'revoke', id: voiceId })
for (const id of [voiceId, spoken.result.id, cover.result.id]) {
  await api('assets/' + id + '?download=1', user, undefined, 404, 'bytes=0-3')
}
await post({ action: 'chat', tool: 'speech.synthesize', prompt, voiceId }, 404)
await post({ action: 'delete', id: voiceId })
await api('assets/' + sourceId, user)
await api('assets/' + shared, user)
await post({ action: 'delete', id: shared })
const after = await state()
assert.ok(!after.assets.some(a => a.id === sourceId || a.id === voiceId))
for (const b of after.wallet.balances) {
  assert.equal(b.held, 0)
  assert.equal(b.available, start.wallet.balances.find(x => x.currency === b.currency)!.available
    - start.tools.filter(t => t.currency === b.currency).reduce((sum, t) => sum + t.amount * (t.tool === 'voice.clone' ? 2 : 1), 0))
}
console.log('Verified billing, recommendations, media isolation, consent, revocation and deletion.')
