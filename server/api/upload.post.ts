import { database } from '../services/db'
import { identity, check } from '../services/studio/common'
import { detect, save, erase } from '../services/studio/storage'

export default defineEventHandler(async (event) => {
  const user = await identity(event)
  const size = Number(getHeader(event, 'content-length'))
  check(size > 0 && size <= 26 * 1024 * 1024, '文件不能超过 25 MB', 413)
  const parts = await readMultipartFormData(event)
  const file = parts?.find(p => p.name === 'file')
  const kind = parts?.find(p => p.name === 'kind')?.data.toString()
  check(file && kind && ['audio', 'cover', 'sample'].includes(kind), '请选择文件与类型')
  const mime = detect(file.data)
  check(mime?.startsWith(kind === 'cover' ? 'image/' : 'audio/'), '请上传 PNG、JPEG、WebP 图片或 WAV、MP3、FLAC 音频')
  check(file.data.length <= (kind === 'cover' ? 5 : 25) * 1024 * 1024, '封面上限 5 MB，音频上限 25 MB')
  const key = await save(file.data)
  try {
    return (await database().pool.query(`insert into assets(owner_id,kind,title,storage_key,mime_type,bytes,source_mode,status)
      values ($1,$2,$3,$4,$5,$6,'manual','ready') returning id`, [user.id, kind, file.filename?.slice(0, 180) || kind, key, mime, file.data.length])).rows[0]
  }
  catch (error) {
    await erase(key)
    throw error
  }
})

