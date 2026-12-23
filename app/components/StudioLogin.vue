<script setup lang="ts">
const emit = defineEmits<{ signedIn: [] }>()
const signup = ref(false)
const email = ref('')
const password = ref('')
const name = ref('')
const error = ref('')
const busy = ref(false)

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await $fetch(signup.value ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email', {
      method: 'POST',
      body: { email: email.value, password: password.value, name: signup.value ? name.value : undefined },
    })
    emit('signedIn')
  } catch {
    error.value = signup.value
      ? '注册失败，请检查邮箱是否已注册，稍后重试。'
      : '登录失败，请检查邮箱、密码或服务状态。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="welcome">
    <section class="art">
      <div class="wordmark"><UIcon name="i-lucide-audio-lines" />MuseFlow</div>
      <div>
        <p class="kicker">A SPACE FOR YOUR SOUND</p>
        <h1>让一个想法，<br >慢慢成为音乐。</h1>
        <p>从第一句歌词，到下一段旋律。<br >你的创作，由你确认每一步。</p>
      </div>
      <svg viewBox="0 0 640 270" role="img" aria-label="紫色唱片上的月光和声波">
        <defs>
          <linearGradient id="sky" x2=".9" y2="1">
            <stop stop-color="#29254e" />
            <stop offset=".56" stop-color="#6652cd" />
            <stop offset="1" stop-color="#efada6" />
          </linearGradient>
          <linearGradient id="moon" x2=".2" y2="1">
            <stop stop-color="#fff4db" />
            <stop offset="1" stop-color="#fba594" />
          </linearGradient>
        </defs>
        <rect width="640" height="270" fill="url(#sky)" />
        <circle
          v-for="i in 26"
          :key="i"
          cx="424"
          cy="127"
          :r="64 + i * 6"
          stroke="white"
          stroke-opacity=".17"
          fill="none"
        />
        <circle cx="424" cy="127" r="64" fill="url(#moon)" />
        <path
          v-for="i in 45"
          :key="i"
          :d="`M0 ${80 + i * 3} C220 ${300 - i * 6} 218 ${-90 + i * 10} 394 ${154 + i * 2} S600 ${70 + i * 4} 670 ${118 + i * 4}`"
          fill="none"
          stroke="white"
          stroke-opacity=".55"
        />
      </svg>
    </section>
    <section class="access">
      <form class="stack" @submit.prevent="submit">
        <div class="line between">
          <span class="kicker">{{ signup ? '创建账号' : '欢迎登录' }}</span>
          <button
            type="button"
            class="soft"
            :disabled="busy"
            @click="
              signup = !signup
              error = ''
            "
          >
            <UIcon :name="signup ? 'i-lucide-arrow-left' : 'i-lucide-user-plus'" />
            {{ signup ? '返回登录' : '注册' }}
          </button>
        </div>
        <div>
          <h2>{{ signup ? '创建你的创作空间' : '欢迎回来' }}</h2>
          <p>{{ signup ? '注册后开始保存你的灵感与作品。' : '登录后继续音乐创作。' }}</p>
        </div>
        <label v-if="signup"
          >昵称<input
            v-model.trim="name"
            autocomplete="nickname"
            maxlength="30"
            required
            placeholder="如何称呼你"
        ></label>
        <label
          >邮箱<input
            v-model.trim="email"
            type="email"
            autocomplete="email"
            required
            placeholder="you@example.com"
        ></label>
        <label
          >密码<input
            v-model="password"
            type="password"
            minlength="8"
            maxlength="128"
            :autocomplete="signup ? 'new-password' : 'current-password'"
            required
            placeholder="至少 8 位"
        ></label>
        <p v-if="error" class="danger" role="alert">{{ error }}</p>
        <UButton type="submit" class="primary" block :loading="busy" trailing-icon="i-lucide-arrow-right">{{
          signup ? '创建工作区' : '进入工作区'
        }}</UButton>
      </form>
    </section>
  </main>
</template>

<style scoped>
.welcome {
  min-height: 100dvh;
  display: grid;
  grid-template-columns: 52% 48%;
  background: white;
}
.art {
  background: linear-gradient(135deg, #f6f6ff, #e8e5fd 65%, #f9edf1);
  display: flex;
  flex-direction: column;
  align-items: start;
  justify-content: space-between;
  padding: 7vh 7vw;
  gap: 36px;
}
.art svg {
  border-radius: 22px;
  width: 100%;
  max-width: 700px;
}
.art h1 {
  font-size: clamp(36px, 4.3vw, 78px);
  line-height: 1.2;
  letter-spacing: -0.05em;
  margin: 20px 0;
}
.art p:not(.kicker) {
  font-size: 17px;
  line-height: 1.9;
}
.access {
  display: grid;
  place-items: center;
  padding: 40px 24px;
}
.access form {
  width: min(100%, 390px);
  gap: 24px;
}
.access input,
.access .primary {
  padding: 13px 16px;
}
.access h2 {
  font-size: 28px;
  margin-bottom: 6px;
}
@media (max-width: 760px) {
  .welcome {
    display: block;
  }
  .art {
    gap: 0;
    padding: 25px;
    position: relative;
    overflow: hidden;
  }
  .art h1 {
    font-size: 26px;
    margin-bottom: 0;
  }
  .art p {
    display: none;
  }
  .art svg {
    position: absolute;
    left: 62%;
    width: 270px;
    top: 32px;
    transform: rotate(-12deg);
  }
}
</style>
