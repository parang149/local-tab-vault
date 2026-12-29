// supjav의 ST·VOE·FST 받기: 재생을 눌러야 주소가 나오는 서버들(docs/preview-plan.md)
// ST = MP4 하나를 8MB씩 끊어서, VOE = fMP4 조각(영상·소리 따로, 서버가 합침), 보통 HLS면 기존 받기(take)로
const MB = 1048576, PART = 8 * MB;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LAST = [/^st$/i, /^voe$/i, /^fst$/i];
/** 재생을 눌러 줘야 하는 서버인지 */
export const needsPlay = name => LAST.some(re => re.test(String(name).trim()));
/** 재생 서버를 시도할 순서(번호): VAS 먼저, 나머지는 페이지 순서대로, 끝에 ST → VOE → FST */
const rank = n => { n = String(n).trim(); if (/vas/i.test(n)) return 0; const i = LAST.findIndex(re => re.test(n)); return i < 0 ? 1 : 2 + i; };
export const serverOrder = names => names.map((_, i) => i).sort((a, b) => rank(names[a]) - rank(names[b]) || a - b);

// 받는 탭마다: 재생기 칸(supremejav와 그 안쪽)과 거기서 나온 영상 주소. 옆 광고 칸의 것은 안 잡음
const tabs = new Map();
export const watch = id => tabs.set(id, { frames: new Set(), list: [], guard: false });
export const unwatch = id => tabs.delete(id);
const add = (d, type) => { const s = tabs.get(d.tabId); if (s?.frames.has(d.frameId) && !s.list.some(x => x.url === d.url)) s.list.push({ url: d.url, frameId: d.frameId, type }); };
browser.webRequest.onBeforeRequest.addListener(d => {
  const s = tabs.get(d.tabId); if (!s) return;
  const u = new URL(d.url);
  if (d.type === 'sub_frame' && (/(^|\.)supremejav\.com$/.test(u.hostname) || s.frames.has(d.parentFrameId))) s.frames.add(d.frameId);
  if (/\.m3u8$/i.test(u.pathname)) add(d, 'hls'); else if (/\.mp4$/i.test(u.pathname) && d.type === 'media') add(d, 'mp4');
}, { urls: ['<all_urls>'] });
// 주소에 m3u8·mp4가 없어도 응답 종류로 알아냄
browser.webRequest.onHeadersReceived.addListener(d => {
  if (!tabs.has(d.tabId) || d.statusCode >= 300) return;
  const type = (d.responseHeaders || []).find(h => h.name.toLowerCase() === 'content-type')?.value || '';
  if (/mpegurl/i.test(type)) add(d, 'hls'); else if (/^video\/mp4/i.test(type) && d.type === 'media') add(d, 'mp4');
}, { urls: ['<all_urls>'] }, ['responseHeaders']);
// 재생을 누르는 동안 받는 탭이 연 새 탭(광고)은 닫음
browser.tabs.onCreated.addListener(t => { if (tabs.get(t.openerTabId)?.guard) void browser.tabs.remove(t.id).catch(() => {}); });

