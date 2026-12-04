<script setup lang="ts">
// 보관함 항목 편집 창(docs/edit-plan.md). WEBUI와 확장(firefox-extension/ui/src/ItemEditor.vue)이 같은 파일을 씀.
// 저장은 부모가 함: save(바뀐 칸) — title·status·note·tags·codeManual·fc2 또는 meta(통째, 직접 고친 칸은 edited, 'DB 정보 채워짐'은 filled)
import { computed, reactive, watch } from 'vue'
import SuggestInput from './SuggestInput.vue'
import type { SuggestLists } from './suggest'

type Fc2 = Record<string, any>
type Item = { id: string; title?: string; status?: string; note?: string; tags?: string[]; code?: string | null; codeManual?: string | null; codeKey?: string | null; fc2?: Fc2 | null; meta?: Fc2 | null }
const props = defineProps<{ item: Item | null; busy?: boolean; suggest?: SuggestLists | null }>()
const sg = computed(() => props.suggest || null)
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ save: [fields: Record<string, any>] }>()

const STATUS = [{ value: 'unread', label: '미확인' }, { value: 'reviewing', label: '확인 중' }, { value: 'done', label: '완료' }]
const list = (s: string) => [...new Set(s.split(/[,，\n]/).map(x => x.trim()).filter(Boolean))]
const makerText = (m: any[] = []) => m.map(x => x.site ? `${x.code} (${x.site})` : x.code).join(', ')
const f = reactive({ title: '', status: 'unread', note: '', tags: '', code: '', filled: false,
  fTitle: '', date: '', duration: '', mosaic: '', seller: '', label: '', series: '', homepage: '', actors: '', makers: '', fTags: '', thumb: '' })
let base = ''
const isFc2 = computed(() => /^\d{6,10}$/.test(props.item?.codeKey || '') || !!props.item?.fc2)
// 작품 정보 칸: FC2 품번은 fc2, 그 밖(MetaTube)은 meta
const field = computed(() => isFc2.value ? 'fc2' : 'meta')
const infoOf = (i: Item) => (isFc2.value ? i.fc2 : i.meta) || null
const usable = (c: Fc2 | null) => c && !c.hold && !c.missing && !c.error ? c : null
watch(() => [open.value, props.item] as const, ([o, i]) => {
  if (!o || !i) return
  const raw = infoOf(i), c = usable(raw) || {}
  const fc2 = isFc2.value
  Object.assign(f, { title: i.title || '', status: i.status || 'unread', note: i.note || '', tags: (i.tags || []).join(', '), code: i.codeManual || '',
    filled: typeof raw?.filled === 'boolean' ? raw.filled : !!usable(raw),
    fTitle: c.title || '', date: c.date || '', duration: c.duration || '', mosaic: c.mosaic || '',
    seller: (fc2 ? c.seller?.name : c.maker) || '', label: c.label || '', series: c.series || '', homepage: c.homepage || '',
    actors: (c.actors || []).map((a: any) => typeof a === 'string' ? a : a.name).join(', '), makers: makerText(c.makerCodes),
    fTags: ((fc2 ? c.tags : c.genres) || []).join(', '), thumb: c.thumb || '' })
  base = JSON.stringify(f)
}, { immediate: true })
const hasInfo = computed(() => isFc2.value || !!props.item?.codeKey)
const held = computed(() => { const r = props.item && infoOf(props.item); return !!r && !usable(r) })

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
  if (hasInfo.value) {
    const fc2 = isFc2.value
    const old = usable(infoOf(i)) || {}
    const next: Fc2 = { ...old }
    const edited = new Set<string>(old.edited || [])
    let changed = false
    const set = (k: string, v: any, ch: boolean) => { if (ch) { next[k] = v; edited.add(k); changed = true } }
    set('title', f.fTitle.trim() || null, f.fTitle !== b.fTitle)
    set('date', f.date.trim() || null, f.date !== b.date)
    set('duration', f.duration.trim() || null, f.duration !== b.duration)
    set('mosaic', f.mosaic.trim() || null, f.mosaic !== b.mosaic)
    if (fc2) set('seller', f.seller.trim() ? { name: f.seller.trim(), id: old.seller?.name === f.seller.trim() ? old.seller.id ?? null : null } : null, f.seller !== b.seller)
    else {
      set('maker', f.seller.trim() || null, f.seller !== b.seller)
      set('label', f.label.trim() || null, f.label !== b.label)
      set('series', f.series.trim() || null, f.series !== b.series)
      set('homepage', f.homepage.trim() || null, f.homepage !== b.homepage)
    }
    set('actors', fc2 ? list(f.actors).map(n => ({ name: n, id: (old.actors || []).find((a: any) => a.name === n)?.id ?? null })) : list(f.actors), f.actors !== b.actors)
    set('makerCodes', list(f.makers).map(s => { const m = /^(.*?)\s*\(([^)]*)\)$/.exec(s); return m ? { code: m[1], site: m[2] || null } : { code: s, site: null } }), f.makers !== b.makers)
    set(fc2 ? 'tags' : 'genres', list(f.fTags), f.fTags !== b.fTags)
    set('thumb', f.thumb.trim() || null, f.thumb !== b.thumb)
    if (f.filled !== b.filled) { next.filled = f.filled; if (!f.filled) delete next.checkedAt; changed = true }
    if (changed) {
      next.edited = [...edited]
      if (fc2) next.v ??= 2
      out[field.value] = next
    }
  }
  emit('save', out)
}
</script>

