// 편집 자동완성 목록(docs/editor-autocomplete-plan.md). WEBUI와 확장(firefox-extension/ui/src/suggest.ts)이 같은 파일을 씀.
export type Suggest = { name: string; n: number }
export type SuggestLists = Record<'tags' | 'actors' | 'sellers' | 'fTags' | 'labels' | 'series', Suggest[]>
type It = { tags?: string[] | null; fc2?: any; meta?: any }
/** 항목들에서 이름별 쓰인 작품 수(많은 순). FC2 정보와 작품 정보(MetaTube)를 합침. */
export function buildSuggest(items: It[]): SuggestLists {
  const maps: Record<string, Map<string, Suggest>> = {}
  const add = (k: string, names: unknown[]) => {
    const m = maps[k] ??= new Map(), seen = new Set<string>()
    for (const x of names) {
      const name = String((x as any)?.name ?? x ?? '').trim(), key = name.toLowerCase()
      if (!name || seen.has(key)) continue
      seen.add(key)
      const o = m.get(key)
      if (o) o.n++; else m.set(key, { name, n: 1 })
    }
  }
  for (const i of items) {
    const f = i.fc2 && !i.fc2.hold && !i.fc2.missing ? i.fc2 : {}
    const m = i.meta && !i.meta.missing && !i.meta.error ? i.meta : {}
    const tg = [...(i.tags || []).filter((t: string) => t !== 'supjav'), ...(f.tags || []), ...(m.genres || [])]
    add('tags', tg)
    add('actors', [...(f.actors || []), ...(m.actors || [])])
    add('sellers', [f.seller, m.maker])
    add('fTags', tg)
    add('labels', [m.label])
    add('series', [m.series])
  }
  const out = {} as SuggestLists
  for (const k of ['tags', 'actors', 'sellers', 'fTags', 'labels', 'series'] as const) out[k] = [...(maps[k]?.values() || [])].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
  return out
}
