import { z } from 'zod'

export function setting(key: string) {
  const value = process.env[key]?.trim()
  if (!value) throw new Error(`缺少 AI 配置 ${key}`)
  return value
}

export const dashHost = () => {
  const id = process.env.DASHSCOPE_WORKSPACE_ID
  if (!id) return 'dashscope.aliyuncs.com'
  return z.string().regex(/^[a-zA-Z0-9-]+$/).parse(id) + '.cn-beijing.maas.aliyuncs.com'
}

export function unknownResult() {
  return Object.assign(new Error('服务结果未确认，请核对后再操作'), { unknownOutcome: true })
}

// Never forward provider bodies, signed URLs or network diagnostics to the client.
export async function request<T>(url: string, authorization: string, schema: z.ZodType<T>, data?: FormData | Record<string, unknown>): Promise<T> {
  const form = data instanceof FormData
  const response = await fetch(url, {
    method: data ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
    headers: { authorization, ...(!form && data && { 'content-type': 'application/json' }) },
    body: form ? data : JSON.stringify(data),
  }).catch(() => { throw unknownResult() })
  if (response.status >= 500 || response.status === 408 || (!data && !response.ok)) throw unknownResult()
  if (!response.ok) throw new Error(`AI 请求被拒绝 (HTTP ${response.status})`)
  return response.json().then(body => schema.parse(body)).catch(() => { throw unknownResult() })
}

export function audioFile(audio: Buffer) {
  const head = audio.toString('ascii', 0, 4)
  if (head === 'RIFF' && audio.toString('ascii', 8, 12) === 'WAVE' && audio.length > 44)
    return { audio, mime: 'audio/wav' }
  if (head === 'fLaC' && audio.length > 42) return { audio, mime: 'audio/flac' }
  if (audio.length > 32 && (head.startsWith('ID3') || (audio[0] === 255 && ((audio[1] ?? 0) & 224) === 224)))
    return { audio, mime: 'audio/mpeg' }
  throw new Error('无法识别返回的音频')
}

export async function download(link: string, allowed: string[]) {
  try {
    const url = new URL(link)
    if (url.protocol !== 'https:' || url.port || !allowed.some(host => url.hostname === host || url.hostname.endsWith('.' + host)))
      throw new Error('未授权下载域名')
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) })
    return await readAudio(response)
  }
  catch {
    throw unknownResult()
  }
}

export async function readAudio(response: Response) {
  if (!response.ok || !response.body) throw new Error('下载失败')
  const chunks: Buffer[] = []
  let size = 0
  const reader = response.body.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > 100 * 1024 * 1024) {
      await reader.cancel()
      throw new Error('音频过大')
    }
    chunks.push(Buffer.from(value))
  }
  return audioFile(Buffer.concat(chunks))
}