<template>
  <UModal v-model:open="open" title="편집" :description="item?.title || ''" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <form class="item-edit" @submit.prevent="submit">
        <h4>기본</h4>
        <label>제목<UInput v-model="f.title" maxlength="2000" /><small v-if="isFc2" class="text-muted">항목 제목입니다. FC2 작품 제목은 아래 'FC2 제목' 칸에</small></label>
        <div class="row">
          <label>상태<USelect v-model="f.status" :items="STATUS" class="w-32" /></label>
          <label class="grow">품번 <small class="text-muted">비우면 제목에서 자동 (지금 {{ item?.code || '없음' }})</small><UInput v-model="f.code" maxlength="100" placeholder="직접 지정" /></label>
        </div>
        <label>태그 <small class="text-muted">쉼표로 구분</small><SuggestInput v-model="f.tags" multi :items="sg?.tags" /></label>
        <label>메모<UTextarea v-model="f.note" :rows="2" autoresize /></label>
        <template v-if="hasInfo">
          <h4>{{ isFc2 ? 'FC2 정보' : '작품 정보' }} <small class="text-muted">직접 고친 칸은 재수집해도 그대로</small></h4>
          <label class="checkbox"><USwitch v-model="f.filled" />DB 정보 채워짐 <small class="text-muted">{{ f.filled ? "'DB 정보 없음'에서 빠지고 다시 가져오지 않음" : "'DB 정보 없음'에 나오고 다음 수집 때 다시 가져옴" }}</small></label>
          <small v-if="held" class="text-muted">지금은 정보 없음(보류·못 찾음)입니다. 칸에 넣으면 그 값으로 정보를 만듭니다.</small>
          <label>{{ isFc2 ? 'FC2 제목' : '작품 제목' }}<UInput v-model="f.fTitle" maxlength="500" /></label>
          <div class="row">
            <label>판매일<UInput v-model="f.date" placeholder="2026-09-10" class="w-36" /></label>
            <label>수록 시간<UInput v-model="f.duration" placeholder="44:42" class="w-28" /></label>
            <label>모자이크<UInput v-model="f.mosaic" class="w-24" /></label>
          </div>
          <label>{{ isFc2 ? '판매자' : '메이커' }}<SuggestInput v-model="f.seller" maxlength="200" :items="sg?.sellers" /></label>
          <div v-if="!isFc2" class="row">
            <label class="grow">레이블<SuggestInput v-model="f.label" maxlength="200" :items="sg?.labels" /></label>
            <label class="grow">시리즈<SuggestInput v-model="f.series" maxlength="200" :items="sg?.series" /></label>
          </div>
          <label>출연자 <small class="text-muted">쉼표로 구분</small><SuggestInput v-model="f.actors" multi :items="sg?.actors" /></label>
          <label>판매원 품번 <small class="text-muted">쉼표로 구분, 예: MFCS-213 (DMM)</small><UInput v-model="f.makers" /></label>
          <label>{{ isFc2 ? 'FC2 태그' : '장르' }} <small class="text-muted">쉼표로 구분</small><SuggestInput v-model="f.fTags" multi :items="sg?.fTags" /></label>
          <label>썸네일 주소<UInput v-model="f.thumb" maxlength="500" placeholder="https://…" /></label>
          <label v-if="!isFc2">작품 페이지 주소<UInput v-model="f.homepage" maxlength="500" placeholder="https://…" /></label>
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
