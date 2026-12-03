// fc2db.net 작품 정보 수집 (firefox-extension/docs/fc2db-plan.md)
// 사용자가 연 fc2db 탭이 work/{품번}/ 을 차례로 열고, 이미 뜬 페이지를 읽는다. 사람 인증 화면이면 사용자가 통과할 때까지 기다린다.

export const FC2_KEY = /^\d{6,10}$/;
export const workUrl = code => `https://fc2db.net/work/${code}/`;
export const isFc2dbUrl = url => /^https:\/\/(www\.)?fc2db\.net\//i.test(url || '');
const CHALLENGE = /one moment|just a moment|しばらくお待ちください|잠시만/i;
export const fmtDuration = (v) => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.\d+)?S)?$/i.exec(String(v || '').trim()); if (!m || !(m[1] || m[2] || m[3])) return v || ''; const h = +(m[1] || 0), mi = +(m[2] || 0), s = +(m[3] || 0), p = (n) => String(n).padStart(2, '0'); return h ? `${h}:${p(mi)}:${p(s)}` : `${mi}:${p(s)}` }
const idOf = url => (/\/(?:actress|seller)\/(\d+)/.exec(url || '') || [])[1] || null;

// 페이지(문서)에서 정보 읽기 → { status: 'ok' | 'missing' | 'challenge' | 'unknown', data }
export function parseFc2db(doc) {
  const title = String(doc.title || '');
  if (CHALLENGE.test(title)) return { status: 'challenge' };
  if (doc.body?.classList?.contains('error404') || /ページが見つかりませんでした/.test(title)) return { status: 'missing' };
  let video = null;
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try { const v = JSON.parse(s.textContent); if (v && v['@type'] === 'VideoObject') { video = v; break; } } catch { /* 다른 스크립트 */ }
  }
  const table = {}; let makerDd = null;
  for (const dt of doc.querySelectorAll('dt')) {
    const k = dt.textContent.trim();
    table[k] = (dt.nextElementSibling?.textContent || '').trim().replace(/\s+/g, ' ');
    if (k === '販売元品番') makerDd = dt.nextElementSibling;
  }
  // 販売元品番: 품번과 판매처만(제휴 링크 주소는 저장 안 함)
  const makerCodes = [];
  for (const a of makerDd ? makerDd.querySelectorAll('a') : []) {
    const code = a.textContent.trim(); if (!code) continue;
    const site = (/\(([^)]+)\)/.exec(a.nextElementSibling?.textContent || '') || [])[1]?.trim() || null;
    if (!makerCodes.some(m => m.code === code && m.site === site)) makerCodes.push({ code, site });
  }
  const tags = [...new Set([...doc.querySelectorAll('a[href*="/work-tags/"]')].map(a => a.textContent.trim()).filter(Boolean))];
  if (!video && !table['商品ID']) return { status: 'unknown' };
  const actors = (video?.actor ? [].concat(video.actor) : []).filter(a => a?.name).map(a => ({ name: String(a.name), id: idOf(a.url) }));
  const pub = video?.publisher;
  const data = {
    title: title.replace(/\s*[–-]\s*FC2DB\s*$/, '').trim() || null,
    date: video?.uploadDate || table['販売日'] || null,
    duration: fmtDuration(video?.duration || table['収録時間'] || '') || null,
    mosaic: table['モザイク'] || null,
    seller: pub?.name ? { name: String(pub.name), id: idOf(pub.url) } : (table['作品販売者'] ? { name: table['作品販売者'], id: null } : null),
    actors, makerCodes, tags, v: 2,
    thumb: typeof video?.thumbnailUrl === 'string' && /^https:\/\/img\.fc2db\.net\//.test(video.thumbnailUrl) ? video.thumbnailUrl : null,
  };
  return { status: 'ok', data };
}

