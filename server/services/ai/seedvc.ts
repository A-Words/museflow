import { z } from 'zod'
import type { Input, Reference, SaveJob } from './index.js'
import { events, send } from './streams.js'
import { readAudio, setting, unknownResult } from './transport.js'

const base = 'https://plachta-seed-vc.hf.space/gradio_api'
const endpoint = base + '/call/predict_1'
const eventId = z.string().regex(/^[\w-]{1,128}$/)

async function upload(files: Reference[], token: string) {
  const form = new FormData()
  for (const [i, file] of files.entries()) {
    const ext = file.mime === 'audio/mpeg' ? 'mp3' : file.mime.split('/')[1]
    form.append('files', new Blob([Uint8Array.from(file.audio)], { type: file.mime }), `audio${i}.${ext}`)
  }
  const response = await send(base + '/upload', token, form)
  const paths = z.array(z.string().min(1)).length(2).parse(await response.json())
  return paths.map(path => ({ path, meta: { _type: 'gradio.FileData' } }))
}

export async function cover(input: Input, save: SaveJob, previous?: string) {
  const token = setting('HF_TOKEN')
  let id = previous
  if (!id) {
    if (!input.reference || !input.audio || !input.mime) throw new Error('请提供原唱和目标音色录音')
    const files = await upload([{ audio: input.audio, mime: input.mime }, input.reference], token)
    // Seed-VC V1: steps, length, guidance, singing F0, automatic pitch, semitones.
    const response = await send(endpoint, token, { data: [...files, 25, 1, 0.7, true, false, 0] })
    try {
      id = eventId.parse((await response.json()).event_id)
      await save(id)
    }
    catch { throw unknownResult() }
  }
  const stream = await send(endpoint + '/' + eventId.parse(id), token)
  try {
    for await (const { event, data } of events(stream)) {
      if (event !== 'complete') continue
      // Ignore provider URLs. Only fetch the full output from this exact Space.
      const file = JSON.parse(data)[1]
      const path = z.string().regex(/^\/tmp\/gradio\/[\w-]+\/[\w .-]+\.(wav|mp3|flac)$/i).parse(file.path)
      return await readAudio(await send(base + '/file=' + encodeURI(path), token))
    }
  }
  catch { throw unknownResult() }
  throw unknownResult()
}
