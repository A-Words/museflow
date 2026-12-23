<script setup lang="ts">
import { studioKey, labels } from '~/composables/useStudio'
import type { Action, Asset, StudioState, Tool } from '#shared/contracts/studio'

const nav = [
  { label: '创作工作区', icon: 'i-lucide-audio-lines' },
  { label: '作品库', icon: 'i-lucide-library' },
  { label: '灵感推荐', icon: 'i-lucide-compass' },
  { label: '积分与用量', icon: 'i-lucide-coins' },
  { label: '管理后台', icon: 'i-lucide-settings-2' },
]
const page = ref(0)
const snapshot = shallowRef<StudioState | null>()
const state = computed(() => snapshot.value!)
const conversation = ref('')
const draft = ref<{ tool?: Tool; sourceId?: string; voiceId?: string; prompt?: string; style?: string }>({})
const selected = ref('')
const busy = ref(false)
const problem = ref('')
const content = ref<HTMLElement>()
const toast = useToast()
useHead({
  title: () => (snapshot.value ? nav[page.value]?.label : '音乐创作空间') + ' · MuseFlow',
  htmlAttrs: { lang: 'zh-CN' },
})
let revision = 0
let reads = 0
async function refresh() {
  reads++
  lastRead = Date.now()
  const current = ++revision
  try {
    const value = await $fetch<StudioState | null>('/api/studio', { retry: false, timeout: 30000 })
    if (current !== revision) return
    if (value?.user?.id !== snapshot.value?.user.id) {
      page.value = 0
      selected.value = ''
      conversation.value = value?.conversations[0]?.id ?? ''
      draft.value = {}
    }
    snapshot.value = value?.user ? value : null
    problem.value = ''
  } catch {
    if (current === revision) problem.value = '暂时无法读取工作区。请检查账号状态与服务连接。'
  } finally {
    reads--
  }
}
let lastRead = 0
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  refresh()
  timer = setInterval(() => {
    if (reads || busy.value || document.hidden || !snapshot.value) return
    const pending = state.value.tasks.some((t) => ['queued', 'running'].includes(t.status))
    if (pending || Date.now() - lastRead > 15000) refresh()
  }, 2500)
})
onBeforeUnmount(() => clearInterval(timer))
watch(page, () => {
  content.value?.scrollTo(0, 0)
})
async function request(url: string, body: Action | FormData | Record<string, never>) {
  if (busy.value) return
  busy.value = true
  ++revision
  try {
    const result = await $fetch<{ id?: string; conversationId?: string }>(url, {
      method: 'POST',
      body,
      retry: false,
    })
    await refresh()
    if (result?.conversationId) conversation.value = result.conversationId
    return result ?? {}
  } catch (err) {
    const issue = err as { data?: { data?: { message?: string }; message?: string } }
    toast.add({
      title: issue.data?.data?.message || issue.data?.message || '操作未确认，请刷新后核对记录',
      color: 'error',
    })
    await refresh()
  } finally {
    busy.value = false
  }
}
provide(studioKey, {
  state,
  busy,
  run: async (action) => !!(await request('/api/studio', action)),
  upload: async (file, kind) => {
    const data = new FormData()
    data.set('kind', kind)
    data.set('file', file)
    return (await request('/api/upload', data))?.id
  },
  compose(input = {}) {
    draft.value = input
    page.value = 0
    conversation.value = ''
  },
  inspect(asset: Asset) {
    selected.value = asset.id
    page.value = 1
  },
})
</script>

<template>
  <section v-if="problem" class="offline stack">
    <p role="alert">{{ problem }}</p>
    <button @click="refresh">重新连接</button>
    <button @click="request('/api/auth/sign-out', {})">退出登录</button>
  </section>
  <main v-else-if="snapshot === undefined" class="offline" role="status">正在连接 MuseFlow…</main>
  <StudioLogin v-else-if="!snapshot" @signed-in="refresh" />
  <div v-else class="studio">
    <aside class="side">
      <div class="wordmark"><UIcon name="i-lucide-audio-lines" />MuseFlow</div>
      <nav>
        <button
          v-for="(item, i) in nav.slice(0, state.admin ? 5 : 4)"
          :key="item.label"
          :aria-current="page === i ? 'page' : undefined"
          @click="page = i; selected = ''"
        >
          <UIcon :name="item.icon" />{{ item.label }}
        </button>
      </nav>
      <section class="profile">
        <b>{{ state.user.name }}</b>
        <p>{{ state.user.email }}</p>
      </section>
    </aside>
    <div class="desk">
      <header class="line between bar">
        <div class="line">
          <strong>{{ nav[page]?.label }}</strong>
          <span class="chip">{{ state.mode === 'mock' ? '模拟 AI' : '真实服务' }}</span>
        </div>
        <div class="line">
          <button class="quiet" title="积分与用量" @click="page = 3">
            <span v-for="b in state.wallet.balances" :key="b.currency"
              >{{ labels[b.currency]?.slice(0, 2) }} {{ b.available }}</span
            >
          </button>
          <button
            class="quiet"
            title="退出登录"
            aria-label="退出登录"
            :disabled="busy"
            @click="request('/api/auth/sign-out', {})"
          >
            <UIcon name="i-lucide-log-out" />
          </button>
        </div>
      </header>
      <main ref="content" class="content">
        <StudioChat v-if="page === 0" v-model:conversation="conversation" :draft="draft" />
        <StudioLibrary v-if="page === 1" v-model:selected="selected" />
        <StudioExplore v-if="page === 2" />
        <StudioWallet v-if="page === 3" />
        <StudioAdmin v-if="page === 4 && state.admin" />
      </main>
    </div>
  </div>
</template>
