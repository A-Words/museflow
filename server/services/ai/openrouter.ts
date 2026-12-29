import { randomUUID } from 'node:crypto'
import type { Input, Reference } from './index.js'
import { audioFile, readAudio, setting, unknownResult } from './transport.js'
import { events, send } from './streams.js'

const api = 'https://openrouter.ai/api/v1/'
export const musicModel = process.env.OPENROUTER_MUSIC_MODEL || 'google/lyria-4'
export const speechModel = process.env.OPENROUTER_TTS_MODEL || 'fish-audio/s3-pro:free'
export const cloneModel = process.env.OPENROUTER_CLONE_MODEL || speechModel
const voice = process.env.OPENROUTER_VOICE?.trim()

export async function music(input: Input) {
  const content = [input.prompt, input.style, input.lyrics && '请按以下歌词演唱：\n' + input.lyrics].filter(Boolean).join('\n')
  const response = await send(api + 'chat/completions', setting('OPENROUTER_API_KEY'), {
    model: musicModel, messages: [{ role: 'user', content }],
    modalities: ['text', 'audio'], audio: { format: 'mp3', voice: 'alloy' }, stream: true,
  })
  let stage = 'stream'
  let generation: string | undefined
  const parts: string[] = []
  try {
    let complete = false
    for await (const { data } of events(response)) {
      if (data === '[DONE]') {
        complete = true
        break
      }
      const chunk = JSON.parse(data)
      if (typeof chunk.id === 'string' && /^gen-[a-zA-Z0-9_-]{1,100}$/.test(chunk.id)) generation = chunk.id
      const choice = chunk.choices?.[0]
      if (chunk.error || choice?.error || (choice?.finish_reason && choice.finish_reason !== 'stop')) {
        const code = chunk.error?.code ?? choice?.error?.code
        stage = Number.isInteger(code) ? 'provider error ' + code : 'abnormal finish'
        throw unknownResult()
      }
      const fragment = choice?.delta?.audio?.data
      if (typeof fragment === 'string') parts.push(fragment)
    }
    if (!complete) throw unknownResult()
    stage = parts.length ? 'invalid audio' : 'no audio'
    return audioFile(Buffer.from(parts.join(''), 'base64'))
  }
  catch {
    console.warn('[openrouter]', generation ?? 'no generation ID', stage, parts.length, 'audio fragments')
    throw unknownResult()
  }
}

async function synthesize(input: string, reference?: Reference) {
  const response = await send(api + 'audio/speech', setting('OPENROUTER_API_KEY'), {
    model: reference ? cloneModel : speechModel, input, response_format: 'mp3',
    ...(reference
      ? { input_references: [{ type: 'input_audio', input_audio: {
          data: 'data:' + reference.mime + ';base64,' + reference.audio.toString('base64'),
        } }] }
      : { voice }),
  })
  return readAudio(response).catch(() => { throw unknownResult() })
}

export function speech(input: Input) {
  if (input.voice && (!input.voice.startsWith('sample:') || !input.reference)) throw new Error('音色样本不可用')
  return synthesize(input.prompt, input.reference)
}

export async function clone(input: Input) {
  if (!input.audio || !input.mime) throw new Error('缺少授权音色样本')
  const preview = await synthesize('你好，欢迎来到音乐创作工作室。', { audio: input.audio, mime: input.mime })
  // No remote profile: the permission row points to the original private sample.
  return { ...preview, voice: 'sample:' + randomUUID() }
}
