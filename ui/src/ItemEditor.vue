<script setup lang="ts">
// 보관함 항목 편집 창(docs/edit-plan.md). WEBUI와 확장(firefox-extension/ui/src/ItemEditor.vue)이 같은 파일을 씀.
// 저장은 부모가 함: save(바뀐 칸) — title·status·note·tags·codeManual·fc2 또는 meta(통째, 직접 고친 칸은 edited, 'DB 정보 채워짐'은 filled)
import { computed, reactive, ref, watch } from 'vue'
import SuggestInput from './SuggestInput.vue'
import type { SuggestLists } from './suggest'

type Fc2 = Record<string, any>
type Item = { id: string; updatedAt?: number; supjav?: { thumb?: string } | null; title?: string; titleFrom?: string; urlTitles?: Record<string, string>; url?: string; status?: string; note?: string; tags?: string[]; tagFrom?: Record<string, string[]>; tagsLocked?: boolean; titleLocked?: boolean; code?: string | null; codeManual?: string | null; codeKey?: string | null; fc2?: Fc2 | null; meta?: Fc2 | null }
const props = defineProps<{ item: Item | null; busy?: boolean; suggest?: SuggestLists | null; imgSrc?: (u: string) => string; frameBase?: string; uploadUrl?: string; fetchUrl?: (url: string) => Promise<void> }>()
const sg = computed(() => props.suggest || null)
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ save: [fields: Record<string, any>]; clearFrames: []; uploaded: [] }>()

const STATUS = [{ value: 'unread', label: '미확인' }, { value: 'reviewing', label: '확인 중' }, { value: 'done', label: '완료' }]
const list = (s: string) => [...new Set(s.split(/[,，\n]/).map(x => x.trim()).filter(Boolean))]
const makerText = (m: any[] = []) => m.map(x => x.site ? `${x.code} (${x.site})` : x.code).join(', ')
const f = reactive({ title: '', status: 'unread', note: '', tags: '', code: '', filled: false,
  fTitle: '', date: '', duration: '', mosaic: '', seller: '', label: '', series: '', homepage: '', actors: '', makers: '', fTags: '', thumb: '' })
