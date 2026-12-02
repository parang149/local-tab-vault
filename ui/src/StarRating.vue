<script setup lang="ts">
// 별점 0.5~5.0(0.5 단위). 별 왼쪽 반 = .5, 오른쪽 반 = 정수, 지금 값을 다시 누르면 지움.
// 키보드: ←→(↑↓) 0.5씩, Delete·Backspace 지움. WEBUI와 확장이 같은 파일을 복사해 씀.
import { computed, ref } from 'vue'

const props = defineProps<{ modelValue?: number | null; disabled?: boolean; label?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()
const hover = ref<number | null>(null)
const shown = computed(() => hover.value ?? props.modelValue ?? 0)

function at(e: MouseEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  return Math.min(5, Math.max(0.5, Math.ceil(((e.clientX - r.left) / r.width) * 10) / 2))
}
function set(v: number | null) { if (!props.disabled && v !== (props.modelValue ?? null)) emit('update:modelValue', v) }
function click(e: MouseEvent) { const v = at(e); set(v === props.modelValue ? null : v); hover.value = null }
function move(e: PointerEvent) { if (!props.disabled && e.pointerType === 'mouse') hover.value = at(e) }
function key(e: KeyboardEvent) {
  const v = props.modelValue ?? 0
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') set(Math.min(5, v + 0.5))
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') set(v - 0.5 >= 0.5 ? v - 0.5 : null)
  else if (e.key === 'Delete' || e.key === 'Backspace') set(null)
  else return
  e.preventDefault()
}
</script>

<template>
  <span class="star-rating" :class="{ disabled }">
    <span role="slider" :tabindex="disabled ? -1 : 0" :aria-label="label || '별점'" aria-valuemin="0" aria-valuemax="5"
      :aria-valuenow="modelValue ?? 0" :aria-valuetext="modelValue ? `${modelValue}점` : '별점 없음'" :aria-disabled="disabled || undefined"
      class="stars" @click="click" @keydown="key" @pointermove="move" @pointerleave="hover = null">
      <span class="row base" aria-hidden="true"><span v-for="i in 5" :key="i">★</span></span>
      <span class="row fill" aria-hidden="true" :style="{ width: `${shown * 20}%` }"><span v-for="i in 5" :key="i">★</span></span>
    </span>
    <span class="value">{{ shown ? shown.toFixed(1) : '' }}</span>
  </span>
</template>

<style scoped>
.star-rating{display:inline-flex;align-items:center;gap:8px}
.stars{position:relative;display:inline-block;cursor:pointer;touch-action:manipulation;border-radius:6px;user-select:none;-webkit-user-select:none}
.stars:focus-visible{outline:2px solid var(--ui-primary);outline-offset:2px}
.disabled .stars{cursor:default;opacity:.6}
.row{display:flex;white-space:nowrap}
.row span{width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;font-size:28px;line-height:1;flex:none}
.base{color:var(--ui-border-accented)}
.fill{position:absolute;inset:0 auto 0 0;overflow:hidden;color:#f5b301;pointer-events:none}
.value{min-width:2.2em;font-variant-numeric:tabular-nums;color:var(--ui-text-muted);font-size:14px}
</style>
