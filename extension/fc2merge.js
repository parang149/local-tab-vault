// FC2 정보 출처별 합치기(서버 metatube.rs merge_fc2와 같은 규칙): 출연자·태그 합침, 판매자 첫 출처 대표·다른 이름 sellerAlt,
// from.{actors,tags,seller}.{이름}=[출처…], 그 밖 칸은 새 값 있으면 새 값, 직접 고친 칸(edited)은 그대로,
// thumbs.{출처}=썸네일 주소(편집에서 고르기). fill=true(FC2HUB)면 빈 칸만 채우고 판매자 대표·출처 표시는 기존 유지
const empty = v => v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && 'name' in v && !String(v.name || '').trim());
const nameOf = v => String(typeof v === 'string' ? v : v?.name || '').trim();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const union = lists => { const out = []; for (const l of lists) for (const v of Array.isArray(l) ? l : []) { const n = nameOf(v); if (n && !out.some(o => same(nameOf(o), n))) out.push(v); } return out; };
export function mergeFc2(old, parts, { fill = false } = {}) {
  const base = old && !old.hold && !old.missing ? old : {};
  const d = { ...base }; const ed = k => (base.edited || []).includes(k);
  for (const k of ['date', 'duration', 'mosaic', 'thumb', 'makerCodes']) { if (ed(k) || (fill && !empty(base[k]))) continue; const v = parts.map(([, p]) => p[k]).find(v => !empty(v)); if (v !== undefined) d[k] = v; }
  const from = JSON.parse(JSON.stringify(base.from || {}));
  const mark = (f, name, src) => { const m = from[f] ||= {}; const key = Object.keys(m).find(k => same(k, name)) || name; m[key] = [...new Set([...(m[key] || []), src])]; };
  for (const k of ['actors']) {
    for (const [src, p] of parts) for (const v of p[k] || []) { const n = nameOf(v); if (n) mark(k, n, src); }
    if (!ed(k)) d[k] = union([base[k], ...parts.map(([, p]) => p[k])]);
  }
  for (const [src, p] of parts) { const n = nameOf(p.seller); if (n) mark('seller', n, src); }
  if (!ed('seller')) {
    const ps = parts.map(([, p]) => p.seller).filter(v => !empty(v)), bs = empty(base.seller) ? [] : [base.seller];
    const sellers = fill ? [...bs, ...ps] : [...ps, ...bs];
    if (sellers.length) { d.seller = sellers[0]; const alt = union([sellers, base.sellerAlt]).filter(s => !same(nameOf(s), nameOf(sellers[0]))); if (alt.length) d.sellerAlt = alt; else delete d.sellerAlt; }
  }
  d.from = from;
  // 출연자 번호를 출처별로(서버 actorIds와 같은 규칙, 기존 값 유지, 이름 대소문자 무시)
  const ids = JSON.parse(JSON.stringify(base.actorIds || {}));
  for (const [src, p] of parts) for (const v of p.actors || []) { const n = nameOf(v), id = v && typeof v === 'object' && v.id != null ? String(v.id).trim() : ''; if (!n || !id) continue; const key = Object.keys(ids).find(k => same(k, n)) || n; (ids[key] ||= {})[src] = id; }
  if (Object.keys(ids).length) d.actorIds = ids;
  const thumbs = { ...(base.thumbs || {}) }; if (!ed('thumb') && typeof base.thumb === 'string' && base.thumb && base.source && !Object.values(thumbs).includes(base.thumb)) thumbs[base.source] ??= base.thumb; for (const [src, p] of parts) if (typeof p.thumb === 'string' && p.thumb.trim()) thumbs[src] = p.thumb.trim();
  if (Object.keys(thumbs).length) d.thumbs = thumbs;
  if (!d.source) d.source = parts[0][0];
  const others = parts.map(([s]) => s).filter(s => s !== d.source);
  if (fill) { const f = [...new Set([...String(base.filledFrom || '').split('+').filter(Boolean), ...others])]; if (f.length) d.filledFrom = f.join('+'); }
  else if (others.length) d.filledFrom = others.join('+'); else if (!base.filledFrom) delete d.filledFrom;
  d.v ??= 2; for (const k of ['actors', 'makerCodes']) d[k] ??= [];
  delete d.hold; delete d.missing; delete d.title; delete d.tags; delete d.from.tags;
  return d;
}

// 제목·태그는 fc2 안에 안 남기고 항목 칸으로 바로(서버 vault add_tags·set_title과 같은 규칙)
// 태그: tags 뒤에 더하고 tagFrom에 출처, 빼 둔 태그(tagsHidden)는 안 넣음, 대소문자 무시
export function addTags(item, src, tags) {
  const low = s => String(s).trim().toLowerCase();
  const hidden = (item.tagsHidden || []).map(low), list = [...(item.tags || [])], from = { ...(item.tagFrom || {}) };
  for (const t0 of Array.isArray(tags) ? tags : []) {
    const t = String(t0 || '').trim(); if (!t || hidden.includes(low(t))) continue;
    let name = list.find(x => low(x) === low(t)); if (!name) { name = t; list.push(t); }
    from[name] = [...new Set([...(from[name] || []), src])];
  }
  item.tags = list; item.tagFrom = from;
}
// 제목: 직접 넣은 제목은 그대로, FC2 출처가 MetaTube보다 먼저
export function setTitle(item, src, t0) {
  const t = String(t0 || '').trim(), from = item.titleFrom || '';
  if (!t || from === 'manual' || (src.startsWith('metatube') && from && !from.startsWith('metatube'))) return;
  item.title = t; item.titleFrom = src;
}
// 출처별 결과 [[출처, {title, tags}]…]를 항목에: 앞 출처 제목이 먼저, fill(FC2HUB)이면 제목은 비었을 때만
export function intoItem(item, parts, { fill = false } = {}) {
  for (const [src, p] of [...parts].reverse()) if (!fill || !String(item.title || '').trim()) setTitle(item, src, p?.title);
  for (const [src, p] of parts) addTags(item, src, p?.tags);
}
