import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { APICallError, generateText, tool } from 'ai'
import { z } from 'zod'
import { tools } from '../../../shared/contracts/studio.js'
import { localPlan, localResult } from './mock.js'
import { adapter, discardVoice } from './adapters.js'
import { dashHost, setting, unknownResult } from './transport.js'

export interface Reference { audio: Buffer, mime: string }
export interface Input {
  reference?: Reference
  tool: string
  prompt: string
  style: string
  lyrics?: string
  audio?: Buffer
  mime?: string
  voice?: string
}

export type SaveJob = (id: string) => Promise<void>
export interface Result { text?: string, audio?: Buffer, mime?: string, voice?: string }

export const mode = z.enum(['mock', 'real']).parse(process.env.MUSEFLOW_MODE || 'mock')
const baseURL = process.env.LLM_BASE_URL?.trim().replace(/\/+$/, '')
const qwen = process.env.DASHSCOPE_TEXT_MODEL || 'qwen-plus'

export function route(name: string, voiceId?: string) {
  const tool = z.enum(tools).parse(name)
  if (mode === 'mock') return { name: 'mock', keys: [], label: '本地模拟', reference: undefined }
  if (tool === 'lyrics.generate' && baseURL) {
    return { name: 'openai-compatible/' + setting('LLM_MODEL'), keys: ['LLM_API_KEY'], label: '自定义 LLM', reference: undefined }
  }
  if (tool === 'lyrics.generate') return { name: qwen, keys: ['DASHSCOPE_API_KEY'], label: '阿里云', reference: undefined }
  return adapter(tool, !!voiceId)
}

export const provider = (name: string, voiceId?: string) => route(name, voiceId).name

function model() {
  if (baseURL) {
    return createOpenAICompatible({
      name: 'openai-compatible', baseURL, apiKey: setting('LLM_API_KEY'),
      fetch: (url, options) => fetch(url, { ...options, redirect: 'error' }),
    })(setting('LLM_MODEL'))
  }
  return createOpenAICompatible({
    name: 'dashscope',
    transformRequestBody: body => ({ ...body, enable_thinking: false }),
    apiKey: setting('DASHSCOPE_API_KEY'),
    baseURL: 'https://' + dashHost() + '/compatible-mode/v1',
  })(qwen)
}

const proposal = z.object({
  tool: z.enum(tools),
  prompt: z.string().trim().min(1).max(1800),
  title: z.string().trim().min(1).max(80),
  style: z.string().trim().min(1).max(60),
})

export async function plan(prompt: string, history: string[]) {
  if (mode === 'mock') return localPlan(prompt, history)
  const result = await generateText({
    model: model(),
    system: '你是音乐创作助手。调用 propose 提议下一步，不能直接执行。新歌需要先写词时先建议 lyrics.generate，已有歌词配乐用 music.generate；朗读用 speech.synthesize，prompt 只保留要朗读的原文；翻唱用 music.cover，复刻声音用 voice.clone。保留用户指定的语言和风格。只作提议，不推断授权。',
    prompt: JSON.stringify({ history, prompt }),
    tools: { propose: tool({ description: '向用户提交一份待确认的创作建议', inputSchema: proposal }) },
    toolChoice: { type: 'tool', toolName: 'propose' },
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(45000),
  }).catch(() => { throw new Error('无法获取 AI 创作建议，请检查文本模型配置') })
  const parsed = proposal.safeParse(result.toolCalls[0]?.input)
  if (!parsed.success) throw new Error('模型未返回有效的创作建议')
  return parsed.data
}

export async function generate(input: Input, onJob: SaveJob, jobId?: string): Promise<Result> {
  const toolName = z.enum(tools).parse(input.tool)
  if (mode === 'mock') return localResult(input)
  switch (toolName) {
    case 'lyrics.generate': {
      const result = await generateText({
        model: model(), maxRetries: 0,
        system: '只输出原创歌词，保留段落和换行，段落用 [Verse] [Chorus] 等标注，不写解释。最多 3500 字符。',
        prompt: input.style + '\n' + input.prompt,
        abortSignal: AbortSignal.timeout(90000),
      }).catch((error: unknown) => {
        if (APICallError.isInstance(error) && error.statusCode && error.statusCode < 500 && error.statusCode !== 408)
          throw new Error('文本模型拒绝了歌词请求')
        throw unknownResult()
      })
      return { text: z.string().trim().min(1).max(3500).parse(result.text) }
    }
    default: return adapter(toolName, !!input.voice).run(input, onJob, jobId)
  }
}

export async function deleteVoice(voice: string) {
  if (mode === 'mock' && voice.startsWith('mock-')) return
  if (mode !== 'real' || voice.startsWith('mock-')) throw new Error('音色所属服务与运行模式不一致')
  await discardVoice(voice)
}
