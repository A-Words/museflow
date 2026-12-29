import { createHash } from 'node:crypto'
import { createError } from 'h3'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { tools, type Proposal } from '../../../shared/contracts/studio.js'
import { database, transaction } from '../db.js'
import { hold, price, settle } from '../accounts/index.js'
import { mode, plan, provider, route } from '../ai/index.js'
import { asset, check } from './common.js'

const Chat = z.object({
  prompt: z.string().trim().min(1).max(1800),
  tool: z.enum(tools).optional(),
  sourceId: z.uuid().optional(),
  voiceId: z.uuid().optional(),
  conversationId: z.uuid().optional(),
  style: z.string().trim().max(80).optional(),
  consent: z.boolean().optional(),
})

export async function inputs(c: PoolClient, owner: string, input: Proposal) {
  const source = input.sourceId ? await asset(c, owner, input.sourceId) : undefined
  if (input.tool === 'voice.clone' || input.tool === 'music.cover') {
    check(input.consent === true, '需要先确认声音和素材授权')
    check(source?.kind === (input.tool === 'voice.clone' ? 'sample' : 'audio'), '请选择已获授权的源音频')
  }
  else if (source) check(source.kind === 'lyrics' && input.tool === 'music.generate', '请为配乐选择歌词')
  let voice: string | undefined
  let reference
  const target = route(input.tool, input.voiceId)
  if (target.reference === 'sample') {
    check(input.voiceId, '请选择已授权的目标音色录音')
    reference = await asset(c, owner, input.voiceId)
    check(reference.kind === 'sample', '目标音色需要录音样本')
  }
  else if (input.voiceId) {
    const a = await asset(c, owner, input.voiceId)
    check(input.tool === 'speech.synthesize' && a.kind === 'voice' && a.source_mode === mode, '此工具无法使用该音色')
    const permission = (await c.query(`select v.external_id,v.source_id from voice_permissions v join generation_tasks t on t.id=v.task_id
      where v.task_id=$1 and revoked_at is null and t.provider_snapshot->>'name'=$2`, [a.task_id, target.name])).rows[0]
    voice = permission?.external_id
    check(voice, '音色已失效或服务不匹配')
    if (target.reference === 'profile') {
      reference = await asset(c, owner, permission.source_id)
      check(reference.kind === 'sample', '音色样本已失效')
    }
  }
  return { source, voice, reference }
}

export async function propose(owner: string, body: unknown) {
  const parsed = Chat.safeParse(body)
  check(parsed.success, '请输入创作要求（最多 1800 字）并检查所选素材')
  const { prompt, conversationId, tool, style, ...args } = parsed.data
  const history = conversationId ? (await database().pool.query(`select parts->>'text' as text from messages
    where owner_id=$1 and conversation_id=$2 order by created_at desc limit 12`, [owner, conversationId])).rows.map(r => r.text).reverse() : []
  const suggestion = tool ? { tool, prompt, title: prompt.slice(0, 36), style: style || '' }
    : await plan(prompt, history).catch(() => { throw createError({ statusCode: 502, data: { message: '未能获取创作建议，请检查模型配置' } }) })
  const input: Proposal = { ...suggestion, ...args, style: style || suggestion.style }
  if (mode === 'real') {
    const { keys } = route(input.tool, input.voiceId)
    check(keys.every(key => process.env[key]?.trim()), '该工具尚未配置真实服务，请联系管理员', 503)
  }

  return transaction(async (c) => {
    const id = conversationId ?? (await c.query('insert into conversations(owner_id,title) values ($1,$2) returning id', [owner, prompt.slice(0, 50)])).rows[0].id
    check((await c.query('update conversations set updated_at=now() where id=$1 and owner_id=$2', [id, owner])).rowCount, '对话不存在', 404)
    if (!input.sourceId && input.tool === 'music.generate') {
      input.sourceId = (await c.query(`select a.id from assets a join generation_tasks t on t.id=a.task_id
        where t.conversation_id=$1 and a.owner_id=$2 and a.kind='lyrics' and a.status='ready' order by a.created_at desc limit 1`, [id, owner])).rows[0]?.id
    }
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    await inputs(c, owner, input)
    const p = await price(c, input.tool)
    check(p.enabled, '工具暂未开放', 409)
    const call = (await c.query(`insert into tool_calls(owner_id,conversation_id,tool_name,input_snapshot,input_hash,status)
      values($1,$2,$3,$4,$5,'proposed') returning id`, [owner, id, input.tool, input, hash])).rows[0].id
    const quote = (await c.query(`insert into quotes(owner_id,tool_call_id,input_hash,input_snapshot,provider_snapshot,capability_snapshot,price_version,currency,amount,expires_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+interval '15 minutes') returning id`,
    [owner, call, hash, input, { name: provider(input.tool, input.voiceId), mode }, p, p.version, p.currency, p.amount])).rows[0].id
    await c.query(`insert into messages(owner_id,conversation_id,role,parts,metadata,status,request_id) values
      ($1,$2,'user',$3,null,'complete',$4),($1,$2,'assistant',$5,$6,'complete',$4)`,
    [owner, id, { text: prompt }, call, { text: '已准备好「' + input.title + '」，请核对参数和积分。' }, { quote }])
    return { conversationId: id }
  })
}

