<script setup lang="ts">
// 보관함 항목 편집 창(docs/edit-plan.md). WEBUI와 확장(firefox-extension/ui/src/ItemEditor.vue)이 같은 파일을 씀.
// 저장은 부모가 함: save(바뀐 칸) — title·status·note·tags·codeManual·fc2(통째, 직접 고친 칸은 fc2.edited에 기록)
import { computed, reactive, watch } from 'vue'

type Fc2 = Record<string, any>
type Item = { id: string; title?: string; status?: string; note?: string; tags?: string[]; code?: string | null; codeManual?: string | null; codeKey?: string | null; fc2?: Fc2 | null }
const props = defineProps<{ item: Item | null; busy?: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ save: [fields: Record<string, any>] }>()

const STATUS = [{ value: 'unread', label: '미확인' }, { value: 'reviewing', label: '확인 중' }, { value: 'done', label: '완료' }]
const list = (s: string) => [...new Set(s.split(/[,，\n]/).map(x => x.trim()).filter(Boolean))]
const makerText = (m: any[] = []) => m.map(x => x.site ? `${x.code} (${x.site})` : x.code).join(', ')
const f = reactive({ title: '', status: 'unread', note: '', tags: '', code: '', hold: false,
  fTitle: '', date: '', duration: '', mosaic: '', seller: '', actors: '', makers: '', fTags: '', thumb: '' })
let base = ''
const fc2Of = (i: Item) => i.fc2 && !i.fc2.hold && !i.fc2.missing ? i.fc2 : null
watch(() => [open.value, props.item] as const, ([o, i]) => {
  if (!o || !i) return
  const c = fc2Of(i) || {}
  Object.assign(f, { title: i.title || '', status: i.status || 'unread', note: i.note || '', tags: (i.tags || []).join(', '), code: i.codeManual || '', hold: false,
    fTitle: c.title || '', date: c.date || '', duration: c.duration || '', mosaic: c.mosaic || '', seller: c.seller?.name || '',
    actors: (c.actors || []).map((a: any) => a.name).join(', '), makers: makerText(c.makerCodes), fTags: (c.tags || []).join(', '), thumb: c.thumb || '' })
  base = JSON.stringify(f)
}, { immediate: true })
const isFc2 = computed(() => /^\d{6,10}$/.test(props.item?.codeKey || '') || !!props.item?.fc2)
const held = computed(() => !!props.item?.fc2?.hold || !!props.item?.fc2?.missing)

function submit() {
  const i = props.item
  if (!i) return
  const out: Record<string, any> = {}
  const b = JSON.parse(base)
  if (f.title.trim() !== b.title.trim()) out.title = f.title.trim()
  if (f.status !== b.status) out.status = f.status
  if (f.note !== b.note) out.note = f.note
  if (f.tags !== b.tags) out.tags = list(f.tags)
  if (f.code.trim() !== b.code.trim()) out.codeManual = f.code.trim() || null
  if (held.value && f.hold) out.fc2 = null // 보류 해제 → 다시 수집 대상
  else if (isFc2.value && !held.value) {
    const old = fc2Of(i) || {}
    const next: Fc2 = { ...old }
    const set = (k: string, v: any, changed: boolean) => { if (changed) { next[k] = v; edited.add(k) } }
    const edited = new Set<string>(old.edited || [])
    set('title', f.fTitle.trim() || null, f.fTitle !== b.fTitle)
    set('date', f.date.trim() || null, f.date !== b.date)
    set('duration', f.duration.trim() || null, f.duration !== b.duration)
    set('mosaic', f.mosaic.trim() || null, f.mosaic !== b.mosaic)
    set('seller', f.seller.trim() ? { name: f.seller.trim(), id: old.seller?.name === f.seller.trim() ? old.seller.id ?? null : null } : null, f.seller !== b.seller)
    set('actors', list(f.actors).map(n => ({ name: n, id: (old.actors || []).find((a: any) => a.name === n)?.id ?? null })), f.actors !== b.actors)
    set('makerCodes', list(f.makers).map(s => { const m = /^(.*?)\s*\(([^)]*)\)$/.exec(s); return m ? { code: m[1], site: m[2] || null } : { code: s, site: null } }), f.makers !== b.makers)
    set('tags', list(f.fTags), f.fTags !== b.fTags)
    set('thumb', f.thumb.trim() || null, f.thumb !== b.thumb)
    if (edited.size !== (old.edited || []).length) { next.edited = [...edited]; next.v ??= 2; out.fc2 = next }
  }
  emit('save', out)
}
</script>

<template>
  <UModal v-model:open="open" title="편집" :description="item?.title || ''" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <form class="item-edit" @submit.prevent="submit">
        <h4>기본</h4>
        <label>제목<UInput v-model="f.title" maxlength="2000" /></label>
        <div class="row">
          <label>상태<USelect v-model="f.status" :items="STATUS" class="w-32" /></label>
          <label class="grow">품번 <small class="text-muted">비우면 제목에서 자동 (지금 {{ item?.code || '없음' }})</small><UInput v-model="f.code" maxlength="100" placeholder="직접 지정" /></label>
        </div>
        <label>태그 <small class="text-muted">쉼표로 구분</small><UInput v-model="f.tags" /></label>
        <label>메모<UTextarea v-model="f.note" :rows="2" autoresize /></label>
        <template v-if="isFc2">
          <h4>FC2 정보 <small class="text-muted">직접 고친 칸은 재수집해도 그대로</small></h4>
          <label v-if="held" class="checkbox"><USwitch v-model="f.hold" />보류(정보 없음) 해제 → 다음 FC2 정보 수집 때 다시 가져옴</label>
          <template v-else>
            <label>FC2 제목<UInput v-model="f.fTitle" maxlength="500" /></label>
            <div class="row">
              <label>판매일<UInput v-model="f.date" placeholder="2026-09-10" class="w-36" /></label>
              <label>수록 시간<UInput v-model="f.duration" placeholder="44:42" class="w-28" /></label>
              <label>모자이크<UInput v-model="f.mosaic" class="w-24" /></label>
            </div>
            <label>판매자<UInput v-model="f.seller" maxlength="200" /></label>
            <label>출연자 <small class="text-muted">쉼표로 구분</small><UInput v-model="f.actors" /></label>
            <label>판매원 품번 <small class="text-muted">쉼표로 구분, 예: MFCS-213 (DMM)</small><UInput v-model="f.makers" /></label>
            <label>FC2 태그 <small class="text-muted">쉼표로 구분</small><UInput v-model="f.fTags" /></label>
            <label>썸네일 주소<UInput v-model="f.thumb" maxlength="500" /></label>
          </template>
        </template>
        <div class="actions">
          <UButton type="button" variant="ghost" color="neutral" @click="open = false">취소</UButton>
          <UButton type="submit" :loading="busy">저장</UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>

<style scoped>
.item-edit{display:grid;gap:10px}
.item-edit h4{margin:6px 0 0;font-weight:600}
.item-edit label{display:grid;gap:4px;font-size:.875rem}
.item-edit label.checkbox{display:flex;align-items:center;gap:8px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:end}
.grow{flex:1;min-width:180px}
.actions{display:flex;justify-content:flex-end;gap:8px}
</style>
