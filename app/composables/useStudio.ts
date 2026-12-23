import type { Action, Asset, StudioState, Tool } from '#shared/contracts/studio'

export const labels: Record<string, string> = {
  'lyrics.generate': '歌词生成',
  'music.generate': '音乐生成',
  'speech.synthesize': '语音合成',
  'music.cover': '翻唱',
  'voice.clone': '声音克隆',
  creation: '创作积分',
  voice: '语音积分',
  ready: '可用',
  revoked: '已撤销授权',
  deletion_pending: '等待删除',
  unknown: '等待核对',
  queued: '排队中',
  running: '生成中',
  succeeded: '已交付',
  failed: '失败',
  cancelled: '已取消',
  mock: '模拟',
  real: '真实',
  manual: '手动',
  grant: '赠送',
  hold: '冻结',
  reserve: '冻结',
  capture: '结算',
  release: '解冻',
  adjust: '调整',
}
export const kinds = { lyrics: '歌词', audio: '音频', cover: '封面', voice: '声音档案', sample: '声音样本' }
export const stamp = (value: string) => new Date(value).toLocaleString('zh-CN', { hour12: false })
export const media = (id: string) => '/api/assets/' + encodeURIComponent(id)
export const studioKey: InjectionKey<{
  state: Readonly<Ref<StudioState>>
  busy: Ref<boolean>
  run: (payload: Action) => Promise<boolean>
  upload: (file: File, kind: Asset['kind']) => Promise<string | undefined>
  compose: (draft?: {
    tool?: Tool
    sourceId?: string
    voiceId?: string
    prompt?: string
    style?: string
  }) => void
  inspect: (asset: Asset) => void
}> = Symbol('studio')
export const useStudio = () => inject(studioKey)!
