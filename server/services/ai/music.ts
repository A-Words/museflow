import { setTimeout as pause } from 'node:timers/promises'
import { z } from 'zod'
import type { Input, SaveJob } from './index.js'
import { download, request, setting, unknownResult } from './transport.js'

const job = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const fal = 'https://queue.fal.run/fal-ai/minimax-music'
const kits = 'https://arpeggi.io/api/kits/v1/voice-conversions'

export async function song(input: Input, save: SaveJob, jobId?: string) {
  const key = 'Key ' + setting('FAL_KEY')
  let id = jobId
  if (!id) {
    const prompt = '音乐风格和创作要求：' + input.style + ' ' + input.prompt
    if (prompt.length > 2000 || (input.lyrics?.length ?? 0) > 3500) throw new Error('风格描述或歌词超出上限')
    const result = await request(fal + '/v2.6', key, z.object({ request_id: job }), {
      prompt, lyrics: input.lyrics || '', lyrics_optimizer: !input.lyrics,
    })
    id = result.request_id
    await save(id).catch(() => { throw unknownResult() })
  }
  const url = fal + '/requests/' + job.parse(id)
  for (let i = 0; i < 120; i++) {
    const { status, error } = await request(url + '/status', key, z.object({ status: z.string(), error: z.unknown().optional() }))
    if (error || status === 'FAILED') throw new Error('歌曲生成失败')
    if (status === 'COMPLETED') {
      const result = await request(url, key, z.object({ audio: z.object({ url: z.string() }) }))
      return download(result.audio.url, ['fal.media'])
    }
    await pause(2500)
  }
  throw unknownResult()
}

export async function cover(input: Input, save: SaveJob, jobId?: string) {
  const key = 'Bearer ' + setting('KITS_API_KEY')
  const voice = setting('KITS_VOICE_ID')
  if (!/^\d+$/.test(voice) || (input.voice && input.voice !== voice)) throw new Error('仅限已授权的 Kits 音色')
  let id = jobId
  if (!id) {
    const ext = ({ 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/flac': 'flac' } as Record<string, string>)[input.mime ?? '']
    if (!input.audio || !ext) throw new Error('请上传 WAV、MP3 或 FLAC 原唱')
    const form = new FormData()
    form.set('voiceModelId', voice)
    form.set('soundFile', new Blob([new Uint8Array(input.audio)], { type: input.mime }), 'song.' + ext)
    const result = await request(kits, key, z.object({ id: z.coerce.number().int().positive() }), form)
    id = String(result.id)
    await save(id).catch(() => { throw unknownResult() })
  }
  const schema = z.object({
    status: z.string(), outputFileUrl: z.string().nullish(), recombinedAudioFileUrl: z.string().nullish(),
  })
  for (let i = 0; i < 120; i++) {
    const result = await request(kits + '/' + job.parse(id), key, schema)
    if (['error', 'cancelled'].includes(result.status)) throw new Error('歌声转换未完成')
    if (result.status === 'success') {
      const url = result.recombinedAudioFileUrl || result.outputFileUrl
      if (!url) throw unknownResult()
      return download(url, ['kits.ai', 'arpeggi.io', 's3.amazonaws.com', 'storage.googleapis.com', ...(process.env.KITS_MEDIA_HOST || '').split(',').filter(Boolean)])
    }
    await pause(2500)
  }
  throw unknownResult()
}
