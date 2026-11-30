// fc2db.net 작품 정보 수집 (firefox-extension/docs/fc2db-plan.md)
// 사용자가 연 fc2db 탭이 work/{품번}/ 을 차례로 열고, 이미 뜬 페이지를 읽는다. 사람 인증 화면이면 사용자가 통과할 때까지 기다린다.

export const FC2_KEY = /^\d{6,10}$/;
export const workUrl = code => `https://fc2db.net/work/${code}/`;
export const isFc2dbUrl = url => /^https:\/\/(www\.)?fc2db\.net\//i.test(url || '');
const CHALLENGE = /one moment|just a moment|しばらくお待ちください|잠시만/i;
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
    duration: video?.duration || table['収録時間'] || null,
    mosaic: table['モザイク'] || null,
    seller: pub?.name ? { name: String(pub.name), id: idOf(pub.url) } : (table['作品販売者'] ? { name: table['作品販売者'], id: null } : null),
    actors, makerCodes, tags, v: 2,
    thumb: typeof video?.thumbnailUrl === 'string' && /^https:\/\/img\.fc2db\.net\//.test(video.thumbnailUrl) ? video.thumbnailUrl : null,
  };
  return { status: 'ok', data };
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// 탭 하나로 차례 수집. targets: [{ id, code }]. save(id, fc2) 는 보관함 저장.
export class Fc2Runner {
  constructor(api, { parse = html => new DOMParser().parseFromString(html, 'text/html'), delay = () => wait(2000 + Math.random() * 2000), solveTimeout = 180000, poll = 2000 } = {}) {
    this.api = api; this.parse = parse; this.delay = delay; this.solveTimeout = solveTimeout; this.poll = poll;
    this.running = false; this.stopRequested = false;
  }
  stop() { if (this.running) this.stopRequested = true; return { stopping: this.running }; }
  async load(tabId, url) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(reject, Object.assign(new Error('페이지가 열리지 않았습니다.'), { name: 'TimeoutError' })), 30000);
      const done = (fn, v) => { clearTimeout(timer); this.api.tabs.onUpdated.removeListener(upd); this.api.tabs.onRemoved.removeListener(rem); fn(v); };
      const upd = (id, ch) => { if (id === tabId && ch.status === 'complete') done(resolve); };
      const rem = id => { if (id === tabId) done(reject, Object.assign(new Error('수집하던 탭이 닫혔습니다.'), { name: 'TabClosed' })); };
      this.api.tabs.onUpdated.addListener(upd); this.api.tabs.onRemoved.addListener(rem);
      this.api.tabs.update(tabId, { url }).catch(e => done(reject, e));
    });
  }
  async read(tabId) {
    const [page] = await this.api.tabs.executeScript(tabId, { code: 'document.documentElement.outerHTML' });
    return parseFc2db(this.parse(page || ''));
  }
  async run({ tabId, targets, save, onProgress = () => {}, onChallenge = () => {} }) {
    if (this.running) throw new Error('이미 FC2 정보를 수집 중입니다.');
    this.running = true; this.stopRequested = false;
    let ok = 0, missing = 0, failed = 0, reason = 'end', i = 0;
    try {
      for (; i < targets.length; i++) {
        if (this.stopRequested) { reason = 'stopped'; break; }
        if (i > 0) await this.delay();
        if (this.stopRequested) { reason = 'stopped'; break; }
        const t = targets[i];
        onProgress({ done: i, total: targets.length, code: t.code, ok, missing });
        try { await this.load(tabId, workUrl(t.code)); }
        catch (e) { if (e?.name === 'TabClosed') { reason = 'tab-closed'; break; } failed++; continue; }
        let r = await this.read(tabId).catch(() => ({ status: 'unknown' }));
        if (r.status === 'challenge') {
          onChallenge();
          const until = Date.now() + this.solveTimeout;
          while (r.status === 'challenge' && Date.now() < until && !this.stopRequested) { await wait(this.poll); r = await this.read(tabId).catch(() => ({ status: 'challenge' })); }
          if (r.status === 'challenge') { reason = this.stopRequested ? 'stopped' : 'challenge'; break; }
        }
        const at = Date.now();
        if (r.status === 'ok') { await save(t.id, { ...r.data, checkedAt: at }); ok++; }
        else if (r.status === 'missing') { await save(t.id, { missing: true, checkedAt: at }); missing++; }
        else failed++;
      }
      return { ok, missing, failed, processed: Math.min(i, targets.length), total: targets.length, reason, at: Date.now() };
    } finally { this.running = false; this.stopRequested = false; }
  }
}
