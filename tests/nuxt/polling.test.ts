import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { expect, it, vi } from 'vitest'
import Studio from '../../app/pages/index.vue'

it('applies a snapshot that takes longer than two poll intervals', async () => {
  const snapshot = {
    user: { name: 'before', id: 'test' }, conversations: [], wallet: { balances: [] },
    tasks: [{ status: 'running' }], assets: [], messages: [], tools: [],
  }
  const slow = Promise.withResolvers<typeof snapshot>()
  const read = vi.fn().mockResolvedValueOnce(snapshot).mockReturnValue(slow.promise)
  const unregister = registerEndpoint('/api/studio', () => read())
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const wrapper = await mountSuspended(Studio, { global: { stubs: { StudioChat: true } } })
  try {
    await vi.waitFor(() => expect(wrapper.text()).toContain('before'))
    await vi.advanceTimersByTimeAsync(7500)
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    slow.resolve({ ...snapshot, user: { name: 'after', id: 'test' }, tasks: [] })
    await vi.waitFor(() => expect(wrapper.text()).toContain('after'))
  }
  finally {
    wrapper.unmount()
    vi.useRealTimers()
    unregister()
  }
})
