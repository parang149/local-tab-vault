import { pageUrl, parseList, isChallenge } from './collector.js';
// 열린 탭 보관 뒤 supjav 업로드 날짜 찾기. 글 페이지에는 날짜가 없어 목록에서 찾고, 목록에 없으면(다른 분류 등) 품번 검색.
// 목록은 날짜순이고 글 번호도 거의 같은 순서라, 읽은 쪽의 번호로 위치를 짐작해 그 근처로 바로 건너뛴다.
const stop = reason => Object.assign(new Error(reason), { name: 'DatesStop', reason });
const MAX_STEPS = 14, DAY_PAGES = 6;

export const searchUrl = code => `https://supjav.com/ja/?s=${encodeURIComponent(code)}`;

// targets: [{ id: 글 번호, code: 품번 }]. onFound({ id, post, day }): day = 그 날짜 글 전부를 봤을 때 [{ id, seq }], 아니면 null. onMissing(id)
export async function findDates({ loader, parse, targets, delay, onFound, onMissing, onStep = () => {}, maxLoads = 400 }) {
  const pages = new Map(), where = new Map();
  let end = Infinity, loads = 0;
  async function get(url) {
    if (loads++) await delay();
    onStep(loads);
    const res = await loader.load(url), doc = parse(res.html);
    if (isChallenge(res.status, doc)) throw stop('challenge');
    return parseList(doc);
  }
  async function page(n) {
    if (n < 1 || n >= end) return null;
    if (pages.has(n)) return pages.get(n);
    const posts = await get(pageUrl(n));
    if (!posts.length) { if (n === 1) throw stop('structure'); end = n; return null; }
    const ids = posts.map(p => Number(p.id)).sort((a, b) => b - a);
    const entry = { posts, mid: ids[ids.length >> 1], span: Math.max(1, ids[0] - ids[ids.length - 1]) };
    pages.set(n, entry);
    for (const p of posts) if (!where.has(p.id)) where.set(p.id, n);
    return entry;
  }
  async function locate(id) {
    const num = Number(id);
    await page(1);
    for (let step = 0; step < MAX_STEPS; step++) {
      if (where.has(id)) return where.get(id);
      if (loads >= maxLoads) return null;
      // 지금까지 읽은 쪽으로 범위를 좁힘(lo 쪽은 더 최근, hi 쪽은 더 오래된 글)
      let lo = 0, hi = end;
      for (const [n, p] of pages) { if (p.mid >= num) lo = Math.max(lo, n); else hi = Math.min(hi, n); }
      if (hi <= lo + 1) {
        // 경계 쪽에 없으면 앞뒤 한 쪽씩만 더 봄(번호가 조금 뒤바뀐 글)
        const near = [lo, hi, lo - 1, hi + 1].find(n => n >= 1 && n < end && !pages.has(n));
        if (near === undefined) return null;
        await page(near); continue;
      }
      const a = pages.get(lo), b = pages.get(hi);
      let guess;
      if (a && b) guess = lo + Math.round((hi - lo) * (a.mid - num) / Math.max(1, a.mid - b.mid));
      else if (hi !== Infinity) guess = (lo + hi) >> 1;
      else { const first = pages.get(1), per = lo > 1 ? (first.mid - a.mid) / (lo - 1) : a.span; guess = lo + Math.round((a.mid - num) / Math.max(1, per)); }
      // 짐작이 한쪽에 붙어 느리게 좁혀지면 가운데로
      if (step > 6 && hi !== Infinity) guess = (lo + hi) >> 1;
      await page(Math.min(hi === Infinity ? guess : hi - 1, Math.max(lo + 1, guess)));
    }
    return where.get(id) ?? null;
  }
  // 그 날짜의 위·아래 경계가 보일 때까지 앞뒤 쪽을 읽어 날짜별 번호(그날 먼저 올라온 글이 1)를 계산
  async function day(n, date) {
    let a = n, b = n;
    while (a > 1 && n - a < DAY_PAGES && pages.get(a).posts[0].date === date && await page(a - 1)) a--;
    while (b - n < DAY_PAGES && pages.get(b).posts.at(-1).date === date && await page(b + 1)) b++;
    const list = [...new Map(Array.from({ length: b - a + 1 }, (_, i) => pages.get(a + i).posts).flat().map(p => [p.id, p])).values()];
    const s = list.findIndex(p => p.date === date), e = list.findLastIndex(p => p.date === date);
    if (!(s > 0 || a === 1) || !(e < list.length - 1 || b + 1 >= end) || list.slice(s, e + 1).some(p => p.date !== date)) return null;
    return list.slice(s, e + 1).map((p, i) => ({ id: p.id, seq: e - s - i + 1 }));
  }
  const rest = [];
  for (const t of [...targets].sort((x, y) => Number(y.id) - Number(x.id))) {
    const n = await locate(t.id), post = n && pages.get(n).posts.find(p => p.id === t.id);
    if (post?.date) await onFound({ id: t.id, post, day: await day(n, post.date) }); else rest.push(t);
  }
  for (const t of rest) {
    const post = t.code ? (await get(searchUrl(t.code))).find(p => p.id === t.id) : null;
    if (post?.date) await onFound({ id: t.id, post, day: null }); else await onMissing(t.id);
  }
  return { loads };
}
