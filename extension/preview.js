// 프리뷰 받기 명령(njav): nJAV 노모판 → 일반판 → 검색 → supjav(서버 차례로) (docs/preview-plan.md)
import { fromPlayer, needsPlay, serverOrder, unwatch, watch } from './preview-more.js';
const SITES = [[/caribbeancompr|caribpr/, 'caribbeancompr', '_', 3], [/10mu(sume)?/, 'musume', '_', 2],
  [/1pon(do)?/, 'pondo', '_', 3], [/paco(pacomama)?/, 'pacopacomama', '_', 3], [/carib(bean(com)?)?/, 'caribbeancom', '-', 3]];
/** 품번 → nJAV 주소 모양 */
export function njavSlug(s) {
  s = String(s || '').trim().toLowerCase().replace(/\s+/g, '-');
  let m;
  if (/^\d{6,10}$/.test(s)) return 'fc2-ppv-' + s;
  if ((m = s.match(/^fc2[-_ ]?(ppv)?[-_ ]?(\d+)$/))) return 'fc2-ppv-' + m[2];
  if ((m = s.match(/heyzo[-_ ]*(\d{3,4})/))) return 'heyzo-' + m[1].padStart(4, '0');
  for (const [re, name, sep, w] of SITES) if (re.test(s) && (m = s.match(/(\d{6})[-_]?(\d{2,3})(?!\d)/))) return `${name}-${m[1]}${sep}${m[2].padStart(w, '0')}`;
  return s;
}
const flat = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 탭별로 재생기가 받는 영상 주소
const seen = new Map();
browser.webRequest.onBeforeRequest.addListener(d => {
  const l = seen.get(d.tabId); if (!l || !/\.m3u8/i.test(d.url) || l.some(x => x.url === d.url)) return;
  l.push({ url: d.url, frameId: d.frameId });
}, { urls: ['<all_urls>'] });

// 뒤에 있는 탭은 브라우저가 재생을 막을 수 있어, 안 되면 그 탭을 잠깐 앞으로 냈다가 되돌림. 여러 개를 받을 때는 한 번에 하나씩
let front = Promise.resolve();
const PLAY = 5;
function withFront(tab, fn) {
  const turn = front.then(async () => {
    const { windowId } = await browser.tabs.get(tab.id);
    const [before] = await browser.tabs.query({ active: true, windowId });
    await browser.tabs.update(tab.id, { active: true });
    try { return await fn(); }
    finally {
      const [now] = await browser.tabs.query({ active: true, windowId });
      if (before && now?.id === tab.id) await browser.tabs.update(before.id, { active: true }).catch(() => {});
    }
  }).catch(() => 0);
  front = turn;
  return turn;
}
async function playFirst(tab, send, frameId) {
  const play = limit => send({ t: 'preview-play', need: PLAY, limit }, frameId).then(r => r?.played || 0, () => 0);
  return await play(8) || withFront(tab, () => play(15));
}