// FC2 콘텐츠 마켓 작품 페이지(fc2db에 없을 때). 모자이크·출연자·판매원 품번은 없음. 판매자는 이름만.
export const fc2Url = code => `https://adult.contents.fc2.com/article/${code}/`;
export function parseFc2Page(doc) {
  const title = String(doc.title || '');
  if (CHALLENGE.test(title)) return { status: 'challenge' };
  if (doc.querySelector('.items_notfound_wp, .items_notfound_header')) return { status: 'missing' };
  const meta = p => doc.querySelector(`meta[property="${p}"]`)?.getAttribute('content') || '';
  if (!/\/article\/\d+/.test(meta('og:url'))) return { status: 'challenge' }; // 연령 확인 등 작품 페이지가 아님 → 사용자 통과 대기
  const text = doc.body?.textContent || '';
  const d = /(?:Sale Day|販売日)\s*[:：]\s*(\d{4})\/(\d{2})\/(\d{2})/.exec(text);
  const thumb = meta('og:image');
  return { status: 'ok', data: {
    source: 'fc2',
    title: meta('og:title').replace(/^FC2-PPV-\d+\s*/, '').trim() || null,
    date: d ? `${d[1]}-${d[2]}-${d[3]}` : null,
    duration: (doc.querySelector('.items_article_info')?.textContent || '').trim() || null,
    mosaic: null,
    seller: (n => n ? { name: n, id: null } : null)((doc.querySelector('[data-article-seller-name]')?.textContent || '').trim()),
    actors: [], makerCodes: [],
    tags: [...new Set([...doc.querySelectorAll('[data-tag]')].map(a => a.getAttribute('data-tag').trim()).filter(Boolean))],
    v: 2,
    thumb: /^https:\/\/[\w.-]+\.contents\.fc2\.com\//.test(thumb) ? thumb : null,
  } };
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// 탭 하나로 차례 수집. targets: [{ id, code }]. save(id, fc2) 는 보관함 저장.
// 순서: fc2db → 없으면 FC2 → 둘 다 없으면 보류(hold, 일괄 수집에서 제외·항목 재수집만)
export class Fc2Runner {
  constructor(api, { parse = html => new DOMParser().parseFromString(html, 'text/html'), delay = () => wait(2000 + Math.random() * 2000), solveTimeout = 180000, unknownTimeout = 20000, poll = 2000 } = {}) {
    this.api = api; this.parse = parse; this.delay = delay; this.solveTimeout = solveTimeout; this.unknownTimeout = unknownTimeout; this.poll = poll;
    this.running = false; this.stopRequested = false;
  }
  stop() { if (this.running) this.stopRequested = true; return { stopping: this.running }; }
  async load(tabId, url) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(reject, Object.assign(new Error('페이지가 열리지 않았습니다.'), { name: 'TimeoutError' })), 30000);
      const done = (fn, v) => { clearTimeout(timer); this.api.tabs.onUpdated.removeListener(upd); this.api.tabs.onRemoved.removeListener(rem); fn(v); };
      // 목표 주소의 로딩 완료만 인정(빈 탭·이전 페이지의 완료 신호 무시)
      const upd = (id, ch, tab) => { if (id === tabId && ch.status === 'complete' && String(tab?.url || '').startsWith(url)) done(resolve); };
      const rem = id => { if (id === tabId) done(reject, Object.assign(new Error('수집하던 탭이 닫혔습니다.'), { name: 'TabClosed' })); };
      this.api.tabs.onUpdated.addListener(upd); this.api.tabs.onRemoved.addListener(rem);
      this.api.tabs.update(tabId, { url }).catch(e => done(reject, e));
    });
  }
  async read(tabId, parser) {
    const [page] = await this.api.tabs.executeScript(tabId, { code: 'document.documentElement.outerHTML' });
    return parser(this.parse(page || ''));
  }
  // 한 페이지 열고 읽기(인증 화면이면 통과까지 대기). 결과 status: ok | missing | challenge(시간 초과) | unknown
  async page(tabId, url, parser, onChallenge) {
    await this.load(tabId, url);
    let r = await this.read(tabId, parser).catch(() => ({ status: 'unknown' }));
    // 정체를 모르는 화면(아직 그리는 중 등)은 2초 간격으로 최대 20초 다시 읽음
    for (const until = Date.now() + this.unknownTimeout; r.status === 'unknown' && Date.now() < until && !this.stopRequested;) { await wait(this.poll); r = await this.read(tabId, parser).catch(() => ({ status: 'unknown' })); }
    if (r.status !== 'challenge') return r;
    onChallenge();
    const until = Date.now() + this.solveTimeout;
    while (r.status === 'challenge' && Date.now() < until && !this.stopRequested) { await wait(this.poll); r = await this.read(tabId, parser).catch(() => ({ status: 'challenge' })); }
    return r;
  }
  // 작품 하나: fc2db → FC2 → 보류. 반환 { status: 'ok'|'fc2'|'hold'|'challenge'|'unknown', data }
  async fetchOne(tabId, code, onChallenge = () => {}) {
    const a = await this.page(tabId, workUrl(code), parseFc2db, onChallenge);
    if (a.status === 'ok') {
      // fc2db에 태그나 제목이 없으면 FC2 페이지로 빈 칸(태그·제목·판매일·수록 시간·판매자·썸네일)만 채움. FC2 실패면 fc2db 정보 그대로
      if (a.data.tags?.length && a.data.title) return { status: 'ok', data: a.data };
      const c = await this.page(tabId, fc2Url(code), parseFc2Page, onChallenge).catch(() => ({ status: 'unknown' }));
      if (c.status !== 'ok') return { status: 'ok', data: a.data };
      const d = { ...a.data };
      for (const k of ['tags', 'title', 'date', 'duration', 'seller', 'thumb']) if (!(Array.isArray(d[k]) ? d[k].length : d[k]) && c.data[k] && (!Array.isArray(c.data[k]) || c.data[k].length)) { d[k] = c.data[k]; d.filledFrom = 'fc2'; }
      return { status: 'ok', data: d };
    }
    if (a.status !== 'missing') return { status: a.status };
    const b = await this.page(tabId, fc2Url(code), parseFc2Page, onChallenge);
    if (b.status === 'ok') return { status: 'fc2', data: b.data };
    if (b.status === 'missing') return { status: 'hold', data: { hold: true } };
    return { status: b.status };
  }
  async run({ tabId, targets, save, onProgress = () => {}, onChallenge = () => {} }) {
    if (this.running) throw new Error('이미 FC2 정보를 수집 중입니다.');
    this.running = true; this.stopRequested = false;
    let ok = 0, fc2 = 0, hold = 0, failed = 0, reason = 'end', i = 0;
    try {
      for (; i < targets.length; i++) {
        if (this.stopRequested) { reason = 'stopped'; break; }
        if (i > 0) await this.delay();
        if (this.stopRequested) { reason = 'stopped'; break; }
        const t = targets[i];
        onProgress({ done: i, total: targets.length, code: t.code, ok, fc2, hold });
        let r;
        try { r = await this.fetchOne(tabId, t.code, onChallenge); }
        catch (e) { if (e?.name === 'TabClosed') { reason = 'tab-closed'; break; } failed++; continue; }
        if (r.status === 'challenge') { reason = this.stopRequested ? 'stopped' : 'challenge'; break; }
        if (r.data) await save(t.id, { ...r.data, checkedAt: Date.now() });
        if (r.status === 'ok') ok++; else if (r.status === 'fc2') fc2++; else if (r.status === 'hold') hold++; else failed++;
      }
      return { ok, fc2, hold, failed, processed: Math.min(i, targets.length), total: targets.length, reason, at: Date.now() };
    } finally { this.running = false; this.stopRequested = false; }
  }
}

