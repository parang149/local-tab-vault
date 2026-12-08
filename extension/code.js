// 품번 규칙: AHK(FC@nyaa.ahk) ExtractByTitle에서 시작, docs/av-meta-plan.md로 넓힘(구분자·자릿수 통일, caribPR·Tokyo-Hot·일반 품번). 제목만 본다.
// 확장 보관함·nyaa 연동(단축키 추출·열람 기록)이 모두 이 함수만 쓴다.
// 규칙 문서: hitomi-web/fc-nyaa/docs/query-normalization.md, 계획: code-db-plan.md

// 사이트 별칭(이름 어디에 있든, 대소문자·공백·-·_·. 무시). 순서 중요: caribpr를 carib보다 먼저.
// 같은 표가 hitomi-web backend/src/fc2files.rs(code_of)와 frontend/src/code.ts에 있음 — 고치면 함께.
const SITES = [
  ['CARIBPR', ['caribbeancompr', 'caribbeanpr', 'caribpr', 'カリビアンコムプレミアム']],
  ['1PON', ['1pondo', '1pon', '一本道']],
  ['10MU', ['10musume', '10mu', '天然むすめ']],
  ['PACO', ['pacopacomama', 'paco', 'パコパコママ']],
  ['CARIB', ['caribbeancom', 'caribbean', 'carib', 'カリビアンコム']],
  ['HEYZO', ['heyzo']],
  ['HEYDOUGA', ['heydouga', 'hey動画', 'ヘイ動画']],
  ['H4610', ['h4610', 'エッチな4610']],
  ['H0930', ['h0930', 'エッチな0930']],
  ['C0930', ['c0930', '人妻斬り']],
  ['TH', ['tokyohot', '東京熱']],
  ['FC2', ['fc2']],
];
// 일반 품번으로 보지 않을 글자(화질·코덱·편 번호 등)
const NOT_LABEL = new Set(['hd', 'fhd', 'uhd', 'sd', 'mp', 'avc', 'hevc', 'aac', 'ac', 'dts', 'vol', 'part', 'cd', 'disc', 'ep', 'no', 'sp', 'ver', 'av', 'jav', 'cc', 'ch', 'x', 'h', 'p', 'fps', 'bit', 'web', 'dl', 'top', 'best']);
const pad = (n, w) => n.padStart(w, '0');

