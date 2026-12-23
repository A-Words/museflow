import { executeNext } from '../services/studio/worker'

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
  app.hooks.hook('close', () => clearInterval(timer))
})

