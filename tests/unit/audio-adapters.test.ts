import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const network = vi.fn<typeof fetch>()
const audio = Buffer.alloc(80)
audio.write('RIFF')
audio.write('WAVE', 8)
const reference = { audio, mime: 'audio/wav' }
const source = { ...reference, prompt: '潮汐', style: '民谣' }
const service = () => import('../../server/services/ai/index.js')
const request = (i: number) => JSON.parse(String(network.mock.calls[i]?.[1]?.body))

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('fetch', network.mockReset())
  for (const [key, value] of Object.entries({
    MUSEFLOW_MODE: 'real', MUSIC_PROVIDER: 'openrouter', COVER_PROVIDER: 'huggingface',
    SPEECH_PROVIDER: 'openrouter', CLONE_PROVIDER: 'openrouter',
    OPENROUTER_API_KEY: 'test', HF_TOKEN: 'test', OPENROUTER_MUSIC_MODEL: 'google/lyria-4',
    OPENROUTER_TTS_MODEL: 'fish-audio/s3-pro:free', OPENROUTER_CLONE_MODEL: 'fish-audio/s3-pro:free',
  })) vi.stubEnv(key, value)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('audio routing', () => {
  it('joins fragmented SSE base64 before decoding and sends attached lyrics', async () => {
    const { generate } = await service()
    const b64 = audio.toString('base64')
    const frame = (data: string) => 'data: ' + JSON.stringify({ choices: [{ delta: { audio: { data } } }] }) + '\r\n\r\n'
    const stream = frame(b64.slice(0, 5)) + frame(b64.slice(5)) + 'data: [DONE]\n\n'
    network.mockResolvedValueOnce(new Response(new ReadableStream({
      start(controller) {
        for (const char of stream) controller.enqueue(Buffer.from(char))
        controller.close()
      },
    })))
    const result = await generate({ ...source, tool: 'music.generate', lyrics: '海风轻轻' }, vi.fn())
    expect(result).toEqual(reference)
    expect(request(0).messages[0].content).toContain('海风轻轻')
    expect(request(0).model).toBe('google/lyria-4')
  })

  it('distinguishes connection timeout from a lost response without retrying', async () => {
    const { generate } = await service()
    const input = { ...source, tool: 'music.generate' }
    network.mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }))
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }))
    await expect(generate(input, vi.fn())).rejects.toMatchObject({ connectionFailed: true })
    await expect(generate(input, vi.fn())).rejects.toMatchObject({ unknownOutcome: true })
    expect(network).toHaveBeenCalledTimes(2)
  })

  it('does not retry interrupted paid generation', async () => {
    const { generate } = await service()
    network.mockResolvedValueOnce(new Response('data: {"error":{}}\n\n'))
    await expect(generate({ ...source, tool: 'music.generate' }, vi.fn())).rejects.toMatchObject({ unknownOutcome: true })
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('reuses an authorized sample without enrolling or deleting a remote voice', async () => {
    vi.stubEnv('SPEECH_PROVIDER', 'dashscope')
    const { generate, deleteVoice, provider } = await service()
    network.mockImplementation(async () => new Response(Uint8Array.from(audio)))
    const { voice } = await generate({ ...source, tool: 'voice.clone' }, vi.fn())
    expect(voice).toMatch(/^sample:/)
    expect(provider('speech.synthesize', voice)).toBe(provider('voice.clone'))
    await generate({ ...source, voice, tool: 'speech.synthesize', reference }, vi.fn())
    expect(request(1).input_references[0].input_audio.data).toBe('data:audio/wav;base64,' + audio.toString('base64'))
    await expect(generate({ ...source, voice, tool: 'speech.synthesize' }, vi.fn())).rejects.toThrow(/样本/)
    await deleteVoice(voice!)
    expect(network).toHaveBeenCalledTimes(2)
  })

  it('keeps free speech separate from paid fallback', async () => {
    const { generate } = await service()
    network.mockResolvedValueOnce(new Response(null, { status: 429 }))
    await expect(generate({ ...source, tool: 'speech.synthesize' }, vi.fn())).rejects.toThrow(/429/)
    expect(request(0).model).toBe('fish-audio/s3-pro:free')
    expect(request(0).input_references).toBeUndefined()
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('uploads two files, saves the Gradio event ID and resumes only that job', async () => {
    const { generate } = await service()
    const input = { ...source, tool: 'music.cover', reference }
    const save = vi.fn().mockResolvedValue(undefined)
    network.mockResolvedValueOnce(Response.json(['/tmp/one', '/tmp/two']))
      .mockResolvedValueOnce(Response.json({ event_id: 'abc' }))
      .mockRejectedValueOnce(new Error('disconnect'))
    await expect(generate(input, save)).rejects.toMatchObject({ unknownOutcome: true })
    expect(save).toHaveBeenCalledWith('abc')
    expect((network.mock.calls[0]?.[1]?.body as FormData).getAll('files')).toHaveLength(2)
    expect(request(1).data[5]).toBe(true)
    network.mockResolvedValueOnce(new Response('event: complete\ndata: [null,{"path":"/tmp/gradio/abc/audio.wav","url":"https://example.com"}]\n\n'))
      .mockResolvedValueOnce(new Response(Uint8Array.from(audio)))
    expect(await generate(input, save, 'abc')).toEqual(reference)
    expect(network.mock.calls[3]?.[0]).toMatch(/predict_1\/abc$/)
    expect(network.mock.calls[4]?.[0]).toBe('https://plachta-seed-vc.hf.space/gradio_api/file=/tmp/gradio/abc/audio.wav')
  })

  it('rejects foreign files and malformed provider names', async () => {
    vi.stubEnv('MUSIC_PROVIDER', 'constructor')
    const { generate, route } = await service()
    expect(() => route('music.generate')).toThrow(/服务商/)
    network.mockResolvedValueOnce(new Response('event: complete\ndata: [null,{"path":"https://example.com/private"}]\n\n'))
    await expect(generate({ ...source, tool: 'music.cover', reference }, vi.fn(), 'abc')).rejects.toMatchObject({ unknownOutcome: true })
    expect(network).toHaveBeenCalledTimes(1)
  })
})
