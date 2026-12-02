// 최저 별점 필터(확장 model.js minRatingOk와 같은 규칙)
export const MIN_RATINGS = [
  { value: 'all', label: '별점 전체' }, { value: 'rated', label: '별점 있음' },
  { value: '1', label: '1★ 이상' }, { value: '2', label: '2★ 이상' }, { value: '3', label: '3★ 이상' },
  { value: '4', label: '4★ 이상' }, { value: '4.5', label: '4.5★ 이상' }, { value: '5', label: '5★' }, { value: 'none', label: '별점 없음' },
]
export function ratingOk(r: number | null | undefined, min: string) {
  if (min === 'all') return true
  if (min === 'none') return r == null
  return r != null && r >= (min === 'rated' ? 0.5 : Number(min))
}
export const loadMin = (key: string) => { const v = localStorage.getItem(key) || 'all'; return MIN_RATINGS.some(o => o.value === v) ? v : 'all' }
