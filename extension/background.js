import { VaultDB } from './db.js';
import { VaultService } from './service.js';
import { Collector, CollectorDB, currentTabLoader, listPage, postId, POST_META_SCRIPT, parsePostMeta, parseList, pickFc2Post, CHALLENGE_TITLE } from './collector.js';
import { ServerSync } from './sync.js';
import { FcNyaa } from './fcnyaa.js';
import { overlayApi } from './overlay-api.js';
import { Fc2Runner, FC2_KEY, javtenSearchUrl, parseJavten } from './fc2db.js';
import { runFull, runPreview } from './preview.js';
import { findDates } from './dates.js';
const collector = new Collector(new CollectorDB());
const fc2 = new Fc2Runner(browser);
const pages = ['ui/sidebar.html', 'ui/manager.html'].map(p => browser.runtime.getURL(p));
const notify = message => void browser.runtime.sendMessage(message).catch(() => {});
// 수집과 열린 탭 보관은 동시에 돌지 않는다. busy: null | 'collect' | 'capture'
let busy = null, busyTimer = null;
function lock(kind) {
  if (busy === 'collect') throw new Error('수집 중입니다(supjav 또는 FC2 정보). 끝난 뒤 다시 시도하세요.');
  if (busy === 'capture') throw new Error('탭 정리 중입니다. 끝난 뒤 다시 시도하세요.');
  busy = kind; notify({ type: 'vault-busy', busy });
  clearTimeout(busyTimer); if (kind === 'capture') busyTimer = setTimeout(() => unlock('capture'), 120000); // 확인창을 닫지 않고 둔 경우 대비
}
function unlock(kind) { if (busy !== kind) return; busy = null; clearTimeout(busyTimer); notify({ type: 'vault-busy', busy }); setTimeout(() => void fillDates(), 500); }
// 서버 반영 기록(알림 없이 기록만): 확장 저장소에 최근 300개
const LOG_KEY = 'sync-log';
function syncLog(entry) {
  const line = { at: Date.now(), ...entry };
  console.info('[보관함 동기화]', line);
  try { const all = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); all.push(line); localStorage.setItem(LOG_KEY, JSON.stringify(all.slice(-300))); } catch { /* 기록 실패는 무시 */ }
}
// 열린 탭 보관 뒤 업로드 날짜 채우기(dates.js). 남은 글은 확장 저장소에 두어 브라우저를 다시 켜면 이어서 하고, 다른 수집·보관을 시작하면 자리를 비켰다가 끝난 뒤 이어서 한다.
const DATES_KEY = 'supjav-dates';
let dates = null, datesHold = false, datesText = '';
const pendingDates = () => { try { return JSON.parse(localStorage.getItem(DATES_KEY) || '[]'); } catch { return []; } };
const savePending = list => localStorage.setItem(DATES_KEY, JSON.stringify(list));
const datesState = () => ({ running: !!dates, text: datesText, left: pendingDates().length });
const sayDates = text => { datesText = text; notify({ type: 'supjav-dates', ...datesState() }); };
function addDates(list) {
  if (!list?.length) return;
  datesHold = false;
  savePending([...new Map([...pendingDates(), ...list].map(t => [t.id, t])).values()]);
}
// 다른 작업이 시작되면 탭을 닫고 멈춘다(남은 글은 그대로)
async function yieldDates() { if (!dates) return; dates.stop = true; if (dates.tabId != null) await browser.tabs.remove(dates.tabId).catch(() => {}); await dates.done; }
async function stopDates() { savePending([]); await yieldDates(); sayDates('업로드 날짜 찾기를 중지했습니다. 남은 글은 supjav 빈 칸 채우기로 채울 수 있습니다.'); return datesState(); }
async function fillDates() {
  if (dates || busy || datesHold || !pendingDates().length) return;
  const run = dates = { stop: false, tabId: null, done: null };
  run.done = (async () => {
    let keep = false, found = 0, missing = 0;
    try {
      const targets = await service.ready.then(() => service.run(() => service.stillDateless(pendingDates())));
      savePending(targets);
      if (!targets.length || run.stop) return;
      const total = targets.length;
      const step = () => sayDates(`업로드 날짜 찾는 중 ${found + missing}/${total} · 채움 ${found} · 못 찾음 ${missing}`);
      const drop = id => { savePending(pendingDates().filter(t => t.id !== id)); step(); };
      const tab = await browser.tabs.create({ url: 'about:blank', active: false });
      run.tabId = tab.id;
      if (run.stop) return;
      const loader = currentTabLoader(browser, tab.id, { onChallenge: () => { void browser.tabs.update(tab.id, { active: true }).catch(() => {}); void browser.windows.update(tab.windowId, { focused: true }).catch(() => {}); sayDates('업로드 날짜를 찾는 탭에 사람 확인 화면이 떴습니다. 그 탭에서 직접 통과해 주세요(최대 3분).'); } });
      step();
      await findDates({ loader, targets, parse: html => new DOMParser().parseFromString(html, 'text/html'), delay: () => new Promise(r => setTimeout(r, 1000 + Math.random() * 500)), onStep: step,
        onFound: async hit => { const r = await service.run(() => service.setPostDate(hit)); r.filled ? found++ : missing++; drop(hit.id); refreshViews(); },
        onMissing: async id => { missing++; drop(id); } });
      sayDates(`업로드 날짜 채움 ${found} · 못 찾음 ${missing}`);
    } catch (e) {
      if (run.stop) return;
      datesHold = true; // 다음 탭 보관이나 브라우저를 다시 켤 때 이어서
      keep = e?.reason === 'challenge';
      const why = { challenge: '사람 확인 화면을 3분 안에 통과하지 못했습니다', structure: '목록을 읽지 못했습니다' }[e?.reason] || (e instanceof Error ? e.message : String(e));
      sayDates(`업로드 날짜 찾기 멈춤: ${why} · 채움 ${found} · 남음 ${pendingDates().length}(다음 탭 보관 때 이어서 찾음)`);
    } finally {
      if (run.tabId != null && !keep) await browser.tabs.remove(run.tabId).catch(() => {});
      dates = null; sync.flush();
      notify({ type: 'supjav-dates', ...datesState() });
      if (!datesHold && !run.stop) setTimeout(() => void fillDates(), 500); // 찾는 동안 더해진 글
    }
  })();
  await run.done;
}
// supjav 수집: 지금 탭이 글 페이지면 그 글 하나만, 아니면 새 탭에서 목록 수집. 결과는 진행/완료 알림으로 보낸다.
async function startHere({ windowId, mode, untilDate, maxPages }) {
  if (collector.running) throw new Error('이미 수집 중입니다.');
  await yieldDates();
  lock('collect');
  try {
  const [tab] = await browser.tabs.query(Number.isInteger(windowId) ? { active: true, windowId } : { active: true, lastFocusedWindow: true });
  const startPage = (tab && !tab.incognito ? listPage(tab.url) : null) || 1;
  // 글 페이지에서 누르면 그 글 하나만(이미 뜬 페이지에서 읽음, 추가 요청 없음). 날짜별 번호는 목록 수집 때.
  if (tab && !tab.incognito && !listPage(tab.url) && postId(tab.url)) {
    const [raw] = await browser.tabs.executeScript(tab.id, { code: POST_META_SCRIPT });
    const meta = parsePostMeta(raw);
    const title = String(raw?.title || tab.title || '').replace(/\s*[-|]\s*Supjav.*$/i, '').trim();
    if (!title) throw new Error('글 제목을 읽지 못했습니다.');
    const post = { id: postId(tab.url), url: tab.url.split(/[?#]/)[0], title, thumb: meta.thumb, date: meta.date };
    const vault = await service.ready.then(() => service.run(() => service.addCollected({ posts: [post], onlyRecords: mode === 'nyaa' })));
    sync.flush(); unlock('collect');
    const result = { single: true, mode, pages: 1, lastPage: null, added: vault.added || 0, updated: vault.updated || 0, reason: 'single', vault, at: Date.now() };
    notify({ type: 'supjav-done', result }); notify({ type: 'local-tab-vault-live' });
    return { started: true, single: true, mode };
  }
  const { finished } = await collectList({ windowId, startPage, mode, untilDate, maxPages });
  void finished.catch(() => {}).finally(() => unlock('collect'));
  return { started: true, startPage, mode };
  } catch (error) { unlock('collect'); throw error; }
}
// 새 탭에서 목록 수집(잠금은 부른 쪽이). finished = 결과(result.vault·vaultError 포함), 실패면 reject
async function collectList({ windowId, startPage = 1, mode, untilDate, maxPages, onProgress = () => {}, onChallenge = () => {} }) {
  const { items } = await service.db.snapshot();
  const known = new Set(items.flatMap(i => { const id = i.supjav?.id || postId(i.url); return id ? [String(id)] : []; }));
  const missing = new Set(items.filter(i => i.deletedAt === null && (!i.supjav?.thumb || !i.supjav?.date)).flatMap(i => { const id = i.supjav?.id || postId(i.url); return id ? [String(id)] : []; }));
  if (mode === 'fill' && !missing.size) throw new Error('썸네일·날짜가 빈 supjav 항목이 없습니다.');
  const recordKeys = new Set(items.filter(i => i.recordOnly && i.deletedAt === null && i.codeKey).map(i => i.codeKey));
  if (mode === 'nyaa' && !recordKeys.size) throw new Error('처리할 nyaa 기록 전용 항목이 없습니다.');
  // 목록 수집은 뒤에 새 탭(같은 창)을 열어 진행, 끝나거나 중지하면 닫음(Cloudflare 확인 시간 초과면 열어 둠). 지금 탭이 목록이면 그 쪽부터, 아니면 1쪽부터
  const work = await browser.tabs.create({ url: 'about:blank', active: false, ...(Number.isInteger(windowId) ? { windowId } : {}) });
  const closeWork = () => void browser.tabs.remove(work.id).catch(() => {});
  const loader = currentTabLoader(browser, work.id, { onChallenge: () => { void browser.tabs.update(work.id, { active: true }).catch(() => {}); void browser.windows.update(work.windowId, { focused: true }).catch(() => {}); notify({ type: 'supjav-challenge' }); onChallenge(); } });
  const finished = collector.collect({ loader, startPage, mode, untilDate, maxPages, known, missing: mode === 'fill' ? missing : null, recordKeys: mode === 'nyaa' ? recordKeys : null, onProgress: p => { notify({ type: 'supjav-progress', ...p }); onProgress(p); } })
    .then(async ({ posts, ...result }) => {
      try { result.vault = await service.ready.then(() => service.run(() => service.addCollected({ posts, onlyRecords: mode === 'nyaa' }))); }
      catch (error) { result.vaultError = error instanceof Error ? error.message : String(error); }
      await collector.db.put([], { id: 'last-run', ...result }).catch(() => {});
      sync.flush();
      if (result.reason !== 'challenge') closeWork();
      notify({ type: 'supjav-done', result }); notify({ type: 'local-tab-vault-live' });
      return result;
    }, error => { closeWork(); notify({ type: 'supjav-done', error: error instanceof Error ? error.message : String(error) }); throw error; });
  return { finished };
}
// 서버(WEBUI·자동 예약) 명령: 목록 수집. 3초마다 진행을 알리고, 그 응답의 stop을 보고 멈춤
const OK_REASONS = ['caught-up', 'date-reached', 'limit', 'stopped', 'end', 'filled', 'records-done'];
const REASON_TEXT = { challenge: 'Cloudflare 확인 화면을 3분 안에 통과하지 못했습니다.', 'tab-closed': '수집하던 탭이 닫혔습니다.', 'tab-moved': '수집하던 탭이 다른 페이지로 이동했습니다.', timeout: '페이지가 열리지 않습니다.', structure: '목록을 읽지 못했습니다.' };
async function onListCommand(cmd) {
  if (!/^[0-9a-f]{16}$/.test(cmd.id || '') || !['new', 'date', 'fill', 'nyaa'].includes(cmd.mode)) return;
  if (cmd.target && cmd.target !== sync.state?.clientId) return;
  const send = body => sync.request('POST', `/command/${cmd.id}`, body);
  try { await send({ status: 'running' }); } catch { return; } // 다른 확장이 맡음
  const finish = async body => { for (let i = 0; i < 3; i++) { try { await send(body); return; } catch (e) { if (e.status) return; await new Promise(r => setTimeout(r, 2000)); } } };
  await yieldDates();
  try { lock('collect'); } catch (e) { void finish({ status: 'error', message: e.message }); return; }
  let progress = {}, challenge = false;
  const beat = setInterval(() => {
    send(challenge ? { status: 'challenge', message: 'PC 브라우저에서 Cloudflare 확인 화면을 통과해 주세요.', progress } : { status: 'progress', message: '', progress })
      .then(job => { if (job.stop) collector.stop(); }, () => {});
  }, 3000);
  try {
    const { finished } = await collectList({ mode: cmd.mode, untilDate: cmd.untilDate, maxPages: cmd.maxPages,
      onProgress: p => { challenge = false; progress = { page: p.page, step: p.step, limit: p.limit, added: p.added }; }, onChallenge: () => { challenge = true; } });
    const r = await finished;
    clearInterval(beat);
    const v = r.vault || {};
    const result = { reason: r.reason, pages: r.pages, added: v.added || 0, updated: v.updated || 0, filled: v.filled || 0, records: v.records || 0 };
    const ok = OK_REASONS.includes(r.reason) && !r.vaultError;
    await finish({ status: ok ? 'done' : 'error', message: r.vaultError || (ok ? '' : REASON_TEXT[r.reason] || `수집하지 못했습니다(${r.reason}).`), result });
  } catch (e) { clearInterval(beat); await finish({ status: 'error', message: e instanceof Error ? e.message : String(e) }); }
  finally { clearInterval(beat); unlock('collect'); }
}
// FC2DB 정보 수집: 새 탭에서 work/{품번}/ 을 차례로 연다(fc2db-plan.md)
async function startFc2({ windowId, max, ids }) {
  if (fc2.running) throw new Error('이미 FC2 정보를 수집 중입니다.');
  await yieldDates();
  lock('collect');
  try {
    const { items } = await service.db.snapshot();
    // 정보 없는 FC2 품번만(보류 항목은 제외 → 항목 ⋮ 메뉴 재수집으로만)
    // 서버에 영상 파일이 있는 품번 먼저(서버 0.7.0~, 연동 안 되면 그냥 최근 저장순)
    const files = new Set(sync.state?.url ? (await sync.request('GET', '/fc2files').catch(() => ({})))?.keys || [] : []);
    // ids: 선택한 항목 재수집(정보 있음·보류 포함, 최대 개수 무시)
    const pick = Array.isArray(ids) ? new Set(ids) : null;
    const all = items.filter(i => i.deletedAt === null && FC2_KEY.test(i.codeKey || '') && (pick ? pick.has(i.id) : !i.fc2 || i.fc2.filled === false)).sort((a, b) => files.has(b.codeKey) - files.has(a.codeKey) || b.createdAt - a.createdAt);
    if (!all.length) throw new Error(pick ? '선택한 항목 중 FC2 품번이 없습니다.' : 'FC2 정보가 없는 FC2 품번 항목이 없습니다.');
    const targets = (pick ? all : all.slice(0, Math.max(1, Math.min(5000, Number(max) || 200)))).map(i => ({ id: i.id, code: i.codeKey }));
    // 새 탭(뒤)에서 수집, 끝나거나 중지하면 닫음(인증 시간 초과면 열어 둠)
    const tab = await browser.tabs.create({ url: 'about:blank', active: false, ...(Number.isInteger(windowId) ? { windowId } : {}) });
    fc2.run({ tabId: tab.id, targets,
      save: (id, data) => service.ready.then(() => service.run(() => service.setFc2({ id, fc2: data }))),
      onProgress: p => notify({ type: 'fc2-progress', ...p, left: all.length - p.done }),
      onChallenge: () => { void browser.tabs.update(tab.id, { active: true }).catch(() => {}); void browser.windows.update(tab.windowId, { focused: true }).catch(() => {}); notify({ type: 'fc2-challenge' }); } })
      .then(result => { if (result.reason !== 'challenge') void browser.tabs.remove(tab.id).catch(() => {}); sync.flush(); notify({ type: 'fc2-done', result: { ...result, left: all.length - result.ok - result.fc2 - result.hold } }); notify({ type: 'local-tab-vault-live' }); },
        error => notify({ type: 'fc2-done', error: error instanceof Error ? error.message : String(error) }))
      .finally(() => unlock('collect'));
    return { started: true, count: targets.length, left: all.length };
  } catch (error) { unlock('collect'); throw error; }
}
// 항목 하나 FC2 재수집: 새 탭(뒤)에서 fc2db → FC2 → 보류, 인증 화면이면 탭을 앞으로 띄우고 대기. 저장되면 탭 닫음
async function fc2One({ id }) {
  const { items } = await service.db.snapshot();
  const item = items.find(i => i.id === id && i.deletedAt === null);
  if (!item || !FC2_KEY.test(item.codeKey || '')) throw new Error('FC2 품번 항목이 아닙니다.');
  const tab = await browser.tabs.create({ url: 'about:blank', active: false });
  const runner = new Fc2Runner(browser);
  const onChallenge = () => { void browser.tabs.update(tab.id, { active: true }).catch(() => {}); void browser.windows.update(tab.windowId, { focused: true }).catch(() => {}); notify({ type: 'fc2-challenge' }); };
  runner.fetchOne(tab.id, item.codeKey, onChallenge).then(async r => {
    if (r.data) { await service.ready.then(() => service.run(() => service.setFc2({ id, fc2: { ...r.data, checkedAt: Date.now() } }))); sync.flush(); notify({ type: 'local-tab-vault-live' }); void browser.tabs.remove(tab.id).catch(() => {}); }
    notify({ type: 'fc2-one-done', code: item.codeKey, status: r.status });
  }, error => notify({ type: 'fc2-one-done', code: item.codeKey, status: 'error', error: error instanceof Error ? error.message : String(error) }));
  return { started: true, code: item.codeKey };
}
// 그 탭의 요청만 VPN 프록시로 보냄(다른 탭은 그대로). 돌려주는 함수를 부르면 해제
function tabProxy(tabId, p) {
  if (!browser.proxy?.onRequest) throw new Error('확장에 프록시 권한이 없습니다. 확장을 다시 설치하고 권한을 허용해 주세요.');
  const route = () => ({ type: p.type === 'https' ? 'https' : 'http', host: String(p.host), port: Number(p.port) });
  browser.proxy.onRequest.addListener(route, { urls: ['<all_urls>'], tabId });
  return () => browser.proxy.onRequest.removeListener(route);
}
// WEBUI 명령(서버 SSE): supjav에서 FC2 품번 검색 → 맞는 최신 글을 그 항목에 빈 칸만 채움. 여러 PC 중 먼저 맡은 하나만.
async function onCommand(cmd) {
  if (cmd?.kind === 'njav' || cmd?.kind === 'supjav-full') { if (/^[0-9a-f]{16}$/.test(cmd.id || '') && cmd.code && cmd.key && !(cmd.target && cmd.target !== sync.state?.clientId)) void (cmd.kind === 'njav' ? runPreview : runFull)(cmd, sync); return; }
  if (cmd?.kind === 'supjav-list') { void onListCommand(cmd); return; }
  const javten = cmd?.kind === 'javten';
  if (!['supjav', 'javten'].includes(cmd?.kind) ||!/^[0-9a-f]{16}$/.test(cmd.id || '') || !FC2_KEY.test(cmd.code || '')) return;
  if (cmd.target && cmd.target !== sync.state?.clientId) return; // 다른 PC로 보낸 명령
  const report = body => sync.request('POST', `/command/${cmd.id}`, body).catch(() => {});
  try { await sync.request('POST', `/command/${cmd.id}`, { status: 'running' }); } catch { return; } // 다른 확장이 맡음
  await yieldDates();
  try { lock('collect'); } catch (e) { void report({ status: 'error', message: e.message }); return; }
  let tab = null, keep = false, freeProxy = null;
  try {
    tab = await browser.tabs.create({ url: 'about:blank', active: false });
    if (javten && cmd.proxy) freeProxy = tabProxy(tab.id, cmd.proxy);
    const url = javten ? javtenSearchUrl(cmd.code) : `https://supjav.com/ja/?s=${cmd.code}`;
    const loaded = new Promise((resolve, reject) => {
      const done = (fn, v) => { clearTimeout(timer); browser.tabs.onUpdated.removeListener(up); browser.tabs.onRemoved.removeListener(rm); fn(v); };
      const up = (id, ch, t) => { if (id === tab.id && ch.status === 'complete' && t?.url && t.url !== 'about:blank') done(resolve); };
      const rm = id => { if (id === tab.id) done(reject, new Error('수집하던 탭이 닫혔습니다.')); };
      const timer = setTimeout(() => done(reject, new Error('페이지가 열리지 않습니다.')), 30000);
      browser.tabs.onUpdated.addListener(up); browser.tabs.onRemoved.addListener(rm);
    });
    await browser.tabs.update(tab.id, { url }); await loaded;
    const read = async () => (await browser.tabs.executeScript(tab.id, { code: '({ title: document.title, url: location.href, html: document.documentElement.outerHTML })' }))[0] || { title: '', url: '', html: '' };
    let page;
    try { page = await read(); } catch (e) { throw freeProxy ? new Error(`VPN 프록시(${cmd.proxy.host}:${cmd.proxy.port})로 페이지를 열지 못했습니다.`) : e; }
    if (CHALLENGE_TITLE.test(page.title)) {
      void browser.tabs.update(tab.id, { active: true }).catch(() => {}); void browser.windows.update(tab.windowId, { focused: true }).catch(() => {});
      void report({ status: 'challenge', message: 'Cloudflare 확인 화면: 브라우저에서 통과해 주세요.' });
      const until = Date.now() + 180000;
      while (CHALLENGE_TITLE.test(page.title) && Date.now() < until) { await new Promise(r => setTimeout(r, 1000)); try { page = await read(); } catch { /* 이동 중 */ } }
      if (CHALLENGE_TITLE.test(page.title)) { keep = true; throw new Error('Cloudflare 확인 시간 초과'); }
      await new Promise(r => setTimeout(r, 500)); page = await read();
    }
    if (javten) {
      const onVideo = () => new RegExp(`/video/[0-9]+/id${cmd.code}(/|$)`).test(page.url || '');
      // 스크립트로 넘어가는 경우 잠깐 기다림
      for (let i = 0; i < 6 && !onVideo(); i++) { await new Promise(r => setTimeout(r, 1000)); try { page = await read(); } catch { /* 이동 중 */ } }
      if (!onVideo()) {
        // 검색 결과 목록이면 그 품번 작품 링크로 들어감
        const link = [...new DOMParser().parseFromString(page.html, 'text/html').querySelectorAll('a[href]')].map(a => new URL(a.getAttribute('href'), page.url).href).find(h => new RegExp(`/video/[0-9]+/id${cmd.code}(/|$)`).test(h));
        if (link) {
          const next = new Promise(res => { const up = (id, ch) => { if (id === tab.id && ch.status === 'complete') { browser.tabs.onUpdated.removeListener(up); res(); } }; browser.tabs.onUpdated.addListener(up); setTimeout(() => { browser.tabs.onUpdated.removeListener(up); res(); }, 30000); });
          await browser.tabs.update(tab.id, { url: link }); await next; await new Promise(r => setTimeout(r, 500)); page = await read();
        }
      }
      const doc = new DOMParser().parseFromString(page.html, 'text/html');
      if (!doc.querySelector('base')) { const b = doc.createElement('base'); b.href = page.url; doc.head.append(b); }
      const p = parseJavten(doc, page.url, cmd.code);
      if (p.status !== 'ok') { void report({ status: 'missing', message: p.status === 'missing' ? `javten에 그 품번 작품이 없습니다 (${String(page.url).replace(/^https:\/\/[^/]+/, '').slice(0, 80)} · ${String(page.title).slice(0, 40)})` : `작품 정보를 읽지 못했습니다 (${p.status})` }); return; }
      const r = await service.ready.then(() => service.run(() => service.fillFc2Code({ code: cmd.code, data: p.data, source: 'javten', url: page.url })));
      if (r.found) { sync.flush(); refreshViews(); }
      void report({ status: r.found ? 'done' : 'missing', title: p.data.title, url: page.url, message: !r.found ? '보관함에 그 품번 항목이 없습니다.' : r.filled ? `빈 칸 ${r.filled}개 채움` : '바뀐 칸 없음' });
      return;
    }
    const post = pickFc2Post(parseList(new DOMParser().parseFromString(page.html, 'text/html')), cmd.code);
    if (!post) { void report({ status: 'missing', message: '검색 결과에 FC2 글이 없습니다.' }); return; }
    // 그 글에 들어가 큰 썸네일(대표 그림)을 받음. 못 읽으면 목록 썸네일 그대로
    try {
      const opened = new Promise(res => { const up = (id, ch, t) => { if (id === tab.id && ch.status === 'complete' && t?.url && t.url !== url) { browser.tabs.onUpdated.removeListener(up); res(); } }; browser.tabs.onUpdated.addListener(up); setTimeout(() => { browser.tabs.onUpdated.removeListener(up); res(); }, 30000); });
      await browser.tabs.update(tab.id, { url: post.url }); await opened; await new Promise(r => setTimeout(r, 500));
      const [raw] = await browser.tabs.executeScript(tab.id, { code: POST_META_SCRIPT });
      const meta = parsePostMeta(raw);
      if (meta.thumb) post.thumb = meta.thumb;
      if (meta.date && !post.date) post.date = meta.date;
    } catch { /* 목록 값 그대로 */ }
    const r = await service.ready.then(() => service.run(() => service.fillSupjavCode({ code: cmd.code, post, manual: true })));
    sync.flush(); refreshViews();
    void report({ status: 'done', title: post.title, url: post.url, message: r.added ? '새 항목' : r.filled ? '빈 칸 채움' : '바뀐 칸 없음' });
  } catch (e) { void report({ status: 'error', message: e instanceof Error ? e.message : String(e) }); }
  finally {
    unlock('collect');
    if (tab && !keep) await browser.tabs.remove(tab.id).catch(() => {});
    // 확인 화면 때문에 열어 둔 탭은 닫을 때까지 프록시 유지(풀면 다른 주소로 나감)
    if (freeProxy && keep) { const gone = id => { if (id === tab.id) { browser.tabs.onRemoved.removeListener(gone); freeProxy(); } }; browser.tabs.onRemoved.addListener(gone); }
    else freeProxy?.();
  }
}
browser.runtime.onMessage.addListener((message,sender) => {
  if (sender.id !== browser.runtime.id || !pages.includes(sender.url)) return undefined;
  const reply = promise => promise.then(result => ({ ok: true, result }), error => ({ ok: false, error: error instanceof Error ? error.message : '작업을 완료하지 못했습니다.' }));
  if (message?.action === 'supjavList') return reply(collector.list());
  if (message?.action === 'supjavStart') return reply(startHere(message.args || {}));
  if (message?.action === 'supjavStop') return reply(Promise.resolve(collector.stop()));
  if (message?.action === 'fc2Start') return reply(startFc2(message.args || {}));
  if (message?.action === 'fc2One') return reply(fc2One(message.args || {}));
  if (message?.action === 'fc2Stop') return reply(Promise.resolve(fc2.stop()));
  // 수집 목록 화면: 서버 보관함 기준(동기화 캐시)의 supjav 항목
  if (message?.action === 'busyState') return reply(Promise.resolve({ busy }));
  if (message?.action === 'syncLog') return reply(Promise.resolve(JSON.parse(localStorage.getItem(LOG_KEY) || '[]').slice(-50).reverse()));
  if (message?.action === 'datesState') return reply(Promise.resolve(datesState()));
  if (message?.action === 'datesStop') return reply(stopDates());
  if (message?.action === 'captureStart') return reply((async () => {
    await yieldDates();
    lock('capture');
    try { const r = await service.ready.then(() => service.run(() => service.capture(message.args || {}))); addDates(r.dateless); sync.flush(); refreshViews(); return r; }
    catch (error) { unlock('capture'); throw error; }
  })());
  if (message?.action === 'captureClose') return reply((async () => {
    try { const r = await service.run(() => service.closeJob(message.args || {})); refreshViews(); return r; }
    finally { unlock('capture'); }
  })());
  if (message?.action === 'tidyStart') return reply((async () => {
    await yieldDates();
    lock('capture');
    try { return await service.ready.then(() => service.run(() => service.tidyPrepare(message.args || {}))); }
    catch (error) { unlock('capture'); throw error; }
  })());
  if (message?.action === 'tidyClose') return reply((async () => {
    try { const r = await service.run(() => service.tidyClose(message.args || {})); refreshViews(); return r; }
    finally { unlock('capture'); }
  })());
  if (message?.action === 'captureCancel') { unlock('capture'); return reply(Promise.resolve({ busy })); }
  if (message?.action === 'overlaySettings') return reply(configureOverlay(message.args?.prefs));
  if (message?.action === 'fcInfo') return reply(Promise.resolve(fc.info()));
  if (message?.action === 'fcConfigure') return reply(Promise.resolve().then(() => fc.configure(message.args || {})));
  if (message?.action === 'syncInfo') return reply(sync.info());
  if (message?.action === 'syncConfigure') return reply(sync.configure(message.args || {}));
  if (message?.action === 'syncDisable') return reply(sync.disable());
  if (message?.action === 'syncResync') return reply(sync.resync());
  return undefined;
});
const service = new VaultService(new VaultDB(), browser);
const sync = new ServerSync(service.db, { exclusive: fn => service.run(fn), onChange: () => refreshViews(), onCommand: c => void onCommand(c), onStatus: info => void Promise.resolve(info).then(i => notify({ type: 'vault-sync-status', ...i })), log: syncLog });
// 연동 준비(sync.start가 db.sync를 켬) 뒤에 품번을 채워야 바뀐 내용이 서버 대기열에 들어간다
const configureOverlay = overlayApi(sync, service, browser);
void service.ready.then(() => sync.start()).then(() => service.run(() => service.backfillCodes())).catch(() => {}).then(() => void fillDates());
// FC@nyaa: 같은 PC의 nyaa.exe와 연동 (예전 유저스크립트·AHK의 브라우저 쪽 일)
const fc = new FcNyaa({ browser, onStatus: info => notify({ type: 'fc-status', ...info }),
  closeDone: tabId => service.closeDone(tabId),
  onDownloaded: tabId => service.ready.then(() => service.run(() => service.downloaded(tabId))) });
fc.start();
const manager = browser.runtime.getURL('ui/manager.html');
const sidebar = browser.runtime.getURL('ui/sidebar.html');
browser.browserAction.onClicked.addListener(tab => {
  if (tab.incognito) return;
  // Call directly during the user gesture, before any awaited API.
  return browser.sidebarAction.open();
});
let refreshTimer;
function refreshViews() {
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(()=>{void browser.runtime.sendMessage({type:'local-tab-vault-live'}).catch(()=>{});},100);
}
browser.tabs.onCreated.addListener(tab => {
  void service.ready.then(()=>service.run(()=>service.onTabCreated(tab))).then(refreshViews).catch(refreshViews);
});
browser.tabs.onUpdated.addListener((id,change,tab) => {
  void fc.onTabUpdated(id, change, tab).catch(() => {});
  service.changed(id);
  if(change.url===undefined && change.status!=='complete') return;
  void service.ready.then(()=>service.run(()=>service.onTabUpdated(id,change))).then(refreshViews).catch(refreshViews);
});
browser.tabs.onRemoved.addListener((id,info)=>{
  fc.onTabRemoved(id);
  service.changed(id);
  void service.ready.then(()=>service.run(()=>service.onTabRemoved(id,info))).then(result=>{
    if(result.finished) void browser.runtime.sendMessage({type:'local-tab-vault-sync',enabled:false,finished:true}).catch(()=>{});
    if(result.changed || result.closeFailed) void browser.runtime.sendMessage({type:'local-tab-vault-updated',...result}).catch(()=>{});
    refreshViews();
  }).catch(refreshViews);
});
browser.tabs.onAttached.addListener(id=>{
  service.changed(id);
  void service.ready.then(()=>service.run(()=>service.onTabUpdated(id,{status:'complete'}))).then(refreshViews).catch(refreshViews);
});
const actions = new Set(['prepareEmptyTrash','emptyTrash','preview','save','exportJSON','list','mutate','openOne','importJSON','openManager','autoSyncState','setAutoSync','themeState','setTheme','setWorkOrder']);
browser.runtime.onMessage.addListener((message,sender) => {
  if (sender.id !== browser.runtime.id || ![manager,sidebar].includes(sender.url) || !actions.has(message?.action)) return undefined;
  return service.run(async () => {
    try {
      const result=await service[message.action](message.args || {});
      if(message.action==='setAutoSync') await browser.runtime.sendMessage({type:'local-tab-vault-sync',enabled:result.enabled}).catch(()=>{});
      return { ok: true, result };
    }
    catch (error) { return { ok: false, error: error instanceof Error ? error.message : '작업을 완료하지 못했습니다.' }; }
  });
});