// javten.com(MetaTube FC2HUB와 같은 사이트): search?kw=품번 → /video/{번호}/id{품번}/… 로 넘어감. 작품 정보는 JSON-LD(Movie)
export const javtenSearchUrl = code => `https://javten.com/search?kw=${code}`;
const names = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(typeof x === 'object' ? x?.name || '' : x).trim()).filter(Boolean);
export function parseJavten(doc, url, code) {
  if (CHALLENGE.test(String(doc.title || ''))) return { status: 'challenge' };
  if (!new RegExp(`/video/[0-9]+/id${code}(/|$)`).test(String(url || ''))) return { status: 'missing' };
  let m = null;
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try { const j = JSON.parse(s.textContent); for (const v of Array.isArray(j) ? j : [j]) if (v?.['@type'] === 'Movie') m = v; } catch { /* 다른 스크립트 */ }
  }
  if (!m) return { status: 'unknown' };
  const img = typeof m.image === 'object' ? m.image?.url : m.image;
  const thumb = img || doc.querySelector('a[data-fancybox="gallery"]')?.href || null;
  const seller = names(m.director)[0];
  return { status: 'ok', data: {
    title: String(m.name || '').trim() || null, date: String(m.datePublished || '').slice(0, 10) || null, duration: fmtDuration(m.duration) || null,
    seller: seller ? { name: seller, id: null } : null, actors: names(m.actor).map(name => ({ name, id: null })), tags: [...new Set(names(m.genre))],
    thumb: /^https:\/\//.test(thumb || '') ? thumb : null,
  } };
}
