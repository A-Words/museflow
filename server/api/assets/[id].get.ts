import { z } from 'zod'
import { transaction } from '../../services/db'
import { identity, asset, check } from '../../services/studio/common'
import { loadFile } from '../../services/studio/storage'

export default defineEventHandler(async (event) => {
  const user = await identity(event)
  const id = getRouterParam(event, 'id')
  check(z.uuid().safeParse(id).success && id, '无效作品编号')
  const a = await transaction(c => asset(c, user.id, id))
  const bytes = a.storage_key ? await loadFile(a.storage_key) : Buffer.from(a.text_content || '')
  const mime = a.mime_type || 'text/plain'
  setHeader(event, 'Content-Type', mime)
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Content-Security-Policy', "default-src 'none'; sandbox")
  if (getQuery(event).download) {
    const ext = mime === 'audio/mpeg' ? 'mp3' : mime === 'text/plain' ? 'txt' : mime.split('/')[1].split('+')[0]
    setHeader(event, 'Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(a.title + '.' + ext))
  }
  setHeader(event, 'Accept-Ranges', 'bytes')
  const range = getHeader(event, 'range')
  if (!range) return bytes
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  const start = match?.[1] ? Number(match[1]) : Math.max(0, bytes.length - Number(match?.[2]))
  const end = match?.[1] && match[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1
  if (!match || !(start <= end)) {
    setResponseStatus(event, 416)
    setHeader(event, 'Content-Range', 'bytes */' + bytes.length)
    return ''
  }
  setResponseStatus(event, 206)
  setHeader(event, 'Content-Range', 'bytes ' + start + '-' + end + '/' + bytes.length)
  return bytes.subarray(start, end + 1)
})

