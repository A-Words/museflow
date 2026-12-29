import http from 'node:http'
import { parseServerConfig } from '../services/config'

export default defineNitroPlugin((app) => {
  parseServerConfig(useRuntimeConfig())
  // Nuxt workers and hot reloads can run without the parent Node CLI flags.
  if (!process.execArgv.includes('--use-env-proxy') && 'setGlobalProxyFromEnv' in http
    && typeof http.setGlobalProxyFromEnv === 'function') {
    const restore = http.setGlobalProxyFromEnv()
    app.hooks.hook('close', () => restore())
  }
})
