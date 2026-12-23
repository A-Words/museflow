import type { Asset } from '../../../shared/contracts/studio.js'

export const collection = [
  ['雨停之后', '民谣', '原声吉他与口琴，写一首关于小镇雨夜的歌'],
  ['霓虹慢车', '电子', '以合成器琶音和脉冲低音描写午夜列车'],
  ['橙色汽水', '流行', '轻快的切分节奏，唱出毕业前最后一个夏天'],
  ['蓝调街角', '爵士', '用摇摆钢琴与低音提琴描写深夜咖啡馆'],
  ['裂缝里的光', '摇滚', '失真吉他渐强，副歌唱出重新出发的决心'],
  ['松间月', '国风', '古筝与笛子交织，描绘山间月色'],
  ['旧信封', '民谣', '用指弹木吉他和低声吟唱讲一封家书'],
  ['太空漫游', '电子', '空灵的人声采样和断拍，描写失重的旅行'],
].map(([title, style, prompt], i) => ({ id: 'loop-' + i, title: title!, style: style!, prompt: prompt! }))

export function recommend(assets: Asset[], favorites: Set<string>, enabled: boolean) {
  const score = (style: string) => assets.reduce((n, a) =>
    n + (a.status === 'ready' && a.tags.some(t => t.includes(style)) ? (a.favorite ? 4 : 1) : 0), 0)
    + collection.filter(x => x.style === style && favorites.has(x.id)).length * 3
  return collection.map((x) => {
    const weight = enabled ? score(x.style) : 0
    return { ...x, favorite: favorites.has(x.id), weight, reason: weight ? '根据你的创作与收藏推荐 · ' + x.style : '精选灵感 · ' + x.style }
  }).sort((a, b) => b.weight - a.weight)
}

// Original short melodic sketches, generated locally for the inspiration shelf.
export function loop(index: number) {
  const rate = 24000
  const steps = [[0, 4, 7, 12, 9, 7, 4, 2], [0, 7, 12, 7, 3, 10, 15, 10], [4, 4, 7, 9, 7, 4, 2, 0], [0, 3, 7, 10, 14, 13, 10, 7], [0, 0, 7, 0, 10, 9, 7, 3], [0, 2, 4, 7, 9, 12, 9, 7], [7, 4, 2, 0, -3, 0, 2, 4], [0, 12, 7, 15, 10, 7, 3, 7]][index]!
  const beat = Math.round(rate * 30 / [82, 126, 110, 96, 138, 78, 92, 115][index]!)
  const bytes = beat * 32
  const b = Buffer.alloc(bytes + 44)
  b.write('RIFF')
  b.writeUInt32LE(bytes + 36, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(bytes, 40)
  for (let i = 0; i < bytes / 2; i++) {
    const t = (i % beat) / beat
    const f = 220 * 2 ** (steps[Math.floor(i / beat) % 8]! / 12)
    const phase = 2 * Math.PI * (i % beat) * f / rate
    const wave = Math.sin(phase) + 0.3 * Math.sin(phase * 2) + 0.35 * Math.sin(phase / 2)
    b.writeInt16LE(11000 * wave * Math.min(1, t * 40) * (1 - t) ** 2, 44 + i * 2)
  }
  return b
}

