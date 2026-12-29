import type { Tool } from '../../../shared/contracts/studio.js'
import type { Input, Result, SaveJob } from './index.js'
import { cover, song } from './music.js'
import { clone, removeVoice, speak, speechModel } from './speech.js'
import * as router from './openrouter.js'
import * as seed from './seedvc.js'

type AudioTool = Exclude<Tool, 'lyrics.generate'>
export interface Adapter {
  name: string
  label: string
  keys: string[]
  reuse?: Adapter['run']
  reference?: 'sample' | 'profile'
  run: (input: Input, save: SaveJob, jobId?: string) => Promise<Result>
}

const openrouter = { label: '境外 OpenRouter', keys: ['OPENROUTER_API_KEY'] }
const dash = { name: speechModel, label: '阿里云', keys: ['DASHSCOPE_API_KEY'] }
const fish = {
  ...openrouter, name: 'openrouter/' + router.cloneModel, label: '境外 OpenRouter（每次朗读都会发送参考录音）',
  reference: 'profile' as const,
}
const registry: Record<AudioTool, Record<string, Adapter>> = {
  'music.generate': {
    fal: { name: 'fal-ai/minimax-music/v2.6', label: '境外 fal', keys: ['FAL_KEY'], run: song },
    openrouter: { ...openrouter, name: 'openrouter/' + router.musicModel, run: router.music },
  },
  'music.cover': {
    kits: { name: 'kits/' + (process.env.KITS_VOICE_ID || 'unconfigured'), label: '境外 Kits AI',
      keys: ['KITS_API_KEY', 'KITS_VOICE_ID'], run: cover },
    huggingface: { name: 'huggingface/Plachta/Seed-VC/predict_1', label: '境外 Hugging Face 社区空间 Plachta/Seed-VC（发送两份录音）',
      keys: ['HF_TOKEN'], reference: 'sample', run: seed.cover },
  },
  'speech.synthesize': {
    dashscope: { ...dash, run: input => speak(input.prompt, input.voice) },
    openrouter: { ...openrouter, name: 'openrouter/' + router.speechModel + '/' + (process.env.OPENROUTER_VOICE || 'default'), run: router.speech },
  },
  'voice.clone': {
    dashscope: { ...dash, run: clone, reuse: input => speak(input.prompt, input.voice) },
    openrouter: { ...fish, run: router.clone, reuse: router.speech },
  },
}

const selected = {
  'music.generate': process.env.MUSIC_PROVIDER || 'fal',
  'music.cover': process.env.COVER_PROVIDER || 'kits',
  'speech.synthesize': process.env.SPEECH_PROVIDER || 'dashscope',
  'voice.clone': process.env.CLONE_PROVIDER || process.env.SPEECH_PROVIDER || 'dashscope',
}

export function adapter(tool: AudioTool, withVoice = false): Adapter {
  // A saved voice always uses its cloning provider, even with another default TTS.
  if (tool === 'speech.synthesize' && withVoice) {
    const profile = adapter('voice.clone')
    if (!profile.reuse) throw new Error('该服务商不支持复用音色')
    return { ...profile, run: profile.reuse }
  }
  const options = registry[tool]
  const key = selected[tool]
  if (!Object.hasOwn(options, key)) throw new Error('不支持的服务商配置：' + tool)
  return options[key]!
}

export async function discardVoice(id: string) {
  if (id.startsWith('sample:')) return
  await removeVoice(id)
}
