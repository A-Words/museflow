import { toNodeHandler } from 'better-auth/node'
import { auth } from '../../services/accounts'

export default defineEventHandler(async (event) => {
  const allowed = ['/api/auth/sign-up/email', '/api/auth/sign-in/email', '/api/auth/sign-out', '/api/auth/get-session']
  if (!allowed.includes(getRequestURL(event).pathname)) throw createError({ statusCode: 404 })
  await toNodeHandler(auth())(event.node.req, event.node.res)
})
