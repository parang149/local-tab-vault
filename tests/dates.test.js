import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { findDates } from '../extension/dates.js';
import { listPage } from '../extension/collector.js';

const parse = html => new JSDOM(html).window.document;
const card = p => `<div class="post"><a class="img" href="https://supjav.com/ja/${p.id}.html" title="t${p.id}"><img src="https://img.supjav.com/${p.id}.jpg"></a><div class="meta">${p.date.replaceAll('-', '/')}<span class="date">9 Views</span></div></div>`;
const html = list => `<html><head><title>Supjav</title></head><body>${list.map(card).join('')}</body></html>`;
// 3000개 글: 하루 10개, 글 번호는 3씩 늘고(다른 분류 글이 사이에 있음) 같은 날 안에서는 순서가 뒤섞임
const all = [];
for (let d = 0; d < 300; d++) {
  const date = new Date(Date.UTC(2026, 0, 1) + d * 86400000).toISOString().slice(0, 10);
  const ids = Array.from({ length: 10 }, (_, k) => 1000 + (d * 10 + k) * 3);
  for (const k of [3, 1, 2, 0, 5, 4, 7, 6, 9, 8]) all.push({ id: String(ids[k]), date });
}
all.reverse();
const SIZE = 24, pagesOf = n => all.slice((n - 1) * SIZE, n * SIZE);
function site(extra = {}) {
  const calls = [];
  return { calls, async load(url) { calls.push(url); const n = listPage(url); return { ok: true, status: null, html: url.includes('?s=') ? html(extra[new URL(url).searchParams.get('s')] || []) : html(pagesOf(n)) }; } };
}
const run = async (targets, extra) => {
  const loader = site(extra), found = new Map(), missing = [];
  await findDates({ loader, parse, targets, delay: async () => {}, onFound: async h => { found.set(h.id, h); }, onMissing: async id => { missing.push(id); } });
  return { calls: loader.calls, found, missing };
};

test('업로드 날짜: 어디에 있는 글이든 몇 쪽만 읽고 찾고 그날 순서 번호를 매긴다', async () => {
  for (const at of [0, 30, 700, 1500, 2400, 2999]) {
    const want = all[at], r = await run([{ id: want.id, code: 'X-1' }]);
    const hit = r.found.get(want.id);
    assert.equal(hit.post.date, want.date);
    const day = all.filter(p => p.date === want.date);
    assert.deepEqual(hit.day, day.map((p, i) => ({ id: p.id, seq: day.length - i })), `#${at}`);
    assert.ok(r.calls.length <= 12, `#${at}: ${r.calls.length}쪽`);
    assert.equal(new Set(r.calls).size, r.calls.length, '같은 쪽을 다시 읽지 않음');
  }
});

test('업로드 날짜: 목록에 없는 글은 품번으로 검색하고, 글 번호가 다르면 못 찾음', async () => {
  const r = await run([{ id: '5001', code: 'ABC-123' }, { id: '5003', code: 'DEF-1' }, { id: '5004', code: null }, { id: '999999', code: 'NEW-1' }], { 'ABC-123': [{ id: '5001', date: '2026-05-01' }], 'DEF-1': [{ id: '7', date: '2026-05-01' }], 'NEW-1': [{ id: '999999', date: '2026-12-25' }] });
  assert.equal(r.found.get('5001').post.date, '2026-05-01'); assert.equal(r.found.get('5001').day, null);
  assert.equal(r.found.get('999999').post.date, '2026-12-25');
  assert.deepEqual(r.missing.sort(), ['5003', '5004']);
  assert.ok(r.calls.length < 25, `${r.calls.length}쪽`);
});

test('업로드 날짜: 사람 확인 화면이면 멈춘다', async () => {
  const loader = { load: async () => ({ ok: true, status: null, html: '<html><head><title>Just a moment...</title></head></html>' }) };
  await assert.rejects(findDates({ loader, parse, targets: [{ id: '1', code: 'A' }], delay: async () => {}, onFound() {}, onMissing() {} }), e => e.reason === 'challenge');
});
