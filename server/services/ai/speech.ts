import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import WebSocket from 'ws'
import { z } from 'zod'
import type { Input, SaveJob } from './index.js'
import { audioFile, dashHost, request, setting, unknownResult } from './transport.js'

export const speechModel = process.env.DASHSCOPE_TTS_MODEL || 'cosyvoice-v3-flash'

export async function speak(text: string, voice = process.env.DASHSCOPE_VOICE || 'longanyang') {
  const ws = new WebSocket('wss://' + dashHost() + '/api-ws/v1/inference', {
    headers: { authorization: 'Bearer ' + setting('DASHSCOPE_API_KEY') }, handshakeTimeout: 15000,
  })
  const task = randomUUID().replaceAll('-', '')
  return new Promise<ReturnType<typeof audioFile>>((resolve, reject) => {
    const chunks: Buffer[] = []
    let length = 0
    const stop = (reason?: Error) => {
      clearTimeout(timer)
      if (reason) reject(reason)
      ws.terminate()
    }
    const timer = setTimeout(() => stop(unknownResult()), 90000)
    const send = (action: string, payload: object) => {
      ws.send(JSON.stringify({ header: { action, task_id: task, streaming: 'duplex' }, payload }))
    }
    ws.on('error', () => stop(unknownResult()))
    ws.once('close', () => {
      clearTimeout(timer)
      reject(unknownResult())
    })
    ws.on('open', () => send('run-task', {
      task_group: 'audio', task: 'tts', function: 'SpeechSynthesizer', model: speechModel,
      parameters: { text_type: 'PlainText', voice, format: 'mp3', sample_rate: 22050, enable_ssml: false }, input: {},
    }))
    ws.on('message', (data, binary) => {
      try {
        if (binary) {
          if (!Buffer.isBuffer(data) || (length += data.length) > 32 * 1024 * 1024) return stop(unknownResult())
          chunks.push(data)
          return
        }
        const { header } = z.object({ header: z.object({ event: z.string(), task_id: z.literal(task) }) }).parse(JSON.parse(data.toString()))
        if (header.event === 'task-started') {
          send('continue-task', { input: { text } })
          send('finish-task', { input: {} })
        }
        if (header.event === 'task-failed') stop(new Error('语音合成失败'))
        if (header.event === 'task-finished') {
          resolve(audioFile(Buffer.concat(chunks)))
          stop()
        }
      }
      catch {
        stop(unknownResult())
      }
    })
  })
}

async function enrollment(input: Record<string, string>) {
  return request('https://' + dashHost() + '/api/v1/services/audio/tts/customization', 'Bearer ' + setting('DASHSCOPE_API_KEY'),
    z.object({ output: z.object({ voice_id: z.string().optional(), status: z.string().optional() }) }),
    { model: 'voice-enrollment', input })
}

export async function removeVoice(voice: string) {
  await enrollment({ action: 'delete_voice', voice_id: voice })
}

export async function clone(input: Input, save: SaveJob, jobId?: string) {
  let voice = jobId
  if (!voice) {
    if (!input.audio || !input.mime) throw new Error('缺少音色样本')
    const { output } = await enrollment({
      action: 'create_voice', target_model: speechModel, prefix: 'museflow',
      audio: 'data:' + input.mime + ';base64,' + input.audio.toString('base64'),
    })
    voice = output.voice_id
    if (!voice) throw unknownResult()
    await save(voice).catch(() => { throw unknownResult() })
  }
  try {
    for (let i = 0; i < 45; i++) {
      const { output } = await enrollment({ action: 'query_voice', voice_id: voice })
      if (output.status === 'OK') return { voice, ...await speak('你好，欢迎来到音乐创作工作室。', voice) }
      if (output.status === 'UNDEPLOYED') break
      await pause(2000)
    }
  }
  catch {
    // Once the remote profile exists, preserve its ID for reconciliation and deletion.
    throw unknownResult()
  }
  throw unknownResult()
}
