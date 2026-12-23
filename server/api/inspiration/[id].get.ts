import { collection, loop } from '../../services/studio/library'
import { check } from '../../services/studio/common'

export default defineEventHandler((event) => {
  const index = collection.findIndex(x => x.id === getRouterParam(event, 'id'))
  check(index >= 0, '素材不存在', 404)
  setHeader(event, 'Content-Type', 'audio/wav')
  return loop(index)
})