/** 받는 탭 하나로 하는 일. o: { quality, up, fails, extra(시작할 때 같이 보낼 값), strict(본편: 광고처럼 짧은 영상 거름) } */
function page(tab, o) {
  const go = async url => {
    const loaded = new Promise((resolve, reject) => {
      const done = (fn, v) => { clearTimeout(timer); browser.tabs.onUpdated.removeListener(u); browser.tabs.onRemoved.removeListener(r); fn(v); };
      const u = (id, ch) => { if (id === tab.id && ch.status === 'complete') done(resolve); };
      const r = id => { if (id === tab.id) done(reject, new Error('받던 탭이 닫혔습니다.')); };
      const timer = setTimeout(() => done(resolve), 45000);
      browser.tabs.onUpdated.addListener(u); browser.tabs.onRemoved.addListener(r);
    });
    await browser.tabs.update(tab.id, { url }); await loaded; await sleep(1500);
    return (await browser.tabs.executeScript(tab.id, { code: '({ url: location.href, title: document.title, links: [...document.links].map(a => [a.href, a.textContent.trim().slice(0, 200)]) })' }))[0];
  };
  const inject = frameId => browser.tabs.executeScript(tab.id, { file: '/preview-frame.js', frameId });
  const send = (m, frameId) => browser.tabs.sendMessage(tab.id, m, { frameId });
  const x = { ...o, tab, go, inject, send };
  x.download = async (url, frameId, source, pageUrl) => {
    // 재생기 칸이 그새 바뀌어 없어졌으면(Invalid frame IDs) 페이지 맨 위에서 받음
    try { await inject(frameId); } catch { frameId = 0; await inject(0); }
    const r = await send({ t: 'preview-run', url, quality: o.quality, up: o.up, total: { ...x.extra, source, url: pageUrl } }, frameId);
    if (!r?.ok) throw new Error(r?.message || '받기 실패');
  };
  return x;
}
const CHALLENGE = /just a moment|attention required/i;
const stops = e => e.message === '취소됨' || e.message === '받던 탭이 닫혔습니다.';
function challenged(x, keep) { keep(); void browser.tabs.update(x.tab.id, { active: true }); throw new Error('supjav Cloudflare 확인 화면: 브라우저에서 통과해 주세요.'); }
/** supjav 글: DB 주소 먼저, 없으면 검색 결과에서 같은 품번 글 */
async function findPosts(x, cmd, keep) {
  const posts = (cmd.supjav || []).filter(u => /^https:\/\/supjav\.com\//.test(u));
  if (posts.length) return posts;
  const word = String(cmd.code).replace(/^fc2[-_ ]?ppv[-_ ]?(?=\d)/i, ''); // FC2는 글마다 표기가 달라 번호로만 찾음
  const p = await x.go(`https://supjav.com/ja/?s=${encodeURIComponent(word)}`);
  if (CHALLENGE.test(p.title)) challenged(x, keep);
  const k = flat(word);
  return [...new Set(p.links.filter(([h, t]) => /supjav\.com\/(ja\/|ko\/|zh\/)?\d+\.html/.test(h) && flat(t).includes(k)).map(([h]) => h))].slice(0, 3);
}
/** 글의 재생 서버 단추(페이지 순서): CD가 여러 개면 CD마다 .cd-server 칸이 따로 있음(안 보이는 칸도 누를 수 있음) */
async function readServers(tab) {
  const [rows, cds] = (await browser.tabs.executeScript(tab.id, { code: '(() => { const g = [...document.querySelectorAll(".cd-server")]; return [[...document.querySelectorAll(".btn-server")].map(b => [b.textContent.trim(), Math.max(0, g.indexOf(b.closest(".cd-server"))) + 1]), Math.max(1, g.length, document.querySelectorAll(".btn-cd").length)]; })()' }))[0] || [[], 1];
  return { servers: rows.map(([name, cd], i) => ({ name, cd, i })), cds };
}
/** 서버 단추를 누르고 재생기가 부른 재생 목록을 모음(고른 순서대로) */
async function openServer(x, s) {
  const list = seen.get(x.tab.id);
  // 앞 서버·앞 CD의 재생기가 남아 있으면 그 주소가 섞일 수 있음 → 재생기를 치우고 새로 엶
  await clearPlayer(x); list.length = 0;
  await clickServer(x, s);
  // 재생기가 목록을 여러 개 쓰기도 함(EVS: 앞 목록이 가짜 그림 조각이면 다른 CDN 목록으로 바꿈) → 첫 목록이 잡힌 뒤 8초 더 모음
  let first = -1;
  for (let t = 0; t < 60; t++) {
    await sleep(1000);
    if (list.length && first < 0) first = t;
    if (first >= 0 && t - first >= 8) break;
  }
  // 화질 묶음 목록(master)을 먼저(설정 화질을 고름), 그 안에서는 나중에 잡힌 것부터(마지막에 쓴 목록)
  const isMaster = v => /master|playlist/i.test(v.url), fresh = [...list];
  return [...fresh.filter(isMaster).reverse(), ...fresh.filter(v => !isMaster(v)).reverse()];
}
const clickServer = (x, s) => browser.tabs.executeScript(x.tab.id, { code: `document.querySelectorAll(".btn-server")[${s.i}].click()` });
const clearPlayer = x => browser.tabs.executeScript(x.tab.id, { code: 'document.querySelector("#dz_video")?.replaceChildren()' }).then(() => sleep(500));
/** 첫 조각이 실제 영상인 목록 하나. 없으면 why */
async function firstReal(x, list) {
  let why = '';
  for (const v of list) {
    try { await x.inject(v.frameId); } catch { v.frameId = 0; await x.inject(0).catch(() => {}); }
    const r = await x.send({ t: 'preview-probe', url: v.url, quality: x.quality }, v.frameId).catch(e => ({ ok: false, message: e.message }));
    if (r?.ok && x.strict && r.duration < 180) { why = '너무 짧음(광고로 보임)'; continue; }
    if (r?.ok) return { v, h: r.h || 0 };
    why = r?.message || why;
  }
  return { why };
}
const player = (x, s, source, post, extra) => ({ tab: x.tab, click: () => clickServer(x, s), send: x.send, inject: x.inject, front: fn => withFront(x.tab, fn), stop: f => x.send({ t: 'preview-stop' }, f).catch(() => {}), quality: x.quality, up: x.up, extra: x.extra, source, post, ...extra });
/** 서버 하나에서 받기. 받았으면 true, 못 받으면 이유를 fails에 */
async function take(x, s, post) {
  const { name } = s, { fails } = x;
  if (needsPlay(name)) {
    const source = `supjav ${name.toUpperCase()}`;
    try {
      await clearPlayer(x);
      await fromPlayer(player(x, s, source, post, { take: async v => {
        await x.inject(v.frameId);
        const r = await x.send({ t: 'preview-probe', url: v.url, quality: x.quality }, v.frameId);
        if (!r?.ok) throw new Error(r?.message || '영상 아님');
        await x.download(v.url, v.frameId, source, post);
      } }));
      return true;
    } catch (e) { fails.push(`${name}: ${e.message}`); if (stops(e)) throw e; return false; }
  }
  const list = await openServer(x, s);
  if (!list.length) { fails.push(`${name}: 영상 주소 없음`); return false; }
  // VAS만 받기 전에 먼저 재생(재생하면 빨라짐). EVS 등은 재생이 잘 막혀서 바로 받음
  let note = '';
  if (/vas/i.test(name)) {
    const pf = list[0];
    try { await x.inject(pf.frameId); } catch { pf.frameId = 0; await x.inject(0).catch(() => {}); }
    const played = await playFirst(x.tab, x.send, pf.frameId);
    note = played >= 1 ? ` · 재생 ${Math.round(played)}초` : ' · 재생 안 됨';
  }
  const { v, why } = await firstReal(x, list);
  if (!v) { fails.push(`${name}${note}: ${why || '영상 아님'}`); return false; }
  try { await x.download(v.url, v.frameId, `supjav ${name}${note}`, post); return true; }
  catch (e) { fails.push(`${name}: ${e.message}`); if (stops(e)) throw e; return false; }
}
/** 받지 않고 그 서버의 가장 높은 화질만 알아봄. 재생은 되는데 화질을 모르면 0, 안 되면 -1 */
async function measure(x, s) {
  try {
    if (needsPlay(s.name)) { let h = 0; await clearPlayer(x); await fromPlayer(player(x, s, '', '', { measure: v => { h = v; } })); return h; }
    const r = await firstReal(x, await openServer(x, s));
    return r.v ? r.h : -1;
  } catch (e) { if (stops(e)) throw e; return -1; }
}

export async function runPreview(cmd, sync) {
  const report = body => sync.request('POST', `/command/${cmd.id}`, body).catch(() => {});
  try { await sync.request('POST', `/command/${cmd.id}`, { status: 'running' }); } catch { return; } // 다른 확장이 맡음
  const up = `${sync.state.url}/preview/${encodeURIComponent(cmd.key)}`;
  let tab = null, keep = false;
  const fails = [];
  let x, go, inject, send, download;
  try {
    tab = await browser.tabs.create({ url: 'about:blank', active: false });
    await browser.tabs.update(tab.id, { muted: true }).catch(() => {}); // 탭 자체를 음소거(재생할 때 소리 안 나게)
    seen.set(tab.id, []); watch(tab.id);
    x = page(tab, { quality: cmd.quality || '720', up, fails }); ({ go, inject, send, download } = x);
    // 1) nJAV
    const slug = njavSlug(cmd.code);
    const tries = [cmd.njavUrl, `https://njavtv.com/ko/${slug}-uncensored-leak`, `https://njavtv.com/ko/${slug}`].filter(Boolean);
    // 페이지가 안 열리면(오류 화면은 확장이 못 읽음) 다음 주소로. 영상 서버가 거절(403 등)해도 다음 주소로, 끝까지 안 되면 supjav로
    const used = new Set();
    const njav = async u => {
      let p, src;
      try { p = await go(u); await inject(0); src = (await send({ t: 'preview-source' }, 0))?.source; }
      catch (e) { if (e.message === '받던 탭이 닫혔습니다.') throw e; return false; }
      if (!src || used.has(src)) return false;
      used.add(src);
      try { await download(src, 0, /uncensored-leak/.test(p.url) ? 'njav 노모' : 'njav', p.url); return true; }
      catch (e) {
        if (e.message === '취소됨' || e.message === '받던 탭이 닫혔습니다.') throw e;
        const why = `nJAV: ${e.message}`; if (!fails.includes(why)) fails.push(why);
        return false;
      }
    };
    for (const u of tries) if (await njav(u)) { void report({ status: 'done' }); return; }
    if (!used.size) {
      let hit = null;
      try {
        const p = await go(`https://njavtv.com/ko/search/${slug}`);
        hit = p.links.map(l => l[0].split('#')[0]).filter(h => /njavtv\.com\/(dm\d+\/)?ko\//.test(h) && h.split('/').pop().startsWith(slug))
          .sort((a, b) => /uncensored-leak/.test(b) - /uncensored-leak/.test(a))[0];
      } catch (e) { if (e.message === '받던 탭이 닫혔습니다.') throw e; }
      if (hit && await njav(hit)) { void report({ status: 'done' }); return; }
    }
    // 2) supjav: DB 주소 먼저, 없으면 검색 결과에서 같은 품번 글
    const posts = await findPosts(x, cmd, () => { keep = true; });
    if (!posts.length) { void report(fails.length ? { status: 'error', message: `${fails.join(' / ')} / supjav: 글 없음`.slice(0, 500) } : { status: 'missing' }); return; }
    for (const post of posts) {
      await go(post);
      const { servers } = await readServers(tab);
      // CD가 여러 개면 CD 1부터. VAS가 있으면 맨 먼저, 나머지는 페이지 순서대로, 재생을 눌러야 하는 ST → VOE → FST는 맨 뒤
      const order = serverOrder(servers.map(v => v.name)).sort((a, b) => servers[a].cd - servers[b].cd);
      for (const i of order) {
        if (await take(x, servers[i], post)) { void report({ status: 'done' }); return; }
      }
    }
    void report({ status: 'error', message: fails.length ? fails.join(' / ').slice(0, 500) : 'supjav 재생 서버에서 받지 못했습니다.' });
  } catch (e) {
    void report({ status: 'error', message: e.message === '취소됨' ? e.message : [...fails, e.message].join(' / ').slice(0, 500) });
  } finally {
    if (tab) { seen.delete(tab.id); unwatch(tab.id); if (!keep) void browser.tabs.remove(tab.id).catch(() => {}); }
  }
}

/** 본편 받기 명령(supjav-full): supjav 글의 CD마다 서버들의 화질을 비교해 가장 높은 곳에서 받음 */
export async function runFull(cmd, sync) {
  const report = body => sync.request('POST', `/command/${cmd.id}`, body).catch(() => {});
  try { await sync.request('POST', `/command/${cmd.id}`, { status: 'running' }); } catch { return; } // 다른 확장이 맡음
  const up = `${sync.state.url}/preview/${encodeURIComponent(cmd.key)}`;
  const post = async (path, body) => {
    const r = await fetch(up + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 410) throw new Error('취소됨');
    if (!r.ok) throw new Error(`서버 HTTP ${r.status}`);
  };
  let tab = null, keep = false;
  const have = new Set(cmd.have || []), missing = new Map(); let cds = 0;
  try {
    tab = await browser.tabs.create({ url: 'about:blank', active: false });
    await browser.tabs.update(tab.id, { muted: true }).catch(() => {});
    seen.set(tab.id, []); watch(tab.id);
    const x = page(tab, { quality: 'src', up, fails: [], extra: {}, strict: true });
    await post('/note', { text: 'supjav 글 찾는 중' });
    const posts = await findPosts(x, cmd, () => { keep = true; });
    if (!posts.length) { void report({ status: 'missing' }); return; }
    for (const url of posts) {
      const p = await x.go(url);
      if (CHALLENGE.test(p.title)) challenged(x, () => { keep = true; });
      const r = await readServers(tab);
      if (!r.servers.length) continue;
      if (!cds) { cds = r.cds; for (let cd = 1; cd <= cds; cd++) if (!have.has(cds > 1 ? cd : 0)) missing.set(cd, []); }
      else if (r.cds !== cds) continue; // 다르게 나눈 글은 번호가 안 맞음
      for (const [cd, why] of [...missing]) {
        const own = r.servers.filter(s => s.cd === cd), at = cds > 1 ? `CD ${cd}/${cds} · ` : '';
        const list = serverOrder(own.map(s => s.name)).map(i => own[i]);
        x.fails = []; x.extra = { cd, cds };
        if (list.length > 1) {
          for (const s of list) { await post('/note', { text: `${at}화질 확인 중(${s.name})` }); s.h = await measure(x, s); }
          list.sort((a, b) => b.h - a.h); // 같으면 원래 순서(정렬이 순서를 지킴)
        }
        let ok = false;
        for (const s of list) {
          await post('/note', { text: `${at}${s.name}${s.h > 0 ? ` ${s.h}p` : ''} 여는 중` });
          if (ok = await take(x, s, url)) break;
        }
        if (ok) missing.delete(cd); else why.push(...(x.fails.length ? x.fails : ['재생 서버 없음']));
      }
      if (!missing.size) break;
    }
    if (!cds) throw new Error('supjav 글에 재생 서버가 없습니다.');
    await post('/end', { cds, missing: [...missing].map(([cd, why]) => ({ cd, message: why.join(' / ').slice(0, 300) })) });
    void report({ status: 'done' });
  } catch (e) { void report({ status: 'error', message: String(e.message).slice(0, 500) }); }
  finally { if (tab) { seen.delete(tab.id); unwatch(tab.id); if (!keep) void browser.tabs.remove(tab.id).catch(() => {}); } }
}
