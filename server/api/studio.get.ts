import type { StudioState, Asset } from '../../shared/contracts/studio'
import { transaction } from '../services/db'
import { current, prices, wallet, adminState } from '../services/accounts'
import { mode, route } from '../services/ai'
import { recommend } from '../services/studio/library'

const tasks = (admin = false) => `select id, owner_id "ownerId", conversation_id "conversationId", tool_name tool,
  status, ${admin ? 'tool_name' : "input_snapshot->>'title'"} title, error_code error, created_at "createdAt" from generation_tasks`

export default defineEventHandler(async (event): Promise<StudioState | null> => {
  setHeader(event, 'Cache-Control', 'private, no-store')
  const user = await current(event)
  if (!user) return null
  return transaction(async (c) => {
    const rows = async (sql: string) => (await c.query(sql, [user.id])).rows
    const personalized = (await rows('select personalization_enabled from users where id=$1'))[0]!.personalization_enabled
    const favorites = new Set<string>((await rows('select item from favorites where owner=$1')).map(r => r.item))
    const assets = (await c.query<Asset>(`select id,task_id "taskId",title,kind,text_content text,cover_asset_id "coverId",tags,status,
      source_mode mode,created_at "createdAt" from assets where owner_id=$1 and deleted_at is null order by created_at desc`, [user.id])).rows
    assets.forEach(a => a.favorite = favorites.has(a.id))
    const messages = await rows(`select m.id,m.conversation_id "conversationId",m.role,m.parts->>'text' as text,m.created_at "createdAt",
      case when q.id is not null then json_build_object('id',q.id,'input',q.input_snapshot,'amount',q.amount,
        'currency',q.currency,'expiresAt',q.expires_at,'taskId',t.id) end as quote
      from messages m left join quotes q on q.id::text=m.metadata->>'quote' and q.owner_id=m.owner_id
      left join generation_tasks t on t.quote_id=q.id where m.owner_id=$1 order by m.created_at,m.role desc`)
    const listed = await prices(c)

    return {
      audioRouting: {
        music: route('music.generate').label,
        cover: route('music.cover').label, clone: route('voice.clone').label,
        targetSample: route('music.cover').reference === 'sample',
      },
      user, mode, personalized, tools: listed, assets, messages: messages as StudioState['messages'],
      conversations: await rows('select id,title from conversations where owner_id=$1 order by updated_at desc') as StudioState['conversations'],
      tasks: await rows(tasks() + ' where owner_id=$1 order by created_at desc') as StudioState['tasks'],
      wallet: await wallet(c, user.id),
      recommendations: recommend(assets, favorites, personalized),
      admin: user.role === 'admin' ? {
        ...await adminState(c), tasks: (await c.query(tasks(true) + ' order by created_at desc')).rows,
      } : null,
    }
  })
})
