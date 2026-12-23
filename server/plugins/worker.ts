import { executeNext } from '../services/studio/worker'
import { cleanupVoice } from '../services/studio/cleanup'

export default defineNitroPlugin((app) => {
  if (!process.env.NUXT_DATABASE_URL) return
  let busy = false
  let reported = false
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      await executeNext()
      reported = false
    }
    catch {
      if (!reported) console.error('Studio queue unavailable. Check database migrations and connectivity.')
      reported = true
    }
    finally {
      busy = false
    }
  }, 800)
  timer.unref()
  // A slow delete must not block the generation queue.
  let cleaning = false
  const cleanup = setInterval(async () => {
    if (cleaning) return
    cleaning = true
    try {
      await cleanupVoice()
    }
    catch {
      console.error('Voice cleanup unavailable. Check database connectivity.')
    }
    finally {
      cleaning = false
    }
  }, 15000)
  cleanup.unref()
  app.hooks.hook('close', () => {
    clearInterval(timer)
    clearInterval(cleanup)
  })
})