// 품번 규칙(docs/av-meta-plan.md). 사이트 별칭 + 번호를 정식 모양으로.
// opts.general: 별칭 없을 때 일반 품번(ABC-123) 허용, opts.looseFc2: 이름 앞 6~10자리 숫자를 FC2로(서버 파일 스캔용)
export function extractCode(title = '', opts = {}) {
  // 사이트 주소(xxx.com, xxx.com@) 지우기
  const s = String(title).replace(/[\w.]+\.(?:com|net|org|cc|tv|me|xyz|info|top|fun|vip|jp|cn)@?/gi, ' ');
  const flat = s.toLowerCase().replace(/[\s_.\-]/g, '');
  let site = SITES.find(([, names]) => names.some(n => flat.includes(n)))?.[0];
  // Heydouga 줄임 'hey-4080-2146'(docs/heydouga-plan.md)
  if (!site && /(?:^|[^a-z])hey[\s_-]+\d{4}[\s_-]*\d{3,6}/i.test(s)) site = 'HEYDOUGA';
  let m;
  if (site === 'FC2') {
    const at = s.toLowerCase().indexOf('fc2');
    return (m = s.slice(at).match(/(?<!\d)\d{6,10}(?!\d)/)) ? m[0] : null;
  }
  if (site === 'H4610' || site === 'H0930' || site === 'C0930') return (m = s.match(/(?:h4610|h0930|c0930|エッチな4610|エッチな0930|人妻斬り)[\s_\-\]]*([a-z]{2,12}\d{3,8})(?!\d)/i)) ? `${site}-${m[1].toLowerCase()}` : null;
  if (site === 'HEYDOUGA') return (m = s.match(/(?:heydouga|hey動画|ヘイ動画|hey)[\s_-]*(\d{4})[\s_-]*(?:ppv[\s_-]*)?(\d{3,6})(?!\d)/i)) ? `HEYDOUGA ${m[1]}-${m[2]}` : null;
  if (site === 'HEYZO') return (m = s.match(/heyzo[\s_-]*(\d{3,4})(?!\d)/i)) ? `HEYZO ${pad(m[1], 4)}` : null;
  if (site === 'TH') {
    const t = s.replace(/tokyo[\s_-]*hot|東京熱/gi, ' ');
    return (m = t.match(/(?<![a-z0-9])([a-z]{1,16})[-_]?(\d{1,5})(?!\d)/i)) ? `${m[1].toLowerCase()}${m[2].length <= 2 ? m[2].padStart(4, '0') : m[2]}` : null;
  }
  if (site) {
    if (!(m = s.match(/(?<!\d)(\d{6})[_\- ](\d{2,4})(?!\d)/) || (site === '10MU' ? s.match(/(?<!\d)(\d{6})(\d{2})(?!\d)/) : null))) return null;
    const [d, n] = [m[1], m[2]];
    if (site === '10MU') return `${d}_${pad(n, 2)}-10MU`;
    if (site === 'CARIB') return `${d}-${pad(n, 3)}-CARIB`;
    return `${d}_${pad(n, 3)}-${site}`;
  }
  if (opts.looseFc2 && (m = s.trim().match(/^(\d{6,10})(?=$|[\s_.([\-　])/)) && !(m[1].length === 8 && /^(19|20)/.test(m[1])) && !/^\d{6}[_\- ]\d{2,4}(?!\d)/.test(s.trim())) return m[1];
  if (opts.general) {
    // 숫자 3자리 + 영문 아마추어 품번(300NTK-098)
    if ((m = s.match(/(?<![a-z0-9])(\d{3})([a-z]{2,6})-(\d{3,5})(?!\d)/i))) return `${m[1]}${m[2].toUpperCase()}-${m[3]}`;
    for (const g of s.matchAll(/(?<![a-z0-9])([a-z]{2,6})[-_ ]?(\d{3,5})(?![0-9])/gi)) {
      if (!NOT_LABEL.has(g[1].toLowerCase())) return `${g[1].toUpperCase()}-${g[2]}`;
    }
    // 긴 영문 + 숫자 4~5자리 무수정 품번(shirotsuma0023, crazyasia00452)
    if ((m = s.match(/(?<![a-z0-9])([a-z]{7,16})[-_]?(\d{4,5})(?!\d)/i)) && !/^(uncensored|episode|chapter|version|session)$/i.test(m[1])) return `${m[1].toLowerCase()}${m[2]}`;
    // Tokyo-Hot n·k 시리즈(n0925)
    if ((m = s.match(/(?<![a-z0-9])([nk])(\d{4})(?!\d)/i))) return `${m[1].toLowerCase()}${m[2]}`;
  }
  return null;
}

// nyaa normalize_query와 같음: 대문자 + '-' 제거
export const codeKey = code => (code ? String(code).toUpperCase().replaceAll('-', '') : null);

// 항목에 code·codeKey를 채운다 (직접 입력한 codeManual이 있으면 그것을 우선). 바뀌었으면 true.
// 태그 칸 하나(docs/tags-unify-plan.md, 서버 vault unify_tags와 같은 규칙): 예전 fc2.tags(+from.tags)·meta.genres·출처 없는 태그 → tags + tagFrom, supjav 표시 뺌, tagsHidden은 안 넣음
export function unifyTags(m) {
  const arr = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  const tags = arr(m.tags), from = m.tagFrom && typeof m.tagFrom === 'object' ? m.tagFrom : {};
  const f = m.fc2 && typeof m.fc2 === 'object' ? m.fc2 : null, x = m.meta && typeof m.meta === 'object' ? m.meta : null;
  const old = (f && ('tags' in f || f.from?.tags)) || (x && 'genres' in x);
  if (!old && !tags.some(t => t.toLowerCase() === 'supjav' || !Object.hasOwn(from, t))) return false;
  const hidden = arr(m.tagsHidden).map(t => t.trim().toLowerCase()), out = [];
  const add = (name, src) => {
    const n = String(name).trim(); if (!n || n.toLowerCase() === 'supjav' || hidden.includes(n.toLowerCase())) return;
    let e = out.find(o => o.n.toLowerCase() === n.toLowerCase()); if (!e) out.push(e = { n, s: [] });
    if (!e.s.includes(src)) e.s.push(src);
  };
  for (const t of tags) { const s = arr(from[t]); if (s.length) s.forEach(v => add(t, v)); else add(t, 'manual'); }
  if (f) {
    const ed = arr(f.edited).includes('tags'), base = f.source || 'fc2db', ft = f.from?.tags || {};
    for (const t of arr(f.tags)) { const s = arr(ft[t]); if (ed) add(t, 'manual'); else if (s.length) s.forEach(v => add(t, v)); else add(t, base); }
    delete f.tags; if (f.from) { delete f.from.tags; if (!Object.keys(f.from).length) delete f.from; }
    if (Array.isArray(f.edited)) f.edited = f.edited.filter(v => v !== 'tags');
  }
  if (x) {
    const src = arr(x.edited).includes('genres') ? 'manual' : x.provider ? `metatube:${x.provider}` : 'metatube';
    for (const g of arr(x.genres)) add(g, src);
    delete x.genres; if (Array.isArray(x.edited)) x.edited = x.edited.filter(v => v !== 'genres');
  }
  m.tags = out.map(o => o.n); m.tagFrom = Object.fromEntries(out.map(o => [o.n, o.s]));
  return true;
}

// 제목 칸 하나(서버 vault unify_title과 같은 규칙): title = 작품 제목(titleFrom 출처), 페이지 제목 = urlTitles{주소: 제목}.
// 출처 없는 title(탭 제목 등)은 주소 있으면 그 주소 제목으로, 주소 없고 품번이면 버림, 그 밖은 직접 넣음. fc2.title·meta.title은 옮기고 지움
export const urlTitleOf = i => { const u = i?.urlTitles; return u && typeof u === 'object' ? (u[i.url] || Object.values(u)[0] || '') : ''; };
export const titleOf = i => String(i?.title || '').trim() || urlTitleOf(i);
export function unifyTitle(m) {
  if (!m || typeof m !== 'object') return false;
  const before = JSON.stringify([m.title, m.titleFrom, m.urlTitles, m.fc2?.title, m.meta?.title]);
  const ut = m.urlTitles && typeof m.urlTitles === 'object' ? { ...m.urlTitles } : {};
  let t = String(m.title || '').replace(/^[\s\u{1F4A4}]+/u, '').trim(), from = m.titleFrom || '';
  if (t && !from) {
    if (m.url) { if (!ut[m.url]) ut[m.url] = t; t = ''; }
    else if (t === m.code || t === m.codeKey || [m.fc2?.title, m.meta?.title].some(s => s && t.endsWith(String(s).trim())) || (m.code && t.toLowerCase().includes(String(m.code).toLowerCase()))) t = ''; // 자동으로 만든 옛 제목
    else from = 'manual';
  }
  for (const k of ['fc2', 'meta']) {
    const o = m[k]; if (!o || typeof o !== 'object' || !('title' in o)) continue;
    const s = String(o.title || '').trim(); delete o.title;
    const manual = Array.isArray(o.edited) && o.edited.includes('title');
    if (Array.isArray(o.edited)) o.edited = o.edited.filter(v => v !== 'title');
    if (!s) continue;
    if (manual) { t = s; from = 'manual'; continue; }
    if (from === 'manual' || (k === 'meta' && from && !from.startsWith('metatube'))) continue;
    t = s; from = k === 'fc2' ? (o.source || 'fc2db') : 'metatube:' + (o.provider || '');
  }
  m.title = t;
  if (t && from) m.titleFrom = from; else delete m.titleFrom;
  if (Object.keys(ut).length) m.urlTitles = ut; else delete m.urlTitles;
  return JSON.stringify([m.title, m.titleFrom, m.urlTitles, m.fc2?.title, m.meta?.title]) !== before;
}

export function applyCode(item) {
  if (!item || typeof item !== 'object') return false;
  // 탭 잠자기 확장이 제목 앞에 붙이는 💤 떼기
  let slept = false;
  if (typeof item.title === 'string' && /^\s*\u{1F4A4}/u.test(item.title)) { item.title = item.title.replace(/^[\s\u{1F4A4}]+/u, ''); slept = true; }
  // 기록 전용(nyaa에서만 접한 품번)은 제목이 품번 그대로라 다시 계산하지 않고 서버가 준 품번 유지
  if (item.recordOnly && item.codeKey) return slept;
  const manual = typeof item.codeManual === 'string' && item.codeManual.trim() ? item.codeManual.trim() : null;
  // 일반 품번(ABC-123)은 엉뚱한 페이지끼리 합쳐지지 않게 supjav 항목만
  const code = manual || extractCode(urlTitleOf(item) || item.title, { general: /supjav\.com/.test(item.url || '') });
  if (!code && item.code) return slept; // 페이지 제목이 없어 못 뽑으면(작품 제목만 있음) 지금 품번 유지
  const key = codeKey(code);
  if (item.code === code && item.codeKey === key) return slept;
  item.code = code; item.codeKey = key;
  return true;
}
