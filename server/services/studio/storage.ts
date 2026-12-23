import { mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { check } from './common.js'

function path(key: string) {
  check(/^[a-f0-9-]{36}$/.test(key), '文件标识无效')
  return join(process.env.NUXT_STORAGE_ROOT!, key)
}
export async function save(data: Buffer) {
  await mkdir(process.env.NUXT_STORAGE_ROOT!, { recursive: true })
  const key = randomUUID()
  await writeFile(path(key), data, { flag: 'wx' })
  return key
}
export const loadFile = (key: string) => readFile(path(key))
export const erase = (key: string) => rm(path(key), { force: true })

export function detect(data: Buffer) {
  const sig = data.toString('ascii', 0, 4)
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (sig === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (sig === 'RIFF' && data.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav'
  if (sig === 'fLaC') return 'audio/flac'
  if (sig.startsWith('ID3') || (data[0] === 255 && (data[1]! & 224) === 224)) return 'audio/mpeg'
}

