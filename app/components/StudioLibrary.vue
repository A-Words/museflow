<script setup lang="ts">
import { useStudio, labels, stamp, kinds, media } from '~/composables/useStudio'
const { state, busy, run, compose, upload } = useStudio()
const selected = defineModel<string>('selected', { required: true })
const query = ref('')
const kind = ref('')
const status = ref('')
const style = ref('')
const styles = computed(() => [...new Set(state.value.assets.map(a => a.tags[0]).filter(Boolean))])
const date = ref('')
const favorites = ref(false)
const detail = computed(() => state.value.assets.find((a) => a.id === selected.value))
const items = computed(() =>
  state.value.assets.filter(
    (a) =>
      (!kind.value || a.kind === kind.value) &&
      (!status.value || a.status === status.value) &&
      (!style.value || a.tags[0] === style.value) &&
      (!favorites.value || a.favorite) &&
      (!date.value || new Date(a.createdAt).toLocaleDateString('sv-SE') === date.value) &&
      [a.title, ...a.tags, a.text].join(' ').toLowerCase().includes(query.value.toLowerCase()),
  ),
)
async function chooseCover(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  const id = selected.value
  if (file) {
    const coverId = await upload(file, 'cover')
    if (coverId) await run({ action: 'cover', id, coverId })
  }
}
async function change(action: 'rename' | 'delete' | 'revoke') {
  const a = detail.value
  if (!a) return
  if (action === 'rename') {
    const title = window.prompt('新的作品名', a.title)?.trim()
    if (title) await run({ action, id: a.id, title })
  } else if (
    window.confirm(
      action === 'delete'
        ? a.kind === 'voice'
          ? '确认删除声音档案？没有其他档案或任务使用的原始样本也将删除，关联音频将无法访问。'
          : '确认删除该素材？此操作不可撤销。'
        : '确认撤销授权？关联作品将禁止播放、下载和复用。',
    )
  ) {
    if (await run({ action, id: a.id })) selected.value = ''
  }
}
</script>

<template>
  <section class="stack">
    <template v-if="detail">
      <div><button @click="selected = ''">← 返回作品库</button></div>
      <article class="card stack">
        <h1>{{ detail.title }}</h1>
        <small
          >{{ kinds[detail.kind] }} · {{ labels[detail.mode] }} · {{ stamp(detail.createdAt) }} ·
          {{ detail.taskId }}</small
        >
        <p>{{ detail.tags.join(' / ') }}</p>
        <template v-if="detail.status === 'ready'">
          <img
            v-if="detail.kind === 'cover' || detail.coverId"
            class="poster"
            :src="media(detail.coverId || detail.id)"
            alt="作品封面"
          >
          <div v-if="detail.kind === 'lyrics'" class="copy">{{ detail.text }}</div>
          <audio
            v-else-if="detail.kind !== 'cover'"
            :key="detail.id"
            controls
            preload="metadata"
            :src="media(detail.id)"
          />
          <div class="line">
            <button
              v-if="detail.kind === 'lyrics'"
              class="primary"
              @click="compose({ tool: 'music.generate', sourceId: detail.id, prompt: '为这首歌词谱曲' })"
            >
              以歌词生成音乐
            </button>
            <button
              v-if="detail.kind === 'lyrics'"
              @click="compose({ tool: 'lyrics.generate', prompt: '改写以下歌词：' + detail.text })"
            >
              改写歌词
            </button>
            <button
              v-if="detail.kind === 'voice'"
              class="primary"
              @click="compose({ tool: 'speech.synthesize', voiceId: detail.id })"
            >
              使用音色
            </button>
            <button
              v-if="detail.kind === 'audio'"
              class="primary"
              @click="compose({ tool: 'music.cover', sourceId: detail.id, prompt: '翻唱这首歌' })"
            >
              翻唱
            </button>
            <button
              v-if="detail.kind === 'sample'"
              @click="compose({ tool: 'voice.clone', sourceId: detail.id, prompt: '克隆这段声音' })"
            >
              克隆音色
            </button>
            <a class="btn" :href="media(detail.id) + '?download=1'" download>下载{{ kinds[detail.kind] }}</a>
            <a v-if="detail.coverId" class="btn" :href="media(detail.coverId) + '?download=1'" download
              >下载封面</a
            >
            <button :disabled="busy" @click="run({ action: 'favorite', id: detail.id })">
              {{ detail.favorite ? '取消收藏' : '收藏' }}
            </button>
            <button :disabled="busy" @click="change('rename')">重命名</button>
            <button v-if="detail.kind === 'voice'" class="danger" :disabled="busy" @click="change('revoke')">
              撤销授权
            </button>
          </div>
          <label v-if="detail.kind === 'audio'"
            >更换封面<input type="file" accept=".jpeg,.jpg,.png,.webp" :disabled="busy" @change="chooseCover"
          ></label>
        </template>
        <p v-else class="danger">{{ labels[detail.status] || detail.status }} · 无法访问此作品</p>
        <div>
          <button class="danger" :disabled="busy" @click="change('delete')">
            {{ detail.status === 'deletion_pending' ? '重试删除' : '删除' }}
          </button>
        </div>
      </article>
    </template>
    <template v-else>
      <h1>我的作品</h1>
      <div class="line filters">
        <input v-model.trim="query" type="search" aria-label="搜索作品" placeholder="搜索作品、风格或歌词" >
        <select v-model="kind" aria-label="素材类型">
          <option value="">全部类型</option>
          <option v-for="(name, key) in kinds" :key="key" :value="key">{{ name }}</option>
        </select>
        <select v-model="style" aria-label="创作风格">
          <option value="">全部风格</option>
          <option v-for="name in styles" :key="name" :value="name">{{ name }}</option>
        </select>
        <select v-model="status" aria-label="作品状态">
          <option value="">全部状态</option>
          <option v-for="key in ['ready', 'revoked', 'deletion_pending']" :key="key" :value="key">{{ labels[key] }}</option>
        </select>
        <input v-model="date" type="date" aria-label="创作日期" >
        <label class="line"><input v-model="favorites" type="checkbox" >只看收藏</label>
      </div>
      <p v-if="!items.length" class="card">
        {{ state.assets.length ? '未找到匹配的作品。' : '开始创作后，作品将自动保存在这里。' }}
      </p>
      <div class="tiles">
        <button v-for="(a, i) in items" :key="a.id" class="card stack tile" @click="selected = a.id">
          <img
            v-if="a.status === 'ready' && (a.coverId || a.kind === 'cover')"
            class="sleeve"
            :src="media(a.coverId || a.id)"
            loading="lazy"
            alt=""
          >
          <span v-else class="sleeve" :style="{ filter: 'hue-rotate(' + i * 43 + 'deg)' }"
            ><UIcon :name="a.kind === 'lyrics' ? 'i-lucide-text' : 'i-lucide-audio-lines'"
          /></span>
          <strong>{{ a.favorite ? '★ ' : '' }}{{ a.title }}</strong>
          <small>{{ kinds[a.kind] }} · {{ labels[a.mode] }} · {{ labels[a.status] }}</small>
          <small>{{ stamp(a.createdAt) }}</small>
        </button>
      </div>
    </template>
  </section>
</template>
<style scoped>
.filters > input,
.filters > select {
  width: auto;
  flex: 1 1 150px;
}
.poster {
  max-height: 240px;
  border-radius: 14px;
}
.tile {
  justify-content: stretch;
  text-align: left;
  gap: 8px;
}
</style>
