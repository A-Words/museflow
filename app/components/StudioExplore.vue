<script setup lang="ts">
import { useStudio } from '~/composables/useStudio'
const { state, busy, run, compose } = useStudio()
</script>
<template>
  <section class="stack">
    <header class="line between">
      <div>
        <h1>灵感推荐</h1>
        <p>
          {{
            state.personalized
              ? '根据你的创作和收藏，发现相似风格。'
              : '浏览精选灵感，开启个性化后将参考创作偏好。'
          }}
        </p>
      </div>
      <button :disabled="busy" @click="run({ action: 'personalize', enabled: !state.personalized })">
        {{ state.personalized ? '关闭' : '开启' }}个性化推荐
      </button>
    </header>
    <p v-if="!state.recommendations.length">暂无推荐</p>
    <div class="tiles">
      <article v-for="(r, i) in state.recommendations" :key="r.id" class="card stack">
        <div class="sleeve" :style="{ filter: 'hue-rotate(' + i * 52 + 'deg)' }">{{ r.style }}</div>
        <h2>{{ r.title }}</h2>
        <p>{{ r.prompt }}</p>
        <small>{{ r.reason }}</small>
        <audio controls preload="none" :src="'/api/inspiration/' + r.id" />
        <div class="line">
          <button class="primary" @click="compose({ prompt: r.prompt, style: r.style })">以此创作</button>
          <button :disabled="busy" @click="run({ action: 'favorite', id: r.id })">
            {{ r.favorite ? '取消收藏' : '收藏' }}
          </button>
        </div>
      </article>
    </div>
  </section>
</template>