let base = ''
// 칸마다 잠금(자물쇠) = 작품 정보 edited: 잠근 칸은 수집이 바꾸지 않음. 칸을 고치면 자동으로 잠금
const locks = reactive(new Set<string>())
let baseLocks = ''
const lk = (k: string) => locks.has(k)
const toggle = (k: string) => { if (locks.has(k)) locks.delete(k); else locks.add(k) }
// 제목·태그 잠금(항목 칸 titleLocked·tagsLocked): 잠그면 수집·주소로 가져오기가 안 바꿈, 고치면 자동으로 잠금
const ilocks = reactive(new Set<string>())
const itoggle = (k: string) => { if (ilocks.has(k)) ilocks.delete(k); else ilocks.add(k) }
watch(() => [f.title, f.tags] as const, ([t, g]) => { if (!base) return; const b = JSON.parse(base); if (t !== b.title) { if (t.trim()) ilocks.add('title'); else ilocks.delete('title') } if (g !== b.tags) ilocks.add('tags') })
const K = computed(() => ({ seller: isFc2.value ? 'seller' : 'maker', tags: isFc2.value ? 'tags' : 'genres' }))
// 모자이크: あり / なし / 비움(USelect는 빈 값을 못 써서 '-')
const mosaicItems = computed(() => [{ label: '비움', value: '-' }, { label: 'あり', value: 'あり' }, { label: 'なし', value: 'なし' }, ...(f.mosaic && !['あり', 'なし'].includes(f.mosaic) ? [{ label: f.mosaic, value: f.mosaic }] : [])])
const mosaicSel = computed({ get: () => f.mosaic || '-', set: (v: string) => { f.mosaic = v === '-' ? '' : v } })
// 썸네일 고르기: 출처별로 모아 둔 주소(fc2.thumbs) + 지금 썸네일 + supjav·MetaTube
const SRC: Record<string, string> = { fc2db: 'FC2DB', paipancon: 'paipancon', fc2: 'FC2(MetaTube·공식)', javten: 'FC2HUB', supjav: 'supjav', metatube: 'MetaTube', now: '지금 썸네일', page: '작품 페이지' }
const thumbs = computed(() => {
  const i = props.item; if (!i) return []
  const c = infoOf(i) || {}; const out: { src: string; url: string }[] = []
  const add = (src: string, u: any) => { if (typeof u === 'string' && /^https?:\/\/|^\//.test(u.trim()) && !out.some(o => o.url === u.trim())) out.push({ src, url: u.trim() }) }
  for (const [k, u] of Object.entries(c.thumbs || {})) add(k, u)
  add('now', c.thumb); add('supjav', i.supjav?.thumb)
  if (!isFc2.value) { add('metatube', i.meta?.thumb); add('metatube', i.meta?.cover) }
  if (props.frameBase) for (const p of framePcts.value) add('f' + p, props.frameBase + p)
  return out
})
const pickOpen = reactive({ v: false })
// 영상 장면 썸네일: [썸네일 생성]을 누를 때만 5장(임시), 다시 누르면 새 위치로. 창을 닫으면 서버 임시 장면 지움
const framePcts = ref<number[]>([])
function genFrames() {
  if (framePcts.value.length) emit('clearFrames')
  const s = new Set<number>(); while (s.size < 5) s.add(5 + Math.floor(Math.random() * 91))
  framePcts.value = [...s].sort((a, b) => a - b); pickOpen.v = true
}
watch(open, o => { if (!o && framePcts.value.length) { emit('clearFrames'); framePcts.value = [] } })
const srcLabel = (s: string) => /^f\d+$/.test(s) ? `영상 ${s.slice(1)}%` : SRC[s] || s
const show = (u: string) => u.startsWith('upload:') && props.uploadUrl ? `${props.uploadUrl.replace(/\/upload$/, '')}?v=${u.slice(7)}` : props.imgSrc ? props.imgSrc(u) : u
// 작품 페이지 주소로 가져오기(docs/url-fetch-plan.md): 부모가 서버 호출·다시 읽기
const pageUrl = ref(''), urlBusy = ref(false)
const lastPage = computed(() => { const i = props.item; return (i && (infoOf(i) as any)?.pageUrl) || '' })
async function runFetch() {
  const u = pageUrl.value.trim(); if (!u || !props.fetchUrl || urlBusy.value) return
  urlBusy.value = true
  try { await props.fetchUrl(u); pageUrl.value = '' } finally { urlBusy.value = false }
}
// 썸네일 직접 올리기: 서버가 대표 썸네일로 저장·잠금(thumb = upload:{ms}), 편집 창 칸도 그 값으로
const upBusy = ref(false), upErr = ref(''), upInput = ref<HTMLInputElement | null>(null)
async function upload(e: Event) {
  const el = e.target as HTMLInputElement, file = el.files?.[0]; el.value = ''
  if (!file || !props.uploadUrl) return
  if (file.size > 10 << 20) { upErr.value = '10MB까지 올릴 수 있습니다.'; return }
  upBusy.value = true; upErr.value = ''
  try {
    const r = await fetch(props.uploadUrl, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-hitomi-request': '1' }, body: file })
    const j = await r.json().catch(() => null)
    if (!r.ok) { upErr.value = j?.error || `올리지 못했습니다 (${r.status})`; return }
    f.thumb = j.thumb; locks.add('thumb'); pickOpen.v = false; emit('uploaded')
  } catch (x) { upErr.value = String(x) } finally { upBusy.value = false }
}
function pick(u: string) { f.thumb = u; pickOpen.v = false }
const isFc2 = computed(() => /^\d{6,10}$/.test(props.item?.codeKey || '') || !!props.item?.fc2)
// 작품 정보 칸: FC2 품번은 fc2, 그 밖(MetaTube)은 meta
const field = computed(() => isFc2.value ? 'fc2' : 'meta')
const infoOf = (i: Item) => (isFc2.value ? i.fc2 : i.meta) || null
const usable = (c: Fc2 | null) => c && !c.hold && !c.missing && !c.error ? c : null
// 칸 채우기: 창을 열 때·다른 작품으로 바뀔 때만. 같은 작품 정보가 새로 와도(목록 자동 갱신) 고치던 값은 그대로, 안 고쳤으면 새 값으로
watch(() => [open.value, props.item?.id] as const, ([o]) => { if (o && props.item) fill(props.item) }, { immediate: true })
watch(() => props.item?.updatedAt, () => { if (open.value && props.item && JSON.stringify(f) === base) fill(props.item) })
function fill(i: Item) {
  const raw = infoOf(i), c = usable(raw) || {}
  const fc2 = isFc2.value
  Object.assign(f, { title: i.title || '', status: i.status || 'unread', note: i.note || '', tags: (i.tags || []).join(', '), code: i.codeManual || '',
    filled: typeof raw?.filled === 'boolean' ? raw.filled : !!usable(raw),
    fTitle: c.title || '', date: c.date || '', duration: c.duration || '', mosaic: c.mosaic || '',
    seller: (fc2 ? c.seller?.name : c.maker) || '', label: c.label || '', series: c.series || '', homepage: c.homepage || '',
    actors: (c.actors || []).map((a: any) => typeof a === 'string' ? a : a.name).join(', '), makers: makerText(c.makerCodes),
    thumb: c.thumb || '' })
  base = JSON.stringify(f)
  locks.clear(); for (const k of (raw?.edited || [])) locks.add(k); baseLocks = [...locks].sort().join()
  ilocks.clear(); if (i.titleLocked) ilocks.add('title'); if (i.tagsLocked) ilocks.add('tags')
  pickOpen.v = false
}
const pageTitle = computed(() => { const u = props.item?.urlTitles; return u ? (u[props.item?.url || ''] || Object.values(u)[0] || '') : '' })
const titleSrc = computed(() => { const s = props.item?.titleFrom; return !s ? '' : s === 'manual' ? '직접 넣음' : (SRC[s] || s.replace(/^metatube:/, 'MetaTube '))})
const hasInfo = computed(() => isFc2.value || !!props.item?.codeKey)
const held = computed(() => { const r = props.item && infoOf(props.item); return !!r && !usable(r) })

function submit() {
  const i = props.item
  if (!i) return
  const out: Record<string, any> = {}
  const b = JSON.parse(base)
  if (f.title.trim() !== b.title.trim()) { out.title = f.title.trim(); out.titleFrom = out.title ? 'manual' : null }
  if (f.status !== b.status) out.status = f.status
  if (f.note !== b.note) out.note = f.note
  // 태그 칸 하나(docs/tags-unify-plan.md): 넣은 것 = 출처 '직접'(manual), 뺀 것은 그냥 지움(다시 안 들어오게 하려면 태그 잠금)
  if (f.tags !== b.tags) {
    const now = list(f.tags), prev = list(b.tags), lc = (a: string[]) => a.map(x => x.toLowerCase())
    const from: Record<string, string[]> = {}
    for (const t of now) {
      const k = Object.keys(i.tagFrom || {}).find(x => x.toLowerCase() === t.toLowerCase())
      from[t] = k ? [...i.tagFrom![k]] : []
      if (!lc(prev).includes(t.toLowerCase()) && !from[t].includes('manual')) from[t].push('manual')
    }
    out.tags = now; out.tagFrom = from
  }
  if (ilocks.has('tags') !== !!i.tagsLocked) out.tagsLocked = ilocks.has('tags')
  if (ilocks.has('title') !== !!i.titleLocked) out.titleLocked = ilocks.has('title')
  if (f.code.trim() !== b.code.trim()) out.codeManual = f.code.trim() || null
  if (hasInfo.value) {
    const fc2 = isFc2.value
    const old = usable(infoOf(i)) || {}
    const next: Fc2 = { ...old }
    const edited = new Set<string>(locks)
    let changed = [...locks].sort().join() !== baseLocks
    const set = (k: string, v: any, ch: boolean) => { if (ch) { next[k] = v; edited.add(k); changed = true } }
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
    set('thumb', f.thumb.trim() || null, f.thumb !== b.thumb)
    if (f.filled !== b.filled) { next.filled = f.filled; if (!f.filled) delete next.checkedAt; changed = true }
    if (changed) {
      next.edited = [...edited]; if (!next.edited.length) delete next.edited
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
        <label><span class="lab">제목<UButton type="button" size="xs" variant="ghost" :color="ilocks.has('title') ? 'primary' : 'neutral'" :icon="ilocks.has('title') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="ilocks.has('title') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="itoggle('title')" /></span><UInput v-model="f.title" maxlength="2000" :placeholder="pageTitle || '비우면 DB에서 가져온 제목'" /><small class="text-muted">직접 넣거나 잠그면 재수집해도 안 바뀜. 비우면 DB 제목 → 페이지 제목<template v-if="titleSrc"> · 지금: {{ titleSrc }}</template></small></label>
        <div class="row">
          <label>상태<USelect v-model="f.status" :items="STATUS" class="w-32" /></label>
          <label class="grow">품번 <small class="text-muted">비우면 제목에서 자동 (지금 {{ item?.code || '없음' }})</small><UInput v-model="f.code" maxlength="100" placeholder="직접 지정" /></label>
        </div>
        <label><span class="lab">태그<UButton type="button" size="xs" variant="ghost" :color="ilocks.has('tags') ? 'primary' : 'neutral'" :icon="ilocks.has('tags') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="ilocks.has('tags') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="itoggle('tags')" /></span><small class="text-muted">쉼표로 구분 · 모든 출처 합침 · 잠그면 재수집해도 안 바뀜</small><SuggestInput v-model="f.tags" multi :items="sg?.tags" /></label>
        <label>메모<UTextarea v-model="f.note" :rows="2" autoresize /></label>
        <template v-if="hasInfo">
          <h4>{{ isFc2 ? 'FC2 정보' : '작품 정보' }} <small class="text-muted">🔒 잠근 칸은 수집이 바꾸지 않음 (고친 칸은 자동으로 잠김)</small></h4>
          <label v-if="fetchUrl">작품 페이지 주소로 가져오기<span class="url-row"><UInput v-model="pageUrl" maxlength="2000" placeholder="https://fc2db.net/work/… · JavBus·FANZA 등 작품 페이지" class="grow" @keydown.enter.prevent="runFetch" /><UButton type="button" icon="i-lucide-download" :loading="urlBusy" :disabled="!pageUrl.trim()" @click="runFetch">가져오기</UButton></span><small class="text-muted">가져온 값으로 덮어씀(잠근 칸·직접 넣은 제목 빼고, 출연자·태그는 합침). 고치던 칸은 새로 채워짐<template v-if="lastPage"> · 지난번: <a :href="lastPage" target="_blank" rel="noreferrer" class="underline">{{ lastPage.replace(/^https?:\/\//, '').slice(0, 60) }}</a></template></small></label>
          <label class="checkbox"><USwitch v-model="f.filled" />DB 정보 채워짐 <small class="text-muted">{{ f.filled ? "'DB 정보 없음'에서 빠지고 다시 가져오지 않음" : "'DB 정보 없음'에 나오고 다음 수집 때 다시 가져옴" }}</small></label>
          <small v-if="held" class="text-muted">지금은 정보 없음(보류·못 찾음)입니다. 칸에 넣으면 그 값으로 정보를 만듭니다.</small>
          <div class="row">
            <label><span class="lab">판매일<UButton type="button" size="xs" variant="ghost" :color="lk('date') ? 'primary' : 'neutral'" :icon="lk('date') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('date') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('date')" /></span><UInput v-model="f.date" placeholder="2026-09-10" class="w-36" /></label>
            <label><span class="lab">수록 시간<UButton type="button" size="xs" variant="ghost" :color="lk('duration') ? 'primary' : 'neutral'" :icon="lk('duration') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('duration') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('duration')" /></span><UInput v-model="f.duration" placeholder="44:42" class="w-28" /></label>
            <label><span class="lab">모자이크<UButton type="button" size="xs" variant="ghost" :color="lk('mosaic') ? 'primary' : 'neutral'" :icon="lk('mosaic') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('mosaic') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('mosaic')" /></span><USelect v-model="mosaicSel" :items="mosaicItems" class="w-28" /></label>
          </div>
          <label><span class="lab">{{ isFc2 ? '판매자' : '메이커' }}<UButton type="button" size="xs" variant="ghost" :color="lk(K.seller) ? 'primary' : 'neutral'" :icon="lk(K.seller) ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk(K.seller) ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle(K.seller)" /></span><SuggestInput v-model="f.seller" maxlength="200" :items="sg?.sellers" /></label>
          <div v-if="!isFc2" class="row">
            <label class="grow"><span class="lab">레이블<UButton type="button" size="xs" variant="ghost" :color="lk('label') ? 'primary' : 'neutral'" :icon="lk('label') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('label') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('label')" /></span><SuggestInput v-model="f.label" maxlength="200" :items="sg?.labels" /></label>
            <label class="grow"><span class="lab">시리즈<UButton type="button" size="xs" variant="ghost" :color="lk('series') ? 'primary' : 'neutral'" :icon="lk('series') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('series') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('series')" /></span><SuggestInput v-model="f.series" maxlength="200" :items="sg?.series" /></label>
          </div>
          <label><span class="lab">출연자<UButton type="button" size="xs" variant="ghost" :color="lk('actors') ? 'primary' : 'neutral'" :icon="lk('actors') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('actors') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('actors')" /><small class="text-muted">쉼표로 구분</small></span><SuggestInput v-model="f.actors" multi :items="sg?.actors" /></label>
          <label><span class="lab">판매원 품번<UButton type="button" size="xs" variant="ghost" :color="lk('makerCodes') ? 'primary' : 'neutral'" :icon="lk('makerCodes') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('makerCodes') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('makerCodes')" /><small class="text-muted">쉼표로 구분, 예: MFCS-213 (DMM)</small></span><UInput v-model="f.makers" /></label>
          <div class="thumb-edit">
            <button v-if="f.thumb" type="button" class="thumb-now" title="눌러서 다른 출처 썸네일 고르기" @click="pickOpen.v = !pickOpen.v"><img :src="show(f.thumb)" alt="" referrerpolicy="no-referrer" /></button>
            <label class="grow"><span class="lab">썸네일 주소<UButton type="button" size="xs" variant="ghost" :color="lk('thumb') ? 'primary' : 'neutral'" :icon="lk('thumb') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('thumb') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('thumb')" /><UButton v-if="thumbs.length" type="button" size="xs" variant="soft" color="neutral" @click.prevent="pickOpen.v = !pickOpen.v">출처별 고르기 ({{ thumbs.length }})</UButton><UButton v-if="frameBase" type="button" size="xs" variant="soft" color="neutral" icon="i-lucide-film" @click.prevent="genFrames">{{ framePcts.length ? '썸네일 다시 생성' : '썸네일 생성' }}</UButton><UButton v-if="uploadUrl" type="button" size="xs" variant="soft" color="neutral" icon="i-lucide-upload" :loading="upBusy" @click.prevent="upInput?.click()">썸네일 올리기</UButton></span><span v-if="upErr" class="up-err">{{ upErr }}</span><UInput v-model="f.thumb" maxlength="500" placeholder="https://…" /></label>
            <input v-if="uploadUrl" ref="upInput" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden @change="upload" />
          </div>
          <div v-if="pickOpen.v" class="thumb-pick">
            <button v-for="t in thumbs" :key="t.url" type="button" :class="{ on: t.url === f.thumb }" :title="t.url" @click="pick(t.url)"><img :src="show(t.url)" alt="" referrerpolicy="no-referrer" loading="lazy" /><span>{{ srcLabel(t.src) }}</span></button>
          </div>
          <label v-if="!isFc2"><span class="lab">작품 페이지 주소<UButton type="button" size="xs" variant="ghost" :color="lk('homepage') ? 'primary' : 'neutral'" :icon="lk('homepage') ? 'i-lucide-lock' : 'i-lucide-lock-open'" :title="lk('homepage') ? '잠김: 수집이 안 바꿈 (누르면 풀림)' : '잠그기: 수집이 안 바꿈'" class="lock" @click.prevent="toggle('homepage')" /></span><UInput v-model="f.homepage" maxlength="500" placeholder="https://…" /></label>
        </template>
        <div class="actions">
          <slot name="extra" />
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
.lab{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.lock{padding:2px}
.thumb-edit{display:flex;gap:10px;align-items:end}
.url-row{display:flex;gap:6px}
.up-err{display:block;color:var(--ui-error);font-size:.8rem}
.thumb-now{flex:none;width:96px;border-radius:6px;overflow:hidden;border:1px solid var(--ui-border)}
.thumb-now img,.thumb-pick img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover}
.thumb-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.thumb-pick button{display:grid;gap:2px;font-size:.75rem;text-align:center;border:2px solid transparent;border-radius:6px;overflow:hidden;padding-bottom:2px}
.thumb-pick button.on{border-color:var(--ui-primary)}
</style>
