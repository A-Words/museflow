import { unknownResult } from './transport.js'

// Both Gradio and OpenRouter send SSE. Decode across arbitrary network boundaries.
export async function* events(response: Response) {
  if (!response.body) throw unknownResult()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      bytes += value?.length ?? 0
      if (bytes > 150 * 1024 * 1024) throw unknownResult()
      buffer += decoder.decode(value, { stream: !done })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = done ? '' : blocks.pop()!
      for (const block of blocks) {
        const lines = block.split(/\r?\n/)
        const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim()
        const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
        if (event === 'error') throw unknownResult()
        if (data) yield { event, data }
      }
      if (done) return
    }
  }
  finally {
    await reader.cancel().catch(() => {})
  }
}

export async function send(url: string, token: string, body?: FormData | Record<string, unknown>) {
  const form = body instanceof FormData
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: { authorization: 'Bearer ' + token, ...(body && !form && { 'content-type': 'application/json' }) },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(360000),
  }).catch((error: unknown) => {
    const code = error instanceof Error ? (error.cause as { code?: string } | undefined)?.code : undefined
    // A confirmed pre-connect failure cannot have submitted a new job.
    const beforeSend = code && ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)
    console.warn('[audio]', new URL(url).hostname, beforeSend ? code : 'transport interrupted')
    if (body && beforeSend) throw Object.assign(new Error('无法连接音频服务'), { connectionFailed: true })
    throw unknownResult()
  })
  if (!response.ok) console.warn('[audio]', new URL(url).hostname, 'HTTP', response.status)
  if (response.status >= 500 || response.status === 408 || (!body && !response.ok)) throw unknownResult()
  if (!response.ok) throw new Error(`AI 请求被拒绝 (HTTP ${response.status})`)
  return response
}
