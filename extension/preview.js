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

export async function runPreview(cmd, sync) {
  const report = body => sync.request('POST', `/command/${cmd.id}`, body).catch(() => {});
  try { await sync.request('POST', `/command/${cmd.id}`, { status: 'running' }); } catch { return; } // 다른 확장이 맡음
  const up = `${sync.state.url}/preview/${encodeURIComponent(cmd.key)}`;
  let tab = null, keep = false;
  const fails = [];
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
  const download = async (url, frameId, source, pageUrl) => {
    // 재생기 칸이 그새 바뀌어 없어졌으면(Invalid frame IDs) 페이지 맨 위에서 받음
    try { await inject(frameId); } catch { frameId = 0; await inject(0); }
    const r = await send({ t: 'preview-run', url, quality: cmd.quality || '720', up, total: { source, url: pageUrl } }, frameId);
    if (!r?.ok) throw new Error(r?.message || '받기 실패');
  };
  try {
    tab = await browser.tabs.create({ url: 'about:blank', active: false });
    await browser.tabs.update(tab.id, { muted: true }).catch(() => {}); // 탭 자체를 음소거(재생할 때 소리 안 나게)
    seen.set(tab.id, []); watch(tab.id);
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
    let posts = (cmd.supjav || []).filter(u => /^https:\/\/supjav\.com\//.test(u));
    if (!posts.length) {
      const p = await go(`https://supjav.com/ja/?s=${encodeURIComponent(cmd.code)}`);
      if (/just a moment|attention required/i.test(p.title)) { keep = true; void browser.tabs.update(tab.id, { active: true }); throw new Error('supjav Cloudflare 확인 화면: 브라우저에서 통과해 주세요.'); }
      const k = flat(cmd.code);
      posts = [...new Set(p.links.filter(([h, t]) => /supjav\.com\/(ja\/|ko\/|zh\/)?\d+\.html/.test(h) && flat(t).includes(k)).map(([h]) => h))].slice(0, 3);
    }
    if (!posts.length) { void report(fails.length ? { status: 'error', message: `${fails.join(' / ')} / supjav: 글 없음`.slice(0, 500) } : { status: 'missing' }); return; }
    for (const post of posts) {
      await go(post);
      const names = (await browser.tabs.executeScript(tab.id, { code: '[...document.querySelectorAll(".btn-server")].map(b => b.textContent.trim())' }))[0] || [];
      // VAS가 있으면 맨 먼저, 나머지는 페이지 순서대로, 재생을 눌러야 하는 ST → VOE → FST는 맨 뒤
      for (const i of serverOrder(names)) {
        const from = seen.get(tab.id).length;
        const click = () => browser.tabs.executeScript(tab.id, { code: `document.querySelectorAll(".btn-server")[${i}].click()` });
        if (needsPlay(names[i])) {
          const source = `supjav ${names[i].toUpperCase()}`;
          try {
            await fromPlayer({ tab, click, send, inject, front: fn => withFront(tab, fn), stop: f => send({ t: 'preview-stop' }, f).catch(() => {}), quality: cmd.quality || '720', up, source, post,
              take: async x => {
                await inject(x.frameId);
                const r = await send({ t: 'preview-probe', url: x.url, quality: cmd.quality || '720' }, x.frameId);
                if (!r?.ok) throw new Error(r?.message || '영상 아님');
                await download(x.url, x.frameId, source, post);
              } });
            void report({ status: 'done' }); return;
          } catch (e) { fails.push(`${names[i]}: ${e.message}`); if (e.message === '취소됨' || e.message === '받던 탭이 닫혔습니다.') throw e; }
          continue;
        }
        await click();
        // 재생기가 목록을 여러 개 쓰기도 함(EVS: 앞 목록이 가짜 그림 조각이면 다른 CDN 목록으로 바꿈) → 첫 목록이 잡힌 뒤 8초 더 모음
        let first = -1;
        for (let t = 0; t < 60; t++) {
          await sleep(1000);
          if (seen.get(tab.id).length > from && first < 0) first = t;
          if (first >= 0 && t - first >= 8) break;
        }
        const fresh = seen.get(tab.id).slice(from);
        if (!fresh.length) { fails.push(`${names[i]}: 영상 주소 없음`); continue; }
        // 마지막에 쓴 목록부터, 첫 조각이 실제 영상인 것만 받음
        // 화질 묶음 목록(master)을 먼저(설정 화질을 고름), 그 안에서는 나중에 잡힌 것부터
        const isMaster = v => /master|playlist/i.test(v.url);
        const list = [...fresh.filter(isMaster).reverse(), ...fresh.filter(v => !isMaster(v)).reverse()];
        // VAS만 받기 전에 먼저 재생(재생하면 빨라짐). EVS 등은 재생이 잘 막혀서 바로 받음
        let note = '';
        if (/vas/i.test(names[i])) {
          const pf = list[0];
          try { await inject(pf.frameId); } catch { pf.frameId = 0; await inject(0).catch(() => {}); }
          const played = await playFirst(tab, send, pf.frameId);
          note = played >= 1 ? ` · 재생 ${Math.round(played)}초` : ' · 재생 안 됨';
        }
        let x = null, why = '';
        for (const v of list) {
          try { await inject(v.frameId); } catch { v.frameId = 0; await inject(0).catch(() => {}); }
          const r = await send({ t: 'preview-probe', url: v.url, quality: cmd.quality || '720' }, v.frameId).catch(e => ({ ok: false, message: e.message }));
          if (r?.ok) { x = v; break; }
          why = r?.message || why;
        }
        if (!x) { fails.push(`${names[i]}${note}: ${why || '영상 아님'}`); continue; }
        try { await download(x.url, x.frameId, `supjav ${names[i]}${note}`, post); void report({ status: 'done' }); return; }
        catch (e) { fails.push(`${names[i]}: ${e.message}`); if (e.message === '취소됨') throw e; }
      }
    }
    void report({ status: 'error', message: fails.length ? fails.join(' / ').slice(0, 500) : 'supjav 재생 서버에서 받지 못했습니다.' });
  } catch (e) {
    void report({ status: 'error', message: e.message === '취소됨' ? e.message : [...fails, e.message].join(' / ').slice(0, 500) });
  } finally {
    if (tab) { seen.delete(tab.id); unwatch(tab.id); if (!keep) void browser.tabs.remove(tab.id).catch(() => {}); }
  }
}
