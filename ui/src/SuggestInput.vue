<script setup lang="ts">
// 입력칸 + 아래 추천 목록(docs/editor-autocomplete-plan.md A안). WEBUI와 확장(firefox-extension/ui/src/SuggestInput.vue)이 같은 파일을 씀.
// multi: 쉼표로 여러 개(마지막 조각으로 찾음), 아니면 칸 전체가 한 이름
import { computed, ref } from 'vue'
import type { Suggest } from './suggest'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ items?: Suggest[]; multi?: boolean }>(), { items: () => [], multi: false })
const model = defineModel<string>({ required: true })
const focused = ref(false)
const at = ref(0)
const norm = (s: string) => s.trim().toLowerCase()
const parts = computed(() => props.multi ? model.value.split(/[,，]/) : [model.value])
const piece = computed(() => norm(parts.value[parts.value.length - 1] || ''))
const shown = computed(() => {
  if (!focused.value || !piece.value) return []
  const used = new Set(parts.value.slice(0, -1).map(norm))
  return props.items.filter(s => { const n = norm(s.name); return n !== piece.value && !used.has(n) && n.includes(piece.value) }).slice(0, 8)
})
function pick(s: Suggest) {
  model.value = props.multi ? [...parts.value.slice(0, -1).map(x => x.trim()).filter(Boolean), s.name].join(', ') + ', ' : s.name
  at.value = 0
}
function key(e: KeyboardEvent) {
  const list = shown.value
  if (!list.length) return
  if (e.key === 'ArrowDown') at.value = (at.value + 1) % list.length
  else if (e.key === 'ArrowUp') at.value = (at.value + list.length - 1) % list.length
  else if (e.key === 'Enter' || e.key === 'Tab') pick(list[Math.min(at.value, list.length - 1)]!)
  else if (e.key === 'Escape') { focused.value = false; e.stopPropagation() }
  else return
  e.preventDefault()
}
</script>

<template>
  <div class="suggest">
    <UInput v-model="model" v-bind="$attrs" autocomplete="off" class="w-full" @focus="focused = true" @blur="focused = false" @keydown="key" @update:model-value="at = 0; focused = true" />
    <ul v-if="shown.length" class="suggest-list" role="listbox">
      <li v-for="(s, k) in shown" :key="s.name" role="option" :aria-selected="k === at" :class="{ on: k === at }" @mousedown.prevent @click="pick(s)">{{ s.name }}<small>{{ s.n }}</small></li>
    </ul>
  </div>
</template>

<style scoped>
.suggest{position:relative}
.suggest-list{position:absolute;z-index:50;left:0;right:0;top:calc(100% + 2px);margin:0;padding:4px;list-style:none;background:var(--ui-bg-elevated);border:1px solid var(--ui-border);border-radius:var(--ui-radius);max-height:260px;overflow:auto;box-shadow:0 6px 18px rgb(0 0 0/.35)}
.suggest-list li{display:flex;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:calc(var(--ui-radius)*.75);cursor:pointer;font-size:.875rem}
.suggest-list li.on,.suggest-list li:hover{background:var(--ui-bg-accented)}
.suggest-list small{color:var(--ui-text-muted)}
</style>
