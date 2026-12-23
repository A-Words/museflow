<script setup lang="ts">
import { useStudio, labels, stamp } from '~/composables/useStudio'
import type { Action } from '#shared/contracts/studio'
const { state, run, busy } = useStudio()
const data = computed(() => state.value.admin!)
const uuid = () => crypto.randomUUID()
const edit = ref<Extract<Action, { reason: string }>>()
const dialog = ref<HTMLDialogElement>()
function open(action: NonNullable<typeof edit.value>) {
  edit.value = action
  dialog.value?.showModal()
}
async function submit() {
  if (edit.value && (await run(edit.value))) dialog.value?.close()
}
</script>
<template>
  <section class="stack">
    <h1>管理后台</h1>
    <article class="card stack">
      <div class="line between">
        <h2>用户与额度</h2>
        <button @click="open({ action: 'admin.grants', ...data.grants, reason: '' })">
          注册赠额 · {{ data.grants.creation }} / {{ data.grants.voice }}
        </button>
      </div>
      <div v-for="u in data.users" :key="u.id" class="line between">
        <div>
          <b>{{ u.name }} · {{ u.role === 'admin' ? '管理员' : '创作者' }}</b>
          <p>{{ u.email }} · 创作 {{ u.creation }} / 语音 {{ u.voice }}</p>
        </div>
        <div class="line">
          <button
            @click="
              open({
                action: 'admin.adjust',
                userId: u.id,
                currency: 'creation',
                amount: 1,
                requestId: uuid(),
                reason: '',
              })
            "
          >
            调整积分
          </button>
          <button
            :disabled="u.id === state.user.id"
            @click="open({ action: 'admin.user', userId: u.id, enabled: u.status !== 'active', reason: '' })"
          >
            {{ u.status === 'active' ? '停用' : '启用' }}
          </button>
        </div>
      </div>
    </article>
    <section class="card stack">
      <h2>工具与价格</h2>
      <div v-for="t in data.tools" :key="t.tool" class="line between">
        <span>{{ labels[t.tool] }} · {{ t.enabled ? '启用' : '停用' }} · v{{ t.version }}</span>
        <button
          @click="
            open({ action: 'admin.tool', tool: t.tool, amount: t.amount, enabled: t.enabled, reason: '' })
          "
        >
          {{ t.amount }} {{ labels[t.currency] }} · 编辑
        </button>
      </div>
    </section>
    <section class="card stack">
      <h2>任务核对</h2>
      <p v-if="!data.tasks.length">暂无任务</p>
      <div v-for="t in data.tasks" :key="t.id" class="line between">
        <div>
          {{ labels[t.tool] }} · {{ labels[t.status] }}
          <p>{{ t.id }} · {{ stamp(t.createdAt) }}</p>
        </div>
        <button
          v-if="t.status === 'unknown'"
          @click="open({ action: 'admin.release', id: t.id, reason: '' })"
        >
          确认未交付并解冻
        </button>
      </div>
    </section>
    <section class="card stack">
      <h2>审计记录</h2>
      <p v-if="!data.audit.length">暂无记录</p>
      <article v-for="(a, i) in data.audit" :key="i">
        <b>{{ a.action }} · {{ a.reason }}</b>
        <p>{{ stamp(a.createdAt) }} · {{ a.actorId }} → {{ a.targetId }}</p>
      </article>
    </section>
    <dialog ref="dialog" class="card">
      <form v-if="edit" class="stack" @submit.prevent="submit">
        <h2>确认管理操作</h2>
        <p v-if="'userId' in edit">
          {{ data.users.find((u) => u.id === ('userId' in edit! ? edit.userId : ''))?.email }}
        </p>
        <p v-if="edit.action === 'admin.user'">{{ edit.enabled ? '启用' : '停用' }}此账号</p>
        <p v-if="edit.action === 'admin.release'">确认此任务未交付并释放冻结积分？{{ edit.id }}</p>
        <template v-if="edit.action === 'admin.grants'">
          <label
            >注册赠送创作积分<input v-model.number="edit.creation" type="number" min="0" required
          ></label>
          <label>注册赠送语音积分<input v-model.number="edit.voice" type="number" min="0" required ></label>
        </template>
        <template v-if="edit.action === 'admin.adjust'">
          <select v-model="edit.currency" aria-label="积分类型">
            <option value="creation">创作积分</option>
            <option value="voice">语音积分</option>
          </select>
          <label>调整数额（扣减请填负数）<input v-model.number="edit.amount" type="number" required ></label>
        </template>
        <template v-if="edit.action === 'admin.tool'">
          <label class="line"
            ><input v-model="edit.enabled" type="checkbox" >启用{{ labels[edit.tool] }}</label
          >
          <label>每次所需积分<input v-model.number="edit.amount" type="number" min="1" required ></label>
        </template>
        <label>操作原因<textarea v-model.trim="edit.reason" required maxlength="500" /></label>
        <div class="line">
          <button type="button" @click="dialog?.close()">取消</button
          ><button class="primary" :disabled="busy">确认</button>
        </div>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
dialog {
  margin: auto;
  width: min(92vw, 420px);
}
dialog::backdrop {
  background: #231d4655;
}
</style>
