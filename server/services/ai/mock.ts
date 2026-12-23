import { createHash, randomUUID } from 'node:crypto'
import type { Input } from './index.js'

export function localPlan(prompt: string, history: string[]) {
  const intents = [
    [/翻唱|换声|cover/i, 'music.cover'],
    [/复刻|克隆|clone/i, 'voice.clone'],
    [/朗读|语音|旁白|合成声音|tts|配音/i, 'speech.synthesize'],
    [/配乐|作曲|谱曲|编曲|生成音乐|伴奏|music/i, 'music.generate'],
    [/歌词|填词|写词|lyrics/i, 'lyrics.generate'],
  ] as const
  const style = [prompt, ...history.slice().reverse()].join(' ').match(/民谣|摇滚|古典|电子|流行|爵士|说唱|嘻哈|国风|lo-?fi|R&B|jazz|pop|rock|folk/i)?.[0] || '流行'
  const tool = intents.find(([pattern]) => pattern.test(prompt))?.[1] ?? 'music.generate'
  return { tool, prompt, style, title: prompt.slice(0, 32) }
}

// A generated cue tests playback and byte ranges without mimicking a person's voice.
export function localResult(input: Input) {
  if (input.tool === 'lyrics.generate') {
    const theme = input.prompt.slice(0, 36)
    return { text: ['[主歌]', '你说起「' + theme + '」的夜晚', '巷口的灯把影子拉长', '我用' + input.style + '的节拍记下', '玻璃上慢慢消失的光', '', '[副歌]', '等风吹开那扇窗', '把没说完的话唱给远方', '让每个明天轻轻回响', '你和我都还在路上'].join('\n') }
  }
  const rate = 16000
  const beat = 6000
  const samples = beat * 16
  const buffer = Buffer.alloc(44 + samples * 2)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(buffer.length - 8, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24)
  buffer.writeUInt32LE(rate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(samples * 2, 40)
  const seed = createHash('sha256').update(input.prompt + input.style + input.tool + input.lyrics).digest()
  const scale = [0, 2, 4, 7, 9, 12, 14, 16]
  for (let i = 0; i < samples; i++) {
    const step = Math.floor(i / beat)
    const t = i % beat / rate
    const note = scale[(seed[step] ?? 0) % scale.length] ?? 0
    const phase = 2 * Math.PI * 220 * 2 ** (note / 12) * t
    const envelope = Math.sin(Math.PI * (i % beat) / beat) * Math.exp(-5 * t)
    buffer.writeInt16LE(Math.round(21000 * envelope * (Math.sin(phase) + 0.22 * Math.sin(2 * phase))), 44 + i * 2)
  }
  return { audio: buffer, mime: 'audio/wav', voice: input.tool === 'voice.clone' ? 'mock-' + randomUUID() : undefined }
}