export async function confirm(c: PoolClient, owner: string, id: string) {
  const q = (await c.query(`select q.*,tc.conversation_id,tc.tool_name from quotes q join tool_calls tc on tc.id=q.tool_call_id
    where q.id=$1 and q.owner_id=$2 for update`, [id, owner])).rows[0]
  check(q, '报价不存在', 404)
  if ((await c.query('select id from generation_tasks where quote_id=$1', [id])).rowCount) return
  const p = await price(c, q.tool_name)
  check(q.expires_at > new Date() && p.enabled && p.version === q.price_version
    && q.provider_snapshot.mode === mode && q.provider_snapshot.name === provider(q.tool_name, q.input_snapshot.voiceId), '报价已失效，请重新提交', 409)
  await inputs(c, owner, q.input_snapshot)
  const task = (await c.query(`insert into generation_tasks(owner_id,conversation_id,tool_call_id,quote_id,tool_name,status,source_mode,input_snapshot,provider_snapshot,entitlement_snapshot)
    values($1,$2,$3,$4,$5,'queued',$6,$7,$8,$9) returning id`, [owner, q.conversation_id, q.tool_call_id, id, q.tool_name, mode, q.input_snapshot, q.provider_snapshot, p])).rows[0].id
  await c.query("update tool_calls set confirmed_at=now(),status='confirmed' where id=$1", [q.tool_call_id])
  if (q.input_snapshot.consent && q.input_snapshot.sourceId) {
    await c.query('insert into voice_permissions(task_id,source_id) values($1,$2)', [task, q.input_snapshot.sourceId])
  }
  await hold(c, owner, task, p.currency, p.amount)
  await record(c, task, null, 'queued')
}

export async function record(c: PoolClient, id: string, from: string | null, to: string) {
  await c.query(`insert into task_events(task_id,event_key,from_status,to_status,actor)
    values($1,$2,$3,$4,'studio') on conflict do nothing`, [id, id + ':' + to, from, to])
}

export async function finish(c: PoolClient, id: string, status: string, error?: string) {
  const previous = (await c.query('select status from generation_tasks where id=$1 for update', [id])).rows[0]?.status
  if (!['queued', 'running', 'unknown'].includes(previous)) return
  await c.query('update generation_tasks set status=$2,error_code=$3,updated_at=now() where id=$1', [id, status, error])
  await c.query('update task_attempts set dispatch_phase=$2,finished_at=now() where task_id=$1', [id, status])
  if (status !== 'unknown') await settle(c, id, status === 'succeeded')
  await record(c, id, previous, status)
}
