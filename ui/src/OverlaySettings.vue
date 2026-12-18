<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { rpc } from './rpc'

type Slot = { id: string; name: string }
const enabled = ref(false), keys = ref<Record<string,string>>({}), slots = ref<Slot[]>([])
const visible = ref(true)
const transparency = ref(0)
let pending: ReturnType<typeof setTimeout>
function adjust(value:number | number[] | undefined) {
  if (typeof value !== 'number') return
  transparency.value = value
  clearTimeout(pending)
  pending = setTimeout(() => {
    void rpc('overlaySettings',{ prefs:{ transparency:value } }).catch(e=>{ error.value=String(e) })
  }, 80)
}
const error = ref(''), ready = ref(false)
async function load() {
  ready.value = false
  error.value = ''
  try {
    const prefs = await rpc<{ transparency?:number; visible?:boolean; enabled:boolean; keys:Record<string,string>; slots:Slot[] }>('overlaySettings')
    transparency.value = prefs.transparency ?? 0
    visible.value = prefs.visible !== false
    enabled.value = prefs.enabled
    keys.value = prefs.keys
    slots.value = prefs.slots
    ready.value = true
  } catch(e) { error.value = String(e) }
}
async function save(on:boolean, next=keys.value, show=visible.value, reset=false) {
  error.value = ''
  try {
    await rpc('overlaySettings',{ prefs:{ visible:show, enabled:on, keys:{...next}, ...(reset ? {layout:null} : {}) } })
    visible.value = show
    enabled.value = on
    keys.value = next
  } catch(e) { error.value = String(e) }
}
function capture(e:KeyboardEvent, id:string) {
  if (e.key === 'Tab') return
  e.preventDefault()
  if (e.repeat) return
  const key = ['Backspace','Delete'].includes(e.key) ? '' : e.key
  if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || (key && !/^(F([1-9]|1\d|2[0-4])|[a-z0-9])$/.test(key))) {
    error.value = 'F1~F24, 영문 또는 숫자 한 키를 누르세요.'
    return
  }
  const next = {...keys.value}
  for (const slot in next) if (next[slot] === key) delete next[slot]
  next[id] = key
  void save(enabled.value,next)
}
onMounted(load)
</script>

<template>
  <section class="flex flex-col gap-3 rounded-lg border border-default p-4">
    <div class="flex items-center justify-between gap-2">
      <h2 class="font-semibold">supjav 다운로드 오버레이</h2>
      <UButton size="xs" variant="soft" @click="load">경로 새로고침</UButton>
    </div>
    <USwitch label="오버레이 표시" :disabled="!ready" :model-value="visible" @update:model-value="save(enabled,keys,$event)"
      description="꺼도 단축키로 검색 결과를 열 수 있습니다." />
    <div class="flex items-center gap-3">
      <span class="shrink-0 text-sm">투명도</span>
      <USlider class="flex-1" aria-label="오버레이 투명도" :disabled="!ready" :model-value="transparency"
        :min="0" :max="90" :step="5" @update:model-value="adjust" />
      <span class="w-10 text-right text-sm tabular-nums">{{ transparency }}%</span>
    </div>
    <div class="flex items-center justify-between gap-2">
      <span class="text-sm text-muted">상단을 끌어 이동하고 오른쪽 아래에서 크기를 조절한 뒤 잠글 수 있습니다.</span>
      <UButton size="xs" variant="soft" :disabled="!ready" @click="save(enabled,keys,visible,true)">위치·크기 초기화</UButton>
    </div>
    <USwitch label="단축키 사용" :disabled="!ready" :model-value="enabled" @update:model-value="save($event)"
      description="supjav 게시물에서 지정한 저장 경로로 검색합니다. 다운로드는 결과를 클릭해야 시작합니다." />
    <template v-if="ready && enabled">
      <p class="text-sm text-muted">입력칸에서 F1~F24, 영문 또는 숫자를 누르세요. Delete로 해제합니다. 중복 키는 새 경로로 이동합니다.</p>
      <label v-for="slot in slots" :key="slot.id" class="flex items-center justify-between gap-3">
        {{ slot.name }}
        <UInput readonly :model-value="keys[slot.id] || ''" placeholder="키 누르기" @keydown.stop="capture($event,slot.id)" />
      </label>
      <p v-if="!slots.length">서버 설정 › Nyaa에서 경로를 추가하세요.</p>
    </template>
    <p v-if="error" class="text-error">{{ error }}</p>
  </section>
</template>
