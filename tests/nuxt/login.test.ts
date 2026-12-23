import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { expect, it, vi } from 'vitest'
import { readBody } from 'h3'
import StudioLogin from '../../app/components/StudioLogin.vue'

it.each(['sign-in', 'sign-up'])('submits the creator %s form and opens the workspace', async (route) => {
  const body = { email: 'creator@example.test', password: 'local-form-test' }
  const signup = route === 'sign-up'
  const submitted = vi.fn()
  const unregister = registerEndpoint('/api/auth/' + route + '/email', {
    method: 'POST',
    handler: async (event) => {
      submitted(await readBody(event))
      return { ok: true }
    },
  })
  const wrapper = await mountSuspended(StudioLogin)
  try {
    if (signup) {
      await wrapper.get('button[type="button"]').trigger('click')
      await wrapper.get('[autocomplete="nickname"]').setValue('创作者')
    }
    await wrapper.get('[type="email"]').setValue(body.email)
    await wrapper.get('[type="password"]').setValue(body.password)
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.emitted('signedIn')).toHaveLength(1))
    expect(submitted).toHaveBeenCalledWith(signup ? { ...body, name: '创作者' } : body)
  }
  finally {
    wrapper.unmount()
    unregister()
  }
})
