<script setup lang="ts">
import { useStudio, labels, stamp } from '~/composables/useStudio'
const { state } = useStudio()
const query = ref('')
const entries = computed(() =>
  state.value.wallet.entries.filter((e) => !query.value || e.taskId?.includes(query.value)),
)
</script>
<template>
  <section class="stack">
    <h1>积分与用量</h1>
    <div class="tiles">
      <article v-for="b in state.wallet.balances" :key="b.currency" class="card">
        <strong>{{ labels[b.currency] }}</strong>
        <h2 class="stat">{{ b.available }}</h2>
        <p>可用余额 · 已冻结 {{ b.held }}</p>
      </article>
    </div>
    <section class="card stack">
      <h2>工具价格</h2>
      <div class="line">
        <span v-for="t in state.tools" :key="t.tool" class="chip"
          >{{ labels[t.tool] }} · {{ t.enabled ? t.amount + ' ' + labels[t.currency] : '已停用' }}</span
        >
      </div>
      <p>
        已提交 {{ state.tasks.length }} 个任务，已交付
        {{ state.tasks.filter((t) => t.status === 'succeeded').length }} 个。
      </p>
    </section>
    <section class="card stack">
      <h2>积分流水</h2>
      <input v-model.trim="query" type="search" placeholder="按任务编号筛选" aria-label="按任务编号筛选" >
      <p v-if="!entries.length">暂无流水</p>
      <article v-for="e in entries" :key="e.id" class="line between">
        <div>
          <b>{{ labels[e.currency] }} · {{ labels[e.kind] || e.kind }}</b>
          <p>{{ e.reason }} {{ e.taskId }}</p>
          <small>{{ stamp(e.createdAt) }}</small>
        </div>
        <span
          >可用 {{ e.availableDelta > 0 ? '+' : '' }}{{ e.availableDelta }} · 冻结
          {{ e.heldDelta > 0 ? '+' : '' }}{{ e.heldDelta }}</span
        >
      </article>
    </section>
  </section>
</template>
<style scoped>
.stat {
  font-size: 42px;
  color: var(--accent);
}
</style>