/** c: { tab, click, send, inject, front, quality, up, extra, source, post, take, measure } — measure가 있으면 화질만 알려 주고 끝. 받으면 끝, 못 받으면 이유를 던짐 */
export async function fromPlayer(c) {
  const s = tabs.get(c.tab.id), tried = new Set(); let why = '', info = [];
  const poke = async click => {
    const out = [];
    for (const f of s.frames) {
      const r = await Promise.race([c.inject(f).then(() => c.send({ t: 'preview-poke', click }, f)), sleep(5000)]).catch(() => null);
      if (r) out.push(r);
    }
    if (out.length) info = out;
  };
  s.list = []; s.guard = true;
  try {
    await c.click();
    for (let t = 1; t <= 45; t++) {
      await sleep(1000);
      if (!s.list.length && t % 5 === 0) await poke(t >= 10);
      // 뒤에 있는 탭이라 재생이 막힌 것일 수 있음 → 잠깐 앞으로
      if (!s.list.length && t === 20) await c.front(async () => { for (let n = 0; n < 8 && !s.list.length; n++) { if (n % 4 === 0) await poke(true); await sleep(1000); } });
      if (!s.list.some(x => !tried.has(x))) continue;
      await sleep(3000); // 목록이 더 잡히는지 잠깐 더 봄
      // 화질 묶음(master)이 있으면 그것만: 낱개 목록은 영상만 있고 소리가 없을 수 있음
      const hls = s.list.filter(x => x.type === 'hls').reverse(), master = hls.filter(x => /master|playlist/i.test(x.url));
      for (const x of [...(master.length ? master : hls), ...s.list.filter(x => x.type === 'mp4').reverse()].filter(x => !tried.has(x))) {
        try { if (c.measure) return c.measure(await height(c, x)); await (x.type === 'mp4' ? saveMp4(c, x) : saveHls(c, x)); return; }
        catch (e) { if (e.message === '취소됨' || e.old) throw e; why = e.message; }
      }
      for (const x of s.list) tried.add(x);
    }
  } finally { s.guard = false; }
  throw Error(why || `영상 주소 없음${info.length ? `(${info.join(' | ').slice(0, 160)})` : ''}`);
}

// 확장 배경에서 먼저, 안 되면 재생기 칸에서
async function grab(c, frameId, url, range, ms = 40000) {
  let why;
  try {
    const r = await fetch(url, { cache: 'no-store', headers: range ? { Range: range } : {}, signal: AbortSignal.timeout(ms) });
    if (r.ok && (!range || r.status === 206)) return { b: new Uint8Array(await r.arrayBuffer()), total: +(r.headers.get('content-range') || '').split('/')[1] || 0 };
    why = 'HTTP ' + r.status; void r.body?.cancel().catch(() => {});
  } catch (e) { why = e.message; }
  const r = await c.send({ t: 'preview-grab', url, range }, frameId).catch(() => null);
  if (r?.b) return r;
  throw Error(why);
}
const text = async (c, x, url) => { const t = new TextDecoder().decode((await grab(c, x.frameId, url)).b).trim(); if (!t.startsWith('#EXTM3U')) throw Error('재생 목록 아님'); return t; };
const box = b => String.fromCharCode(...b.slice(4, 8));

// 차례로 받아 차례로 올림. 받기는 n개까지 미리 시작
async function upload(c, x, jobs, n, start) {
  const post = async (path, body, json) => {
    const r = await fetch(c.up + path, { method: 'POST', headers: json ? { 'content-type': 'application/json' } : {}, body: json ? JSON.stringify(body) : body });
    if (r.status === 410) throw Error('취소됨');
    if (!r.ok) throw Error(`서버 HTTP ${r.status}`);
    return r;
  };
  const r = await post('/start', { ...c.extra, ...start, source: c.source, url: c.post, total: jobs.length }, true);
  if (r.status !== 200) throw Object.assign(Error('서버를 0.8.35 이상으로 업데이트해야 받을 수 있습니다.'), { old: true });
  const get = async (j, k) => {
    for (let t = 1; ; t++) {
      try {
        const { b } = await grab(c, x.frameId, j.url, j.range, 120000);
        if (j.size ? b.length !== j.size : !['ftyp', 'styp', 'moof', 'sidx', 'emsg', 'prft'].includes(box(b))) throw Error(`영상 아님 ${b.length}B`);
        return b;
      } catch (e) { if (t >= 6) throw Error(`조각 ${k}: ${e.message}`); await sleep(1000 * t); }
    }
  };
  const q = []; let i = 0;
  const fill = () => { while (q.length < n && i < jobs.length) { const p = get(jobs[i], i); p.catch(() => {}); q.push(p); i++; } };
  for (let k = 0; k < jobs.length; k++) { fill(); const b = await q.shift(); fill(); await post(`/chunk?seq=${k}${jobs[k].audio ? '&track=a' : ''}`, b); }
  await post('/finish', {}, true);
}

