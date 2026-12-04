// FC2 정보 출처별 합치기(서버 metatube.rs merge_fc2와 같은 규칙): 출연자·태그 합침, 판매자 첫 출처 대표·다른 이름 sellerAlt,
// from.{actors,tags,seller}.{이름}=[출처…], 그 밖 칸은 새 값 있으면 새 값, 직접 고친 칸(edited)은 그대로
const empty = v => v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && 'name' in v && !String(v.name || '').trim());
const nameOf = v => String(typeof v === 'string' ? v : v?.name || '').trim();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const union = lists => { const out = []; for (const l of lists) for (const v of Array.isArray(l) ? l : []) { const n = nameOf(v); if (n && !out.some(o => same(nameOf(o), n))) out.push(v); } return out; };
export function mergeFc2(old, parts) {
  const base = old && !old.hold && !old.missing ? old : {};
  const d = { ...base }; const ed = k => (base.edited || []).includes(k);
  for (const k of ['title', 'date', 'duration', 'mosaic', 'thumb', 'makerCodes']) { if (ed(k)) continue; const v = parts.map(([, p]) => p[k]).find(v => !empty(v)); if (v !== undefined) d[k] = v; }
  const from = JSON.parse(JSON.stringify(base.from || {}));
  const mark = (f, name, src) => { const m = from[f] ||= {}; const key = Object.keys(m).find(k => same(k, name)) || name; m[key] = [...new Set([...(m[key] || []), src])]; };
  for (const k of ['actors', 'tags']) {
    for (const [src, p] of parts) for (const v of p[k] || []) { const n = nameOf(v); if (n) mark(k, n, src); }
    if (!ed(k)) d[k] = union([base[k], ...parts.map(([, p]) => p[k])]);
  }
  for (const [src, p] of parts) { const n = nameOf(p.seller); if (n) mark('seller', n, src); }
  if (!ed('seller')) {
    const sellers = [...parts.map(([, p]) => p.seller).filter(v => !empty(v)), ...(empty(base.seller) ? [] : [base.seller])];
    if (sellers.length) { d.seller = sellers[0]; const alt = union([sellers, base.sellerAlt]).filter(s => !same(nameOf(s), nameOf(sellers[0]))); if (alt.length) d.sellerAlt = alt; else delete d.sellerAlt; }
  }
  d.from = from;
  if (!d.source) d.source = parts[0][0];
  const others = parts.map(([s]) => s).filter(s => s !== d.source);
  if (others.length) d.filledFrom = others.join('+'); else if (!base.filledFrom) delete d.filledFrom;
  d.v ??= 2; for (const k of ['actors', 'tags', 'makerCodes']) d[k] ??= [];
  delete d.hold; delete d.missing;
  return d;
}
