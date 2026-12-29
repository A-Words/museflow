<script setup lang="ts">
import { useStudio, labels, stamp, kinds, media } from '~/composables/useStudio'
import type { Tool } from '#shared/contracts/studio'
const props = defineProps<{
  draft: { tool?: Tool; sourceId?: string; voiceId?: string; prompt?: string; style?: string }
}>()
const conversation = defineModel<string>('conversation', { required: true })
const { state, busy, run, inspect, upload } = useStudio()
const tool = ref<Tool | ''>('')
const prompt = ref('')
const style = ref('')
const consent = ref(false)
const source = ref('')
const voice = ref('')
const composer = ref<HTMLElement>()
const messages = computed(() => state.value.messages.filter((m) => m.conversationId === conversation.value))
const tasks = computed(() => state.value.tasks.filter((t) => t.conversationId === conversation.value))
const sources = computed(() =>
  state.value.assets.filter(
    (a) =>
      a.status === 'ready' &&
      a.kind ===
        (
          { 'music.generate': 'lyrics', 'music.cover': 'audio', 'voice.clone': 'sample' } as Record<
            string,
            string
          >
        )[tool.value],
  ),
)
const voices = computed(() => state.value.assets.filter((a) => a.kind === 'voice' && a.status === 'ready'))
const samples = computed(() => state.value.assets.filter(a => a.kind === 'sample' && a.status === 'ready'))
const restricted = computed(() => tool.value === 'music.cover' || tool.value === 'voice.clone')
const active = computed(() => state.value.tools.find((t) => t.tool === tool.value))
function reset(input: typeof props.draft = {}) {
  tool.value = input.tool ?? ''
  style.value = input.style ?? ''
  prompt.value = input.prompt ?? ''
  source.value = input.sourceId ?? ''
  voice.value = input.voiceId ?? ''
  consent.value = false
}
watch(() => props.draft, reset, { immediate: true })
watch(
  [conversation, () => messages.value.length, () => tasks.value.map((t) => t.status).join()],
  async () => {
    await nextTick()
    if (messages.value.length) composer.value?.scrollIntoView({ block: 'end' })
  },
  { immediate: true },
)
async function send() {
  if (!prompt.value.trim()) return
  if (
    await run({
      action: 'chat',
      tool: tool.value || undefined,
      style: style.value || undefined,
      prompt: prompt.value.trim(),
      conversationId: conversation.value || undefined,
      sourceId: source.value || undefined,
      voiceId: voice.value || undefined,
      consent: consent.value,
    })
  )
    reset()
}
async function attach(e: Event, target = false) {
  const field = e.target as HTMLInputElement
  const file = field.files?.[0]
  if (file && target) voice.value = (await upload(file, 'sample')) ?? ''
  else if (file) source.value = (await upload(file, tool.value === 'music.cover' ? 'audio' : 'sample')) ?? ''
  field.value = ''
}
function scrollDown() {
  nextTick(() => composer.value?.scrollIntoView({ block: 'end' }))
}
</script>

