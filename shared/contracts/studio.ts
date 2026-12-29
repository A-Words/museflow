export const tools = ['lyrics.generate', 'music.generate', 'speech.synthesize', 'music.cover', 'voice.clone'] as const
export type Tool = typeof tools[number]
export interface Proposal {
  tool: string
  prompt: string
  style: string
  title: string
  sourceId?: string
  voiceId?: string
  consent?: boolean
}
export interface Asset {
  id: string
  taskId: string | null
  title: string
  kind: 'lyrics' | 'audio' | 'cover' | 'voice' | 'sample'
  text: string | null
  coverId: string | null
  tags: string[]
  status: string // ready, revoked, deletion_pending
  mode: string
  createdAt: string
  favorite: boolean
}
export interface Price { tool: string, currency: string, amount: number, version: number, enabled: boolean }
export interface Task { id: string, ownerId: string, conversationId: string, tool: string, status: string, title: string, error: string | null, createdAt: string }
export interface StudioState {
  user: { id: string, email: string, name: string, role: string }
  mode: string
  audioRouting?: { music: string, cover: string, clone: string, targetSample: boolean }
  personalized: boolean
  tools: Price[]
  conversations: { id: string, title: string }[]
  messages: { id: string, conversationId: string, role: string, text: string, createdAt: string, quote: null | { id: string, input: Proposal, amount: number, currency: string, expiresAt: string, taskId: string | null } }[]
  tasks: Task[]
  assets: Asset[]
  recommendations: { id: string, title: string, style: string, prompt: string, reason: string, favorite: boolean }[]
  wallet: {
    balances: { currency: string, available: number, held: number }[]
    entries: { id: string, kind: string, currency: string, availableDelta: number, heldDelta: number, reason: string | null, taskId: string | null, createdAt: string }[]
  }
  admin: null | {
    users: { id: string, name: string, email: string, role: string, status: string, creation: number, voice: number }[]
    tools: Price[]
    grants: { creation: number, voice: number }
    audit: { action: string, actorId: string | null, targetId: string, reason: string | null, createdAt: string }[]
    tasks: Task[]
  }
}
export type Action =
  | { action: 'chat', prompt: string, tool?: Tool, conversationId?: string, sourceId?: string, voiceId?: string, consent?: boolean, style?: string }
  | { action: 'confirm' | 'cancel' | 'delete' | 'revoke' | 'favorite', id: string }
  | { action: 'personalize', enabled: boolean }
  | { action: 'rename', id: string, title: string }
  | { action: 'cover', id: string, coverId: string }
  | { action: 'admin.adjust', userId: string, currency: string, amount: number, reason: string, requestId: string }
  | { action: 'admin.user', userId: string, enabled: boolean, reason: string }
  | { action: 'admin.tool', tool: string, amount: number, enabled: boolean, reason: string }
  | { action: 'admin.grants', creation: number, voice: number, reason: string }
  | { action: 'admin.release', id: string, reason: string }
