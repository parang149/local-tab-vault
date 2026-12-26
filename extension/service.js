import { extractCode, codeKey, applyCode } from './code.js';
import { mergeFc2, intoItem } from './fc2merge.js';
import { STATUSES, check, source, sourceKey, sameTab, newItem, queryItems, validateBackup, restricted, newestCompare } from './model.js';
import { POST_META_SCRIPT, parsePostMeta, fillSupjav, applyListPost, postId } from './collector.js';

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
}
const SUPJAV_LIST = /^https:\/\/supjav\.com\/(?:[a-z]{2}\/)?category\//i;
// 편집 창(ItemEditor) 저장: 제목·상태·메모·태그·품번 직접 지정·FC2 정보(docs/edit-plan.md). 품번 칸은 db.commit이 다시 계산
function applyEdit(i, f, now) {
  const str = (v, n) => typeof v === 'string' && v.length <= n;
  if ('title' in f) {
    // 제목 = 작품 제목, 직접 넣으면 manual(비우면 DB 제목 → 페이지 제목). 품번은 페이지 제목에서 계산하므로 안 바뀜
    check(str(f.title, 2000), '제목을 확인하세요.'); i.title = f.title.trim();
    if (i.title) i.titleFrom = 'manual'; else delete i.titleFrom;
  }
  if ('status' in f) { check(Object.hasOwn(STATUSES, f.status), '상태를 확인하세요.'); if (f.status === 'done' && i.status !== 'done') i.completedAt = now; i.status = f.status; }
  if ('note' in f) { check(str(f.note, 100000), '메모를 확인하세요.'); i.note = f.note; }
  if ('tags' in f) { check(Array.isArray(f.tags) && f.tags.length <= 300 && f.tags.every(t => str(t, 200)), '태그를 확인하세요.'); i.tags = [...new Set(f.tags)]; }
  if ('tagFrom' in f) { check(f.tagFrom && typeof f.tagFrom === 'object' && !Array.isArray(f.tagFrom) && Object.keys(f.tagFrom).length <= 300, '태그 출처를 확인하세요.'); i.tagFrom = f.tagFrom; }
  for (const k of ['tagsLocked', 'titleLocked']) if (k in f) { check(f[k] === null || typeof f[k] === 'boolean', '잠금 값을 확인하세요.'); if (f[k]) i[k] = true; else delete i[k]; }
  delete i.tagsHidden;
  if ('codeManual' in f) { check(f.codeManual === null || str(f.codeManual, 100), '품번을 확인하세요.'); i.codeManual = f.codeManual?.trim() || null; }
  if ('fc2' in f) { check(f.fc2 === null || (typeof f.fc2 === 'object' && !Array.isArray(f.fc2)), 'FC2 정보를 확인하세요.'); if (f.fc2 === null) delete i.fc2; else i.fc2 = f.fc2; }
  if ('meta' in f) { check(f.meta === null || (typeof f.meta === 'object' && !Array.isArray(f.meta)), '작품 정보를 확인하세요.'); if (f.meta === null) delete i.meta; else i.meta = f.meta; }
}
// 글 번호로 항목 찾기. 다른 supjav 글로 이미 묶인 항목은 뺌
function byPostId(items, id) {
  const live = items.filter(i => i.deletedAt === null);
  return live.find(i => String(i.supjav?.id || postId(i.url) || '') === id) || live.find(i => !i.supjav?.id && !postId(i.url) && (i.urls || []).some(u => postId(u) === id)) || null;
}
export class VaultService {
  constructor(db, api) {
    this.db = db; this.api = api; this.session = crypto.randomUUID(); this.tail = Promise.resolve();
    this.previews = new Map(); this.tidyPlans = new Map(); this.epochs = new Map();
    this.suppressedRemovals = new Set(); this.watchedTabs = new Map(); this.syncEnabled = false; this.workflowBusy = false; this.workOrder = 'oldest'; this.workMode = 'tab'; this.doneRemovals = new Set(); this.skipped = new Set(); this.ready = this.initializeSync();
  }
  async initializeSync() {
    try {
      const { settings } = await this.db.snapshot();
      // Work is deliberately not resumed after a restart: events may have been missed.
      this.syncEnabled = false;
      await this.db.commit({settings:[{id:'auto-sync',enabled:false,updatedAt:Date.now()},{id:'workflow',enabled:false,updatedAt:Date.now()}],workTabs:[...(await this.db.snapshot()).workTabs.map(t=>({...t,stale:true}))]});
    } catch { this.syncEnabled = false; }
  }
  async refreshWatchedTabs() {
    const tabs = await this.normalTabs();
    this.watchedTabs.clear();
    for (const tab of tabs) if (!tab.incognito && !this.isOwn(tab.url) && typeof tab.url === 'string') this.watchedTabs.set(tab.id,{url:tab.url,windowId:tab.windowId,incognito:false});
  }
  async setAutoSync({ enabled, mode }) {
    check(typeof enabled === 'boolean', '동기화 설정이 올바르지 않습니다.');
    if (enabled) this.workMode = mode === 'vault' ? 'vault' : 'tab';
    this.skipped.clear(); this.doneRemovals.clear();
    await this.ready;
    if (enabled) {
      const {items}=await this.db.snapshot();
      check(items.some(i=>i.deletedAt===null && i.status!=='done' && !restricted(i.url)), '작업할 미완료 항목이 없습니다.');
      await this.refreshWatchedTabs();
      await this.db.commit({workTabs:[]}); this.workflowBusy=true;
    } else { this.watchedTabs.clear(); this.workflowBusy=false; }
    await this.db.commit({settings:[{id:'auto-sync',enabled,updatedAt:Date.now()},{id:'workflow',enabled,updatedAt:Date.now()}]});
    this.syncEnabled=enabled;
    // 보관함 작업: 정렬 순서의 첫 미완료 항목을 연다
    if(enabled && this.workMode==='vault') { const {items}=await this.db.snapshot(); const r=await this.openNext(items,new Set()); if(r.finished) throw new Error('작업할 미완료 항목이 없습니다.'); }
    return {enabled:this.syncEnabled,mode:this.workMode,tracked:this.watchedTabs.size};
  }
  // 품번 칸이 없는 기존 항목을 한 번 채운다 (서버 연동 중이면 대기열로 올라감)
  async backfillCodes() {
    await this.ready;
    const { items } = await this.db.snapshot();
    const todo = items.filter(i => !Object.hasOwn(i, 'codeKey'));
    if (todo.length) await this.db.commit({ items: todo });
    // 품번 규칙 2판(docs/av-meta-plan.md: 구분자·자릿수 통일, caribPR·Tokyo-Hot·supjav 일반 품번): 한 번 다시 계산, 바뀐 항목만 저장(연동 중이면 서버로)
    const store0 = globalThis.localStorage;
    let recoded = 0;
    if (store0 && store0.getItem('code-rule-v2') !== '1') {
      const { items: all } = await this.db.snapshot();
      const changed = all.filter(i => { const c = { ...i }; return applyCode(c) && (c.code !== i.code || c.codeKey !== i.codeKey); });
      if (changed.length) await this.db.commit({ items: changed });
      recoded = changed.length;
      store0.setItem('code-rule-v2', '1');
    }
    // Heydouga 품번(docs/heydouga-plan.md): 한 번 더 다시 계산(직접 넣은 품번·기록 전용은 applyCode가 그대로 둠)
    if (store0 && store0.getItem('code-rule-v3') !== '1') {
      const { items: all } = await this.db.snapshot();
      const changed = all.filter(i => { const c = { ...i }; return applyCode(c) && (c.code !== i.code || c.codeKey !== i.codeKey); });
      if (changed.length) await this.db.commit({ items: changed });
      recoded += changed.length;
      store0.setItem('code-rule-v3', '1');
    }
    // Tokyo-Hot·긴 영문·아마추어·10musume 8자리 품번: 한 번 더
    if (store0 && store0.getItem('code-rule-v7') !== '1') {
      const { items: all } = await this.db.snapshot();
      const changed = all.filter(i => { const c = { ...i }; return applyCode(c) && (c.code !== i.code || c.codeKey !== i.codeKey); });
      if (changed.length) await this.db.commit({ items: changed });
      recoded += changed.length;
      store0.setItem('code-rule-v7', '1');
    }
    // 서버 연동 중이면 품번 칸을 서버에 한 번 맞춘다 (예전 버전은 연동 준비 전에 채워서 대기열에 안 들어갔음)
    let queued = 0;
    const store = globalThis.localStorage;
    if (this.db.sync && store && store.getItem('code-sync-v1') !== '1') {
      const { items: all } = await this.db.snapshot();
      const list = all.filter(i => i.codeKey).map(i => ({ id: i.id, fields: { code: i.code, codeKey: i.codeKey } }));
      await this.db.queuePatches(list); queued = list.length;
      store.setItem('code-sync-v1', '1');
    }
    return { filled: todo.length, queued, recoded };
  }
  async autoSyncState() { await this.ready; return {enabled:this.syncEnabled,mode:this.workMode}; }
  async themeState() { const {settings}=await this.db.snapshot(); return {settings:settings.find(s=>s.id==='theme')?.theme || 'system'}; }
  async setTheme({theme}) { check(['system','light','dark'].includes(theme),'테마 설정이 올바르지 않습니다.'); await this.db.commit({settings:[{id:'theme',theme,updatedAt:Date.now()}]}); return {theme}; }
  async onTabCreated(tab) {
    if(this.syncEnabled) await this.onTabUpdated(tab.id,{status:'complete'});
  }
  async onTabUpdated(id, change) {
    this.changed(id);
    if (!this.syncEnabled || (change.url === undefined && change.status !== 'complete')) return;
    try { const tab=(await this.normalTabs()).find(t=>t.id===id); if(!tab || typeof tab.url!=='string') this.watchedTabs.delete(id); else this.watchedTabs.set(id,{url:tab.url,windowId:tab.windowId,incognito:false}); } catch { this.watchedTabs.delete(id); }
  }
  async onTabRemoved(id, info={}) {
    const previous=this.watchedTabs.get(id);this.watchedTabs.delete(id);this.changed(id);
    const doneClose=this.doneRemovals.delete(id);
    if(this.suppressedRemovals.delete(id)) return {changed:0};
    if(!this.syncEnabled || !this.workflowBusy || info.isWindowClosing || !previous || previous.incognito || this.isOwn(previous.url) || restricted(previous.url)) return {changed:0};
    const {items:archive}=await this.db.snapshot();
    const current=archive.find(i=>i.deletedAt===null && i.status!=='done' && i.url===previous.url);
    if(!current) return {changed:0};
    // 보관함 작업: 확장이 완료로 닫은 탭(다운로드·nyaa 탭 닫기)만 완료, 그 밖의 닫기는 미완료로 두고 건너뛰어 다음 항목
    if(this.workMode==='vault' && !doneClose) { this.skipped.add(current.id); return {changed:0,...await this.openNext(archive,new Set([current.id]),previous.windowId)}; }
    const live=await this.normalTabs();
    try {
      for(const duplicate of live.filter(t=>t.url===previous.url)) {
        const tab=await this.api.tabs.get(duplicate.id);
        if(tab.incognito || tab.url!==previous.url || tab.pendingUrl || tab.windowId!==duplicate.windowId) return {changed:0,closeFailed:true};
        this.suppressedRemovals.add(tab.id);
        try { await this.api.tabs.remove(tab.id); }
        catch(e) { this.suppressedRemovals.delete(tab.id); throw e; }
      }
      if((await this.normalTabs()).some(t=>t.url===previous.url)) return {changed:0,closeFailed:true};
    } catch { return {changed:0,closeFailed:true}; }
    const stateBefore=await this.db.snapshot();
    const {items}=await this.db.snapshot(); const now=Date.now(); const changed=[];
    // Complete duplicate archive entries once, only after every matching tab closes.
    const completedIds=new Set();
    for(const item of items) if(item.deletedAt===null && item.url===previous.url && ['unread','reviewing'].includes(item.status)) {item.status='done';item.updatedAt=now;item.lastViewedAt=now;item.completedAt=now;changed.push(item);completedIds.add(item.id);}
    if(changed.length) await this.db.commit({items:changed,workTabs:stateBefore.workTabs.filter(t=>t.closedAt)});
    const next=changed.length && this.workflowBusy ? await this.openNext(items,completedIds,previous.windowId) : {opened:null,nextFailed:false};
    return {changed:changed.length,...next};
  }
  // 작업 중 다음 항목 열기: 정렬 순서에서 방금 끝낸 항목 다음(없으면 앞쪽) 미완료. 보관함 작업은 건너뛴 항목 제외, 남은 게 없으면 작업 종료
  async openNext(items,doneIds,windowId) {
    let opened=null, nextFailed=false, finished=false;
    // 최신순(포스트 날짜순)이면 화면 아래쪽으로, 저장 순서면 저장 시각 순으로 진행한다.
    const ordered=[...items].sort(this.workOrder==='newest' ? newestCompare : (a,b)=>a.createdAt-b.createdAt || a.id.localeCompare(b.id));
    const positions=ordered.map((i,n)=>doneIds.has(i.id)?n:-1).filter(n=>n>=0);
    const firstIndex=Math.min(...positions), lastIndex=Math.max(...positions);
    const vault=this.workMode==='vault';
    const candidates=ordered.filter(i=>i.deletedAt===null && i.status!=='done' && !doneIds.has(i.id) && !restricted(i.url) && !(vault && (i.recordOnly || this.skipped.has(i.id))));
    let next=candidates.find(i=>ordered.indexOf(i)>lastIndex);
    if(!next) next=[...candidates].reverse().find(i=>ordered.indexOf(i)<firstIndex);
    if(next) { this.workflowBusy=false; try { await this.openOne({id:next.id,active:true,windowId,workflow:true}); opened=next.id; } catch { nextFailed=true; } finally { this.workflowBusy=this.syncEnabled; } }
    else if(vault) { await this.setAutoSync({enabled:false}); finished=true; }
    return {opened,nextFailed,finished};
  }
  // nyaa: 완료로 닫기(탭 닫기 단축키·다운로드 후). 보관함 작업 중일 때만 완료 표시, 아니면 그냥 닫기(지금 동작)
  async closeDone(tabId) {
    if(this.syncEnabled && this.workMode==='vault') this.doneRemovals.add(tabId);
    try { await this.api.tabs.remove(tabId); } catch(e) { this.doneRemovals.delete(tabId); throw e; }
  }
  // nyaa: 슬롯 단축키로 받은 탭의 다운로드가 걸림 → 보관함 작업이면 완료로 닫고 다음 항목, 아니면 아무것도 안 함
  async downloaded(tabId) {
    if(!(this.syncEnabled && this.workMode==='vault') || typeof tabId!=='number') return false;
    const tab=await this.api.tabs.get(tabId).catch(()=>null);
    if(!tab) return false;
    await this.closeDone(tabId);
    return true;
  }
  changed(id) { this.epochs.set(id, (this.epochs.get(id) || 0) + 1); }
  run(fn) { const p = this.tail.then(fn); this.tail = p.catch(() => {}); return p; }
  isOwn(url) { return typeof url === 'string' && url.startsWith(this.api.runtime.getURL('')); }
  async collect(scope, windowId) {
    check(scope === 'current' || scope === 'all', '저장 범위를 선택하세요.');
    const windows = await this.api.windows.getAll({ windowTypes: ['normal'] });
    const allowed = new Set(windows.filter(w => w.type === 'normal' && !w.incognito && (scope === 'all' || w.id === windowId)).map(w => w.id));
    check(scope !== 'current' || allowed.has(windowId), '일반 창에서 관리 화면을 여세요.');
    const tabs = await this.api.tabs.query({});
    // 일반 웹(http/https)만. about:·확장·file: 등 브라우저 내부 탭과 supjav 목록 페이지(수집 시작 화면)는 저장하지 않는다.
    const chosen = tabs.filter(t => allowed.has(t.windowId) && !t.incognito && !this.isOwn(t.url) && !restricted(t.url || '') && !SUPJAV_LIST.test(t.url || ''));
    const ready = chosen.filter(t => !t.pendingUrl && t.status !== 'loading');
    this.skippedLoading = chosen.length - ready.length; // 로딩 중인 탭은 빼고 진행
    return ready.map(t => ({ ...source(t), epoch: this.epochs.get(t.id) || 0 })).sort((a,b) => a.windowId - b.windowId || a.index - b.index);
  }
  // 열린 탭 보관: 로컬 저장 → 로컬 검증까지. 닫기는 closeJob(확인창 뒤)에서 한다.
  async capture({ scope, windowId, dedupe = true }) {
    const sources = await this.collect(scope, windowId);
    const loading = this.skippedLoading || 0;
    check(sources.length > 0, loading ? `저장 대상 탭이 없습니다(로딩 중 ${loading}개 제외).` : '저장 대상 탭이 없습니다.');
    const meta = await this.readPostMeta(sources);
    const saved = await this.saveSources(sources, scope, dedupe, meta.map);
    return { ...saved, created: saved.reused ? 0 : saved.created, loading, metaRead: meta.read, metaMissed: meta.missed, dateless: await this.dateless(saved.id) };
  }
  // 이번에 보관한 supjav 글 중 업로드 날짜가 없는 것 [{ id: 글 번호, code }]
  async dateless(jobId) {
    const state = await this.db.snapshot(), refs = new Set(state.jobs.find(j => j.id === jobId)?.refs.map(r => r.itemId));
    return state.items.filter(i => refs.has(i.id) && i.deletedAt === null && !i.supjav?.date).flatMap(i => { const id = i.supjav?.id || postId(i.url); return id ? [{ id: String(id), code: i.code || null }] : []; });
  }
  // 찾는 동안 날짜가 채워졌거나 지워진 글은 뺌(서버에서 다른 항목에 합쳐진 글은 주소 목록으로 찾음)
  async stillDateless(list) {
    const { items } = await this.db.snapshot();
    return list.filter(t => { const it = byPostId(items, t.id); return it && !it.supjav?.date; });
  }
  // 업로드 날짜 채우기: 빈 칸만. 순서 번호(seq)는 그 날짜 글을 모두 봤을 때 그날 글끼리 맞게 다시 매김
  async setPostDate({ id, post, day }) {
    const { items } = await this.db.snapshot(), changed = new Set();
    const it = byPostId(items, id);
    if (it && !it.supjav?.date && fillSupjav(it, post)) changed.add(it);
    for (const d of day || []) {
      const x = byPostId(items, d.id);
      if (x && String(x.supjav?.id) === d.id && x.supjav.date === post.date && x.supjav.seq !== d.seq) { x.supjav = { ...x.supjav, seq: d.seq }; changed.add(x); }
    }
    if (changed.size) await this.db.commit({ items: [...changed] });
    return { filled: !!it?.supjav?.date };
  }
  // supjav 글 탭만, 이미 뜬 페이지에서 썸네일·날짜를 읽는다(새로 받지 않음). 내용이 안 올라온 탭(discarded)은 건너뛴다.
  async readPostMeta(sources) {
    const map = new Map(); let read = 0, missed = 0;
    await Promise.all(sources.filter(s => postId(s.url)).map(async s => {
      let r = null;
      if (!s.discarded) {
        const timer = new Promise(resolve => setTimeout(() => resolve(null), 2000));
        r = await Promise.race([this.api.tabs.executeScript(s.tabId, { code: POST_META_SCRIPT }).then(([v]) => parsePostMeta(v), () => null), timer]);
      }
      if (r && (r.thumb || r.date)) { read++; map.set(s.url, r); } else missed++;
    }));
    return { map, read, missed };
  }
  async preview({ scope, windowId, dedupe }) {
    const sources = await this.collect(scope, windowId);
    const state = await this.db.snapshot();
    const active = state.items.filter(i => i.deletedAt === null);
    const seen = new Set(active.map(i => i.url));
    const unique = new Set(); let duplicate = 0;
    for (const s of sources) { if (seen.has(s.url) || unique.has(s.url)) duplicate++; unique.add(s.url); }
    const id = crypto.randomUUID();
    this.previews.clear();
    this.previews.set(id, { id, scope, windowId, dedupe: !!dedupe, sources, at: Date.now() });
    return { id, count: sources.length, duplicate, unique: unique.size, restricted: sources.filter(s => restricted(s.url)).length, dedupe: !!dedupe };
  }
  async save({ previewId }) {
    const p = this.previews.get(previewId);
    check(p && Date.now() - p.at < 15*60*1000, '미리보기가 만료되었습니다. 다시 확인하세요.');
    const fresh = await this.collect(p.scope, p.windowId);
    check(JSON.stringify(fresh) === JSON.stringify(p.sources), '미리보기 이후 탭이 변경되었습니다. 다시 미리보기 하세요.');
    check(fresh.length > 0, '저장 대상 탭이 없습니다.');
    return this.saveSources(fresh, p.scope, p.dedupe);
  }
  async saveSources(fresh, scope, dedupeOption, meta = new Map()) {
    const p = { scope, dedupe: !!dedupeOption };
    const state = await this.db.snapshot();
    const fingerprint = await digest({ session: this.session, dedupe: p.dedupe, sources: fresh });
    const existingJob = state.jobs.find(j => j.fingerprint === fingerprint);
    if (existingJob) { await this.verify(existingJob); return this.summary(existingJob, true); }
    const byId = new Map(state.items.map(i => [i.id,i]));
    const byUrl = new Map(state.items.filter(i => i.deletedAt === null).map(i => [i.url,i]));
    const checkpoints = new Map(state.checkpoints.map(c => [c.id,c]));
    const changed = new Map(); const cps = []; const refs = []; const now = Date.now();
    let created = 0;
    for (const s of fresh) {
      const key = sourceKey(this.session, s);
      const cp = checkpoints.get(key);
      let item = cp && byId.get(cp.itemId);
      if (item?.deletedAt !== null) item = null;
      if (!item && p.dedupe) item = byUrl.get(s.url);
      if (!item) { item = newItem(s, now + created / 10000); created++; byId.set(item.id,item); byUrl.set(s.url,item); }
      else if (!item.sources.some(old => JSON.stringify(old) === JSON.stringify(s))) item.sources.push(s);
      if (postId(s.url)) fillSupjav(item, meta.get(s.url) || {});
      changed.set(item.id,item);
      cps.push({ id: key, itemId: item.id }); refs.push({ itemId: item.id, source: s });
    }
    const job = { id: crypto.randomUUID(), fingerprint, session: this.session, createdAt: now, scope: p.scope, dedupe: p.dedupe, captured: fresh.length, created, refs };
    await this.db.commit({ items: [...changed.values()], jobs: [job], checkpoints: cps });
    await this.verify(job);
    return this.summary(job, false);
  }
  summary(job, reused) { return { id: job.id, captured: job.captured, created: job.created, represented: new Set(job.refs.map(r => r.itemId)).size, restricted: job.refs.filter(r => restricted(r.source.url)).length, reused, verified: true }; }
  async verify(job) {
    const state = await this.db.snapshot();
    const stored = state.jobs.find(j => j.id === job.id);
    check(stored && JSON.stringify(stored) === JSON.stringify(job) && stored.refs.length === stored.captured, '저장 작업 검증에 실패했습니다. 탭 닫기가 차단되었습니다.');
    const items = new Map(state.items.map(i => [i.id,i]));
    check(new Set(stored.refs.map(r => r.source.tabId)).size === stored.captured, '수집 탭 개수가 일치하지 않습니다.');
    for (const r of stored.refs) {
      const item = items.get(r.itemId);
      check(item && item.deletedAt === null && item.url === r.source.url && item.sources.some(s => JSON.stringify(s) === JSON.stringify(r.source)), '일부 저장 항목이 없거나 휴지통에 있습니다. 탭 닫기가 차단되었습니다.');
    }
    return stored;
  }
  async exportJSON() {
    const state = await this.db.snapshot();
    const data = { format: 'local-tab-vault', version: 3, exportedAt: Date.now(), ...state, settings: state.settings.filter(s => s.id !== 'server-sync') };
    return data;
  }
  async openManager({ windowId, active = true }) {
    const windows = await this.api.windows.getAll({ windowTypes: ['normal'] });
    check(windows.some(w => w.id === windowId && w.type === 'normal' && !w.incognito), '일반 창에서 열어주세요.');
    const url = this.api.runtime.getURL('ui/manager.html');
    const own = (await this.api.tabs.query({})).find(t => t.windowId === windowId && !t.incognito && t.url === url);
    if (own) { if (active) await this.api.tabs.update(own.id, { active: true }); }
    else await this.api.tabs.create({ url, windowId, active });
    return { opened: true };
  }
  // 검증된 저장 작업의 탭을 닫는다. 저장 뒤 바뀐 탭은 열어 두고, 창의 탭이 모두 닫히게 되면 빈 새 탭을 먼저 연다.
  async closeJob({ jobId }) {
    const { jobs } = await this.db.snapshot();
    const job = jobs.find(j => j.id === jobId);
    check(job && job.session === this.session, '이 실행에서 저장한 작업만 닫을 수 있습니다.');
    await this.verify(job);
    const r = await this.closeSources(job.refs.map(r => r.source));
    return { closed: r.closed, kept: job.captured - r.closed };
  }
  // 정리: 열린 탭 중 주소가 이미 보관함(미완료·완료, 휴지통 제외)에 있는 탭만 고른다. 새로 저장하지 않는다.
  async tidyPrepare({ scope, windowId }) {
    const sources = await this.collect(scope, windowId);
    const live = new Set((await this.db.snapshot()).items.filter(i => i.deletedAt === null).map(i => i.url));
    const matched = sources.filter(s => live.has(s.url));
    const id = crypto.randomUUID();
    this.tidyPlans.clear(); this.tidyPlans.set(id, { sources: matched, at: Date.now() });
    return { id, count: matched.length, loading: this.skippedLoading || 0 };
  }
  async tidyClose({ id }) {
    const plan = this.tidyPlans.get(id); this.tidyPlans.delete(id);
    check(plan && Date.now() - plan.at < 10 * 60 * 1000, '정리 계획이 만료되었습니다. 다시 누르세요.');
    // 로컬 검증: DB를 다시 읽어 주소가 아직 살아 있는 항목만 닫는다.
    const live = new Set((await this.db.snapshot()).items.filter(i => i.deletedAt === null).map(i => i.url));
    const verified = plan.sources.filter(s => live.has(s.url));
    const r = await this.closeSources(verified);
    return { closed: r.closed, kept: plan.sources.length - r.closed };
  }
  // 저장 때와 같은 탭만 닫는다. 창의 탭이 모두 닫히게 되면 빈 새 탭을 먼저 열고, 작업 시작 반응은 막는다.
  async closeSources(sources) {
    const tabs = await this.api.tabs.query({});
    const windows = await this.api.windows.getAll({ windowTypes: ['normal'] });
    const normal = new Set(windows.filter(w => w.type === 'normal' && !w.incognito).map(w => w.id));
    const byId = new Map(tabs.map(t => [t.id, t]));
    const targets = sources.filter(s => !restricted(s.url) && normal.has(s.windowId) && !this.isOwn(s.url)
      && sameTab(s, byId.get(s.tabId)) && s.epoch === (this.epochs.get(s.tabId) || 0));
    const closing = new Set(targets.map(s => s.tabId));
    for (const w of new Set(targets.map(s => s.windowId))) {
      if (!tabs.some(t => t.windowId === w && !closing.has(t.id))) await this.api.tabs.create({ windowId: w, active: true });
    }
    let closed = 0;
    for (const s of targets) {
      try {
        const t = await this.api.tabs.get(s.tabId);
        if (!sameTab(s, t) || s.epoch !== (this.epochs.get(s.tabId) || 0)) continue;
        this.suppressedRemovals.add(s.tabId);
        try { await this.api.tabs.remove(s.tabId); closed++; } catch { this.suppressedRemovals.delete(s.tabId); }
      } catch { /* 이미 닫힌 탭 */ }
    }
    return { closed };
  }
  async normalTabs() {
    const windows=await this.api.windows.getAll({windowTypes:['normal']});
    const allowed=new Set(windows.filter(w=>w.type==='normal' && !w.incognito).map(w=>w.id));
    return (await this.api.tabs.query({})).filter(t=>allowed.has(t.windowId) && !t.incognito && !this.isOwn(t.url));
  }
  async list(options) {
    const urls=new Set((await this.normalTabs()).map(t=>t.url));
    const {items}=await this.db.snapshot();
    return queryItems(items.map(i=>i.deletedAt===null && i.status!=='done'
      ? {...i,status:urls.has(i.url)?'reviewing':'unread'} : i),options);
  }
  async setWorkOrder({ order }) {
    check(order === 'oldest' || order === 'newest', '작업 순서가 올바르지 않습니다.');
    this.workOrder = order;
    return { order };
  }
  // supjav 수집 글을 보관함 항목으로 넣는다. 같은 URL이 이미 있으면(완료·휴지통 포함) 건너뛴다.
  // 게시 날짜가 오래된 글부터 저장해 저장 순서가 시간순을 유지하게 한다.
  // WEBUI 명령 supjav 수집: 그 품번 항목에 supjav 글을 빈 칸만 채워 붙임(없으면 새 항목)
  async fillSupjavCode({ code, post, manual = false }) {
    check(post && /^https:\/\/supjav\.com\//.test(post.url || '') && typeof post.title === 'string', '수집 결과가 올바르지 않습니다.');
    const { items } = await this.db.snapshot();
    const it = items.find(i => i.deletedAt === null && i.codeKey === code);
    if (!it) { const r = await this.addCollected({ posts: [post] }); return { added: r.added || 0, filled: 0 }; }
    const before = JSON.stringify(it);
    if (it.recordOnly) { it.recordOnly = false; it.url = post.url; }
    if (it.url !== post.url) it.urls = [...new Set([...(it.urls || []), post.url])];
    if (!it.urlTitles?.[post.url]) it.urlTitles = { ...(it.urlTitles || {}), [post.url]: post.title.slice(0, 1000) };
    fillSupjav(it, post);
    // 직접 받은 것: 그 큰 썸네일로 바꾸고 서버 대표 썸네일도 그것으로(thumbPrefer)
    if (manual && post.thumb) { it.supjav = { ...(it.supjav || {}), thumb: post.thumb }; it.thumbPrefer = post.thumb; }
    const changed = JSON.stringify(it) !== before;
    if (changed) { it.updatedAt = Date.now(); await this.db.commit({ items: [it] }); }
    return { added: 0, filled: changed ? 1 : 0 };
  }
  async addCollected({ posts, onlyRecords = false }) {
    check(Array.isArray(posts) && posts.length <= 10000, '수집 결과가 올바르지 않습니다.');
    const { items } = await this.db.snapshot();
    const urls = new Set(items.map(i => i.url));
    const byPost = new Map(items.flatMap(i => { const id = i.supjav?.id || postId(i.url); return id ? [[String(id), i]] : []; }));
    const ordered = posts.filter(p => p && typeof p.url === 'string' && /^https:\/\/supjav\.com\//.test(p.url) && typeof p.title === 'string')
      .reverse(); // 화면 읽은 순서(좌상단→우하단→다음 쪽)를 거꾸로 넣어 최신순 = supjav 화면 순서
    const base = Math.max(Date.now(), ...items.map(i => i.createdAt + 1)), created = [];
    // 날짜별 번호(seq): 그날 먼저 올라온 글(화면에서 그 날짜 맨 아래)이 1. 경계를 다 본 날짜만 새로 매김.
    const blocks = new Map();
    for (const p of ordered) if (p.day && p.date) { if (!blocks.has(p.day.block)) blocks.set(p.day.block, []); blocks.get(p.day.block).push(p); }
    const cur = p => byPost.get(String(p.id))?.supjav?.seq;
    for (const ps of blocks.values()) {
      const { top, bottom } = ps[0].day;
      if (top && bottom) { for (const p of ps) p.seq = p.day.pos + 1; continue; }
      if (top) { // 아래가 잘림: 번호 있는 글보다 위의 글만 이어서
        const known = ps.filter(p => cur(p) != null);
        if (!known.length) continue;
        const topPos = Math.max(...known.map(p => p.day.pos)), max = Math.max(...known.map(cur));
        for (const p of ps) if (p.day.pos > topPos) p.seq = max + p.day.pos - topPos;
      } else if (bottom && !items.some(i => i.supjav?.date === ps[0].date && i.supjav?.seq != null)) for (const p of ps) p.seq = p.day.pos + 1; // 위가 잘림: 그 날짜에 번호가 하나도 없을 때만
    }
    // nyaa 기록 처리: 새 글은 넣지 않고, 제목 품번이 같은 기록 전용 항목에 supjav 주소·제목·썸네일·날짜를 붙여 보통 항목으로(상태 유지)
    if (onlyRecords) {
      const recs = new Map(items.filter(i => i.recordOnly && i.deletedAt === null && i.codeKey).map(i => [i.codeKey, i]));
      const done = new Map();
      for (const p of ordered) {
        const it = recs.get(codeKey(extractCode(p.title)));
        if (!it || done.has(it.id)) continue;
        it.recordOnly = false; it.url = p.url; it.urls = [...new Set([p.url, ...(it.urls || [])])];
        applyListPost(it, p); done.set(it.id, it);
      }
      if (done.size) await this.db.commit({ items: [...done.values()] });
      const recordsLeft = (await this.db.snapshot()).items.filter(i => i.recordOnly && i.deletedAt === null).length;
      return { added: 0, skipped: 0, records: done.size, recordsLeft, verified: 0 };
    }
    const filled = new Map();
    for (const p of ordered) {
      const have = byPost.get(String(p.id)) || (urls.has(p.url) && items.find(i => i.url === p.url));
      if (have) { if (!filled.has(have.id) && applyListPost(have, p)) filled.set(have.id, have); continue; }
      if (urls.has(p.url)) continue;
      urls.add(p.url);
      const at = base + created.length;
      created.push({ id: crypto.randomUUID(), url: p.url, title: '', urlTitles: { [p.url]: p.title.slice(0, 1000) }, status: 'unread', note: '', tags: [], createdAt: at, updatedAt: at, lastViewedAt: null, completedAt: null, deletedAt: null, warning: false, sources: [], supjav: { id: p.id, thumb: p.thumb || null, date: p.date || null, ...(p.seq != null ? { seq: p.seq } : {}) } });
    }
    if (created.length) await this.db.commit({ items: created }, {}, { op: 'merge' });
    if (filled.size) await this.db.commit({ items: [...filled.values()] });
    // 로컬 검증: 다시 읽어서 이번 수집 주소마다 항목이 있는지 대조(휴지통 항목도 있음으로 침)
    const after = (await this.db.snapshot()).items;
    const stored = new Set([...after.map(i => i.url), ...after.flatMap(i => { const id = i.supjav?.id || postId(i.url); return id ? ['#' + id] : []; })]);
    const missing = ordered.filter(p => !stored.has(p.url) && !stored.has('#' + p.id)).length;
    check(!missing, `로컬 저장 검증 실패: ${missing}개가 보관함에 없습니다.`);
    const empty = (await this.db.snapshot()).items.filter(i => i.deletedAt === null && (i.supjav?.id || postId(i.url)) && (!i.supjav?.thumb || !i.supjav?.date)).length;
    return { added: created.length, skipped: ordered.length - created.length, updated: filled.size, empty, verified: ordered.length };
  }
  async prepareEmptyTrash() {
    const {items}=await this.db.snapshot();
    return {ids:items.filter(i=>i.deletedAt!==null).map(i=>i.id)};
  }
  async emptyTrash({ids,confirmed}) {
    check(Array.isArray(ids) && ids.length>0 && new Set(ids).size===ids.length,'휴지통이 비어 있거나 요청이 올바르지 않습니다.');
    check(confirmed===true,'영구 삭제 확인이 필요합니다.');
    const state=await this.db.snapshot();
    const targets=new Set(ids), trash=state.items.filter(i=>i.deletedAt!==null);
    check(trash.length===ids.length && trash.every(i=>targets.has(i.id)),'휴지통 내용이 변경되었습니다. 다시 확인하세요.');
    this.previews.clear();
    await this.db.commit({},{
      items:ids,
      jobs:state.jobs.filter(j=>j.refs.some(r=>targets.has(r.itemId))).map(j=>j.id),
      checkpoints:state.checkpoints.filter(c=>targets.has(c.itemId)).map(c=>c.id),
      workTabs:state.workTabs.filter(t=>targets.has(t.itemId)).map(t=>t.id)
    });
    return {removed:ids.length};
  }
  // FC2DB 정보 저장(fc2db.js). 항목이 없거나 휴지통이면 건너뜀
  async setFc2({ id, fc2 }) {
    const { items } = await this.db.snapshot();
    const item = items.find(i => i.id === id);
    if (!item || item.deletedAt !== null) return { saved: false };
    // 편집으로 직접 고친 칸(fc2.edited)은 재수집해도 그대로
    // 못 찾았는데(보류) 직접 넣은 칸이 있으면 기존 그대로(다시 시도 시각만)
    if (fc2.hold && item.fc2?.edited?.length) { item.fc2 = { ...item.fc2, checkedAt: fc2.checkedAt || Date.now() }; await this.db.commit({ items: [item] }); return { saved: true }; }
    // 보류가 아니면 기존 정보와 출처별로 합침(출연자·태그·판매자 이름은 모두 남김)
    if (fc2.hold) item.fc2 = fc2;
    else { const { filledFrom, source, ...data } = fc2; item.fc2 = { ...mergeFc2(item.fc2, [[source || 'fc2db', data]]), checkedAt: fc2.checkedAt || Date.now() }; intoItem(item, [[source || 'fc2db', data]]); }
    item.updatedAt = Date.now();
    await this.db.commit({ items: [item] });
    return { saved: true };
  }
  // 다른 사이트(javten) FC2 정보로 그 품번 항목의 빈 칸만 채움. 직접 고친 칸·있는 값은 그대로
  async fillFc2Code({ code, data, source, url }) {
    const { items } = await this.db.snapshot();
    const item = items.find(i => i.deletedAt === null && i.codeKey === code) || items.find(i => i.deletedAt === null && String(i.codeKey || '').replace(/^FC2(PPV)?/i, '') === code);
    if (!item) return { found: false, filled: 0 };
    const old = item.fc2 && !item.fc2.hold && !item.fc2.missing ? item.fc2 : null;
    const empty = v => Array.isArray(v) ? !v.length : v === null || v === undefined || v === '';
    const base = old ? { ...old } : { ...(item.fc2?.edited?.length ? Object.fromEntries(item.fc2.edited.map(k => [k, item.fc2[k]])) : {}), source, v: 2, ...(item.fc2?.edited ? { edited: item.fc2.edited } : {}), ...(typeof item.fc2?.filled === 'boolean' ? { filled: item.fc2.filled } : {}) };
    let filled = 0;
    for (const [k, v] of Object.entries(data)) if (k !== 'title' && k !== 'tags' && !empty(v) && empty(base[k]) && !(base.edited || []).includes(k)) filled++;
    const merged = mergeFc2(base, [[source, data]], { fill: !!old });
    const tb = JSON.stringify([item.title, item.tags]); intoItem(item, [[source, data]], { fill: true }); const tc = JSON.stringify([item.title, item.tags]) !== tb; if (tc) filled++;
    const changed = tc || JSON.stringify(merged) !== JSON.stringify(base);
    const urlNew = !!url && merged.javtenUrl !== url; if (url) merged.javtenUrl = url;
    // 직접 받은 FC2HUB 썸네일로 서버 대표 썸네일을 바꿈
    const pref = typeof data.thumb === 'string' && /^https?:\/\//.test(data.thumb) && item.thumbPrefer !== data.thumb;
    if (pref) item.thumbPrefer = data.thumb;
    if (!changed && !urlNew && !pref) return { found: true, filled: 0 };
    merged.checkedAt = Date.now(); item.fc2 = merged; item.updatedAt = Date.now();
    await this.db.commit({ items: [item] });
    return { found: true, filled };
  }
  async mutate({ ids, action, note, tags, status, fields, rating }) {
    check(Array.isArray(ids) && ids.length > 0 && ids.length <= 100000, '항목을 선택하세요.');
    const { items } = await this.db.snapshot(); const byId = new Map(items.map(i => [i.id,i]));
    const selected = [...new Set(ids)].map(id => byId.get(id)); check(selected.every(Boolean), '항목을 찾을 수 없습니다.');
    const now = Date.now();
    for (const i of selected) {
      if (action === 'delete') i.deletedAt = now;
      else if (action === 'restore') i.deletedAt = null;
      else if (action === 'status') { check(['unread','reviewing','done'].includes(status) && i.deletedAt === null, '상태를 변경할 수 없습니다.'); i.status = status; i.completedAt=status==='done'?(i.completedAt||now):null; }
      else if (action === 'code') { check(ids.length === 1 && typeof note === 'string' && note.length <= 100, '품번을 확인하세요.'); i.codeManual = note.trim() || null; }
      else if (action === 'rating') { check(ids.length === 1 && (rating === null || (typeof rating === 'number' && rating >= 0.5 && rating <= 5 && Number.isInteger(rating * 2))), '별점을 확인하세요.'); i.rating = rating; }
      else if (action === 'item') { check(ids.length === 1 && fields && typeof fields === 'object', '편집 내용을 확인하세요.'); applyEdit(i, fields, now); }
      else if (action === 'edit') { check(ids.length === 1 && typeof note === 'string' && note.length <= 100000 && Array.isArray(tags) && tags.length <= 100 && tags.every(t => typeof t === 'string' && t.length <= 200), '메모·태그 길이를 확인하세요.'); i.note = note; i.tags = [...new Set(tags)]; }
      else throw new Error('지원하지 않는 작업입니다.');
      i.updatedAt = now;
    }
    await this.db.commit({ items: selected }); return { changed: selected.length };
  }
  async openOne({ id, active, windowId, workflow=false }) {
    const { items } = await this.db.snapshot(); const i = items.find(i => i.id === id && i.deletedAt === null);
    check(i && !restricted(i.url), '복원이 제한되는 URL입니다. 주소를 복사해 직접 확인하세요.');
    const s = i.sources[0];
    const props = { url: 'about:blank', active: false, windowId, pinned: !!s?.pinned };
    if (s?.cookieStoreId && s.cookieStoreId !== 'firefox-default') {
      check(await this.api.permissions.contains({ permissions: ['cookies'] }), '원래 컨테이너로 열려면 컨테이너 권한을 허용하세요.');
      props.cookieStoreId = s.cookieStoreId;
    }
    let tab;
    try { tab = await this.api.tabs.create(props); await this.api.tabs.update(tab.id, { muted: !!s?.muted, url: i.url, active: !!active }); }
    catch { if(tab?.id!==undefined)try{await this.api.tabs.remove(tab.id);}catch{} throw new Error('탭을 열지 못했습니다. 컨테이너 존재 여부를 확인하세요.'); }
    i.lastViewedAt = Date.now(); i.updatedAt = i.lastViewedAt;
    if (i.status === 'unread') i.status = 'reviewing';
    if(workflow) { const {workTabs}=await this.db.snapshot(); await this.db.commit({items:[i],workTabs:[...workTabs.filter(t=>!t.closedAt),{id:tab.id,itemId:i.id,url:i.url,windowId,openedAt:Date.now(),stale:false}]}); if(this.syncEnabled)this.watchedTabs.set(tab.id,{url:i.url,windowId,incognito:false}); return {opened:1}; }
    await this.db.commit({ items: [i] }); return { opened: 1 };
  }
  async importJSON({ data }) {
    validateBackup(data);
    const state = await this.db.snapshot(); const existing = new Map(state.items.map(i => [i.id,i]));
    const added = []; let skipped = 0;
    for (const raw of data.items) {
      if (existing.has(raw.id)) { skipped++; continue; }
      // Explicit field allowlist. Imported jobs can never authorize closing live tabs.
      const { id,url,title,status,note,tags,createdAt,updatedAt,lastViewedAt,completedAt,deletedAt,sources } = raw;
      added.push({ id,url,title,status,note,tags,createdAt,updatedAt,lastViewedAt,completedAt:completedAt ?? null,deletedAt,sources,warning: restricted(url) });
    }
    await this.db.commit({ items: added });
    const after = await this.db.snapshot(); const byId = new Map(after.items.map(i => [i.id,i]));
    check(added.every(i => JSON.stringify(byId.get(i.id)) === JSON.stringify(i)), '가져오기 검증에 실패했습니다. 원본 JSON 파일을 보관하세요.');
    return { added: added.length, skipped };
  }
}