<template>
  <div class="work">
    <section class="card stack">
      <div class="line between">
        <h2>{{ state.conversations.find((c) => c.id === conversation)?.title || '新的创作' }}</h2>
        <button
          :disabled="busy"
          @click="conversation = ''; reset()"
        >
          <UIcon name="i-lucide-plus" />新会话
        </button>
      </div>
      <select
        v-if="state.conversations.length"
        v-model="conversation"
        :disabled="busy"
        aria-label="历史会话"
        @change="reset()"
      >
        <option value="">新的创作</option>
        <option v-for="c in state.conversations" :key="c.id" :value="c.id">{{ c.title }}</option>
      </select>
      <div v-if="!messages.length" class="starter">
        <UIcon name="i-lucide-audio-waveform" />
        <h1>今天想创作什么？</h1>
        <p>描述一个场景、一种心情，或直接选择创作工具。</p>
        <div class="line">
          <button
            v-for="idea in ['写一首雨夜民谣的歌词', '生成一段轻快的电子音乐', '用温柔的声音朗读晚安']"
            :key="idea"
            class="soft"
            @click="reset({ prompt: idea }); scrollDown()"
          >
            {{ idea }}
          </button>
        </div>
      </div>
      <article v-for="m in messages" :key="m.id" class="stack" :class="{ bubble: m.role === 'user' }">
        <span v-if="m.role !== 'user'" class="kicker">MuseFlow Agent</span>
        <div class="copy">{{ m.text }}</div>
        <div v-if="m.quote" class="proposal stack">
          <div class="line between">
            <h3>{{ labels[m.quote.input.tool] }} · {{ m.quote.input.title }}</h3>
            <span class="chip">{{ m.quote.amount }} {{ labels[m.quote.currency] }}</span>
          </div>
          <p>{{ m.quote.input.style }} {{ m.quote.input.prompt }}</p>
          <small
            v-for="a in state.assets.filter(
              (a) => a.id === m.quote?.input.sourceId || a.id === m.quote?.input.voiceId,
            )"
            :key="a.id"
            >{{ kinds[a.kind] }} · {{ a.title }}</small
          >
          <template v-if="!m.quote.taskId">
            <small>有效至 {{ stamp(m.quote.expiresAt) }} · 确认后冻结积分，交付后扣除。</small>
            <div class="line">
              <button
                class="primary"
                :disabled="busy || Date.parse(m.quote.expiresAt) <= Date.now()"
                @click="run({ action: 'confirm', id: m.quote.id })"
              >
                {{ Date.parse(m.quote.expiresAt) <= Date.now() ? '报价已过期' : '确认生成' }}
              </button>
              <button
                @click="reset({ ...m.quote.input, tool: m.quote.input.tool as Tool }); scrollDown()"
              >
                修改并重新报价
              </button>
            </div>
          </template>
          <template v-for="t in tasks.filter((t) => t.id === m.quote?.taskId)" :key="t.id">
            <div class="line">
              <b>{{ labels[t.status] }}</b>
              <small>{{ t.id.slice(0, 8) }} {{ t.error }}</small>
              <button
                v-if="t.status === 'queued'"
                :disabled="busy"
                @click="run({ action: 'cancel', id: t.id })"
              >
                取消任务
              </button>
            </div>
            <p v-if="t.error === 'PROVIDER_UNREACHABLE'">未能连接音频服务，积分已退回。请检查服务端网络后重试。</p>
            <p v-if="t.status === 'unknown'">积分暂时冻结，请等待管理员核对，避免重复提交。</p>
            <div v-for="a in state.assets.filter((a) => a.taskId === t.id)" :key="a.id" class="stack">
              <div v-if="a.status === 'ready'">
                <div v-if="a.text" class="copy">{{ a.text }}</div>
                <audio v-else-if="a.kind !== 'cover'" controls preload="none" :src="media(a.id)" />
              </div>
              <button @click="inspect(a)">
                {{ labels[a.mode] }} · {{ a.title }} · {{ labels[a.status] }} →
              </button>
            </div>
          </template>
        </div>
      </article>
      <form ref="composer" class="stack composer" @submit.prevent="send">
        <div class="line">
          <select
            v-model="tool"
            aria-label="创作工具"
            :disabled="busy"
            @change="source = ''; voice = ''; consent = false"
          >
            <option value="">Agent 自动选择</option>
            <option v-for="t in state.tools" :key="t.tool" :disabled="!t.enabled" :value="t.tool">
              {{ labels[t.tool] }} · {{ t.enabled ? t.amount + ' 分' : '已停用' }}
            </option>
          </select>
          <input v-model.trim="style" placeholder="风格（可选）" maxlength="80" aria-label="风格" >
        </div>
        <label v-if="tool === 'speech.synthesize'"
          >音色<select v-model="voice">
            <option value="">默认音色</option>
            <option v-for="v in voices" :key="v.id" :value="v.id">{{ v.title }}</option>
          </select></label
        >
        <template v-if="restricted || tool === 'music.generate'">
          <label
            >{{ restricted ? '来源音频' : '关联歌词' }}
            <select v-model="source" :required="restricted" @change="consent = false">
              <option value="">{{ restricted ? '请选择已授权的素材' : '直接根据描述创作' }}</option>
              <option v-for="s in sources" :key="s.id" :value="s.id">{{ s.title }}</option>
            </select>
          </label>
          <template v-if="restricted">
            <label
              >或上传 WAV、MP3、FLAC 文件<input
                type="file"
                accept=".wav,.mp3,.flac"
                :disabled="busy"
                @change="consent = false; attach($event)"
            ></label>
            <template v-if="tool === 'music.cover' && state.audioRouting?.targetSample">
              <label>目标音色录音
                <select v-model="voice" required @change="consent = false">
                  <option value="">请选择已授权的录音</option>
                  <option v-for="s in samples" :key="s.id" :value="s.id">{{ s.title }}</option>
                </select>
              </label>
              <label>或上传目标音色录音
                <input type="file" accept=".wav,.mp3,.flac" :disabled="busy" @change="consent = false; attach($event, true)">
              </label>
              <small>请使用干净的原唱人声轨。Seed-VC 只转换人声，不自动分离或混入伴奏。</small>
            </template>
            <label class="line"
              ><input
                v-model="consent"
                type="checkbox"
                required
              >我确认拥有素材使用权及声音本人授权，同意将其用于{{ labels[tool] }}并在真实模式下发送给{{
                tool === 'music.cover' ? state.audioRouting?.cover : state.audioRouting?.clone
              }}。</label
            >
          </template>
        </template>
        <textarea
          v-model="prompt"
          maxlength="1800"
          required
          rows="3"
          aria-label="创作描述"
          placeholder="说说你的创作想法…"
        />
        <div class="line between">
          <small>{{
            state.mode === 'mock'
              ? '模拟 AI 仅生成示例内容，使用站内积分。'
              : `生成音乐时，歌词和风格会发送至${state.audioRouting?.music ?? '所选音乐服务商'}。`
          }}</small>
          <UButton
            type="submit"
            class="primary"
            trailing-icon="i-lucide-send"
            :loading="busy"
            :disabled="!prompt.trim() || active?.enabled === false"
            >发送</UButton
          >
        </div>
      </form>
    </section>
    <aside class="stack">
      <section class="card stack">
        <h3>当前任务</h3>
        <p v-if="!tasks.length">确认报价后，在这里查看进度。</p>
        <div v-for="t in tasks" :key="t.id">
          <b>{{ t.title }}</b>
          <p>{{ labels[t.status] }} · {{ t.id.slice(0, 8) }}</p>
        </div>
      </section>
      <section class="card stack">
        <h3>创作工具</h3>
        <button
          v-for="t in state.tools"
          :key="t.tool"
          class="between"
          :disabled="!t.enabled || busy"
          @click="reset({ prompt, tool: t.tool as Tool }); scrollDown()"
        >
          {{ labels[t.tool] }}<small>{{ t.enabled ? t.amount + ' ' + labels[t.currency] : '已停用' }}</small>
        </button>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.work {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 268px;
  gap: 22px;
  align-items: start;
}
.starter {
  text-align: center;
  padding: 30px 0;
}
.starter .line {
  justify-content: center;
  margin-top: 20px;
}
.starter .iconify {
  color: var(--accent);
  font-size: 42px;
}
.composer {
  padding-top: 18px;
  border-top: 1px solid var(--line);
}
.composer .line > select,
.composer .line > input:not([type='checkbox']) {
  flex: 1 1 150px;
}
.bubble {
  margin-left: 14%;
  background: var(--soft);
  border-radius: 16px 16px 3px 16px;
  padding: 14px 18px;
}
.proposal {
  border-left: 3px solid var(--accent);
  padding: 16px;
  background: #f8f7ff;
  border-radius: 10px;
}
@media (max-width: 980px) {
  .work {
    grid-template-columns: 1fr;
  }
}
</style>