async function checkMp4(c, x) {
  const { b, total } = await grab(c, x.frameId, x.url, 'bytes=0-1023');
  if (box(b) !== 'ftyp') throw Error('영상 아님');
  if (!total) throw Error('전체 크기를 알 수 없음');
  if (total < 15 * MB) throw Error('너무 작음(광고로 보임)');
  return total;
}
async function saveMp4(c, x) {
  const total = await checkMp4(c, x);
  const jobs = []; for (let a = 0; a < total; a += PART) { const e = Math.min(a + PART, total) - 1; jobs.push({ url: x.url, range: `bytes=${a}-${e}`, size: e - a + 1 }); }
  await c.stop(x.frameId);
  await upload(c, x, jobs, 1, { format: 'mp4', quality: '' }); // 2개씩 받아도 빨라지지 않음(시험)
}

/** 재생 목록 → 조각 주소(시작 조각이 맨 앞) */
export function fmp4Jobs(t, base, audio) {
  const lines = t.split('\n').map(l => l.trim()), maps = [...new Set(lines.filter(l => l.startsWith('#EXT-X-MAP:')))];
  const uri = maps[0]?.match(/URI="([^"]+)"/)?.[1], segs = lines.filter(l => l && !l.startsWith('#'));
  if (/^#EXT-X-KEY:(?!METHOD=NONE)/m.test(t)) throw Error('암호화된 영상');
  if (maps.length !== 1 || !uri || /BYTERANGE/.test(t)) throw Error('모르는 조각 형식');
  if (!segs.length || !lines.includes('#EXT-X-ENDLIST')) throw Error('불완전한 목록');
  return [uri, ...segs].map(u => ({ url: new URL(u, base).href, audio }));
}
/** 화질 묶음에서 고른 화질과 그 소리 목록 */
export function pickVariant(t, base, quality) {
  const vs = [...t.matchAll(/#EXT-X-STREAM-INF:([^\n]*)\n([^\n]+)/g)].map(m => ({ h: +(m[1].match(/RESOLUTION=\d+x(\d+)/)?.[1] || 0), group: m[1].match(/AUDIO="([^"]+)"/)?.[1], url: new URL(m[2].trim(), base).href })).sort((a, b) => b.h - a.h);
  if (!vs.length) return null;
  const v = quality === 'src' ? vs[0] : (vs.find(v => v.h === +quality) || vs.find(v => v.h < +quality) || vs[vs.length - 1]);
  const media = t.split('\n').filter(l => v.group && /^#EXT-X-MEDIA:.*TYPE=AUDIO/.test(l) && l.includes(`GROUP-ID="${v.group}"`));
  const uri = (media.find(l => /DEFAULT=YES/.test(l)) || media[0])?.match(/URI="([^"]+)"/)?.[1];
  return { ...v, audio: uri ? new URL(uri, base).href : null };
}
const long = t => [...t.matchAll(/#EXTINF:([\d.]+)/g)].reduce((a, m) => a + +m[1], 0);
/** 받지 않고 화질만: 묶음 목록에 적힌 것, 없으면 재생기가 읽은 영상 높이 */
async function height(c, x) {
  if (x.type === 'mp4') await checkMp4(c, x);
  else {
    let t = await text(c, x, x.url); const v = pickVariant(t, x.url, 'src');
    if (v) t = await text(c, x, v.url);
    if (long(t) < 180) throw Error('너무 짧음(광고로 보임)');
    if (v?.h) return v.h;
  }
  await c.inject(x.frameId);
  return (await c.send({ t: 'preview-height' }, x.frameId).catch(() => null))?.h || 0;
}
async function saveHls(c, x) {
  let t = await text(c, x, x.url), url = x.url;
  const v = pickVariant(t, x.url, c.quality);
  if (v) { url = v.url; t = await text(c, x, url); }
  const duration = long(t);
  if (duration < 180) throw Error('너무 짧음(광고로 보임)');
  if (!/#EXT-X-MAP:/.test(t)) return c.take(x);
  if (!v) throw Error('소리 목록을 찾지 못함');
  const jobs = fmp4Jobs(t, url, false);
  if (v.audio) jobs.push(...fmp4Jobs(await text(c, x, v.audio), v.audio, true));
  await c.stop(x.frameId);
  await upload(c, x, jobs, 2, { format: 'fmp4', quality: v.h ? v.h + 'p' : '', duration });
}
