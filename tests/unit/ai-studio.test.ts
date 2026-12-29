import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

const prompt = '写一首海边的歌'
const style = '民谣'
const source = { prompt, style }
const wav = Buffer.alloc(80)
wav.write('RIFF')
wav.write('WAVE', 8)
const network = vi.fn<typeof fetch>()
async function service(mode: 'mock' | 'real' = 'real') {
  vi.stubEnv('MUSEFLOW_MODE', mode)
  return import('../../server/services/ai/index.js')
}

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('fetch', network.mockReset())
  vi.stubEnv('LLM_BASE_URL', '')
  vi.stubEnv('DASHSCOPE_API_KEY', 'test')
  vi.stubEnv('FAL_KEY', 'test')
  vi.stubEnv('KITS_API_KEY', 'test')
  vi.stubEnv('KITS_VOICE_ID', '908')
})
afterEach(() => {
  vi.doUnmock('ws')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('studio adapters', () => {
  it('waits for CosyVoice task-started before sending content and returns binary frames', async () => {
    const commands: string[] = []
    class MockSocket extends EventEmitter {
      constructor() {
        super()
        queueMicrotask(() => this.emit('open'))
      }

      send(payload: string) {
        const { header } = JSON.parse(payload)
        commands.push(header.action)
        const event = (name: string) => this.emit('message', JSON.stringify({ header: { ...header, event: name } }), false)
        if (header.action === 'run-task') event('task-started')
        if (header.action === 'finish-task') {
          this.emit('message', wav, true)
          event('task-finished')
        }
      }

      terminate() {
        this.emit('close')
      }
    }
    vi.doMock('ws', () => ({ default: MockSocket }))
    const { generate } = await service()
    expect(await generate({ ...source, tool: 'speech.synthesize' }, vi.fn())).toEqual({ mime: 'audio/wav', audio: wav })
    expect(commands).toEqual(['run-task', 'continue-task', 'finish-task'])
  })
  it('routes five intents locally without remote API use', async () => {
    const { plan, generate, deleteVoice } = await service('mock')
    for (const [text, tool] of Object.entries({
      写歌词: 'lyrics.generate', 配乐: 'music.generate', 朗读: 'speech.synthesize', 翻唱: 'music.cover', 复刻: 'voice.clone',
    })) {
      expect(await plan(text, ['民谣'])).toMatchObject({ tool, style })
      const output = await generate({ ...source, tool }, vi.fn())
      if (tool === 'lyrics.generate') expect(output.text).toContain(prompt)
      else expect(output.audio?.readUInt32LE(40)).toBe(output.audio!.length - 44)
      if (tool === 'voice.clone') await deleteVoice(output.voice!)
    }
    expect(network).not.toHaveBeenCalled()
  })
  it('accepts structured Qwen tool calls but does not execute them', async () => {
    const { plan } = await service()
    const proposal = { ...source, title: '潮汐', tool: 'lyrics.generate' }
    network.mockResolvedValueOnce(Response.json({
      id: 'chat-test', object: 'chat.completion', created: 1234567, model: 'qwen-plus',
      choices: [{ index: 0, finish_reason: 'tool_calls', message: {
        role: 'assistant', content: null, tool_calls: [{ id: '123', type: 'function', function: { name: 'propose', arguments: JSON.stringify(proposal) } }],
      } }],
    }))
    expect(await plan(prompt, [])).toEqual(proposal)
    expect(network).toHaveBeenCalledTimes(1)
  })
  it('uses the compatible endpoint for lyrics without DashScope options', async () => {
    vi.stubEnv('LLM_BASE_URL', 'http://127.0.0.1:8317/v1/')
    vi.stubEnv('LLM_API_KEY', 'test-local')
    vi.stubEnv('LLM_MODEL', 'test-model')
    vi.stubEnv('DASHSCOPE_API_KEY', '')
    const { generate, route } = await service()
    expect(route('lyrics.generate').keys).toEqual(['LLM_API_KEY'])
    network.mockResolvedValueOnce(Response.json({
      id: 'chat-test', object: 'chat.completion', created: 1234567, model: 'test-model',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '春雨' } }],
    }))
    expect(await generate({ ...source, tool: 'lyrics.generate' }, vi.fn())).toEqual({ text: '春雨' })
    expect(network.mock.calls[0]?.[0]).toBe('http://127.0.0.1:8317/v1/chat/completions')
    const body = JSON.parse(String(network.mock.calls[0]?.[1]?.body))
    expect(body.model).toBe('test-model')
    expect(body).not.toHaveProperty('enable_thinking')
  })
  it('stores a fal job before polling and resumes without resubmission', async () => {
    const { generate } = await service()
    network.mockResolvedValueOnce(Response.json({ request_id: 'abc' })).mockRejectedValueOnce(new Error('timeout'))
    const save = vi.fn().mockResolvedValue(undefined)
    const input = { ...source, lyrics: '海岸', tool: 'music.generate' }
    await expect(generate(input, save)).rejects.toMatchObject({ unknownOutcome: true })
    expect(save).toHaveBeenCalledWith('abc')
    network.mockResolvedValueOnce(Response.json({ status: 'COMPLETED' }))
      .mockResolvedValueOnce(Response.json({ audio: { url: 'https://v3.fal.media/song.wav' } }))
      .mockResolvedValueOnce(new Response(wav))
    expect(await generate(input, save, 'abc')).toEqual({ mime: 'audio/wav', audio: wav })
    expect(network.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
    expect(network.mock.calls[4]?.[1]?.headers).toBeUndefined()
  })
  it('prevents unlicensed voice use and rejects unsafe Kits downloads', async () => {
    const { generate } = await service()
    const input = { ...source, tool: 'music.cover', audio: wav, mime: 'audio/wav' }
    await expect(generate({ ...input, voice: 'other' }, vi.fn())).rejects.toThrow(/Kits/)
    expect(network).not.toHaveBeenCalled()
    network.mockResolvedValueOnce(Response.json({ id: 99 }))
      .mockResolvedValueOnce(Response.json({ status: 'success', outputFileUrl: 'https://127.0.0.1/song' }))
    await expect(generate(input, vi.fn().mockResolvedValue(undefined))).rejects.toMatchObject({ unknownOutcome: true })
    expect(network).toHaveBeenCalledTimes(2)
    expect((network.mock.calls[0]?.[1]?.body as FormData).get('voiceModelId')).toBe('908')
  })
  it('uses inline audio, retains the cloned ID for reconciliation, and supports deletion', async () => {
    const { generate, deleteVoice } = await service()
    network.mockResolvedValueOnce(Response.json({ output: { voice_id: 'voice-1' } }))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(Response.json({ output: {} }))
    const save = vi.fn().mockResolvedValue(undefined)
    await expect(generate({ ...source, tool: 'voice.clone', audio: wav, mime: 'audio/wav' }, save)).rejects.toMatchObject({ unknownOutcome: true })
    expect(save).toHaveBeenCalledWith('voice-1')
    expect(network.mock.calls[0]?.[1]?.body).toContain('data:audio/wav;base64,')
    await deleteVoice('voice-1')
    expect(network.mock.calls[2]?.[1]?.body).toContain('delete_voice')
  })
  it('fails closed in real mode when credentials are missing', async () => {
    const { generate } = await service()
    vi.stubEnv('FAL_KEY', '')
    await expect(generate({ ...source, tool: 'music.generate' }, vi.fn())).rejects.toThrow(/FAL_KEY/)
    expect(network).not.toHaveBeenCalled()
  })
})
