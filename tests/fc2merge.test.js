import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeFc2, intoItem } from '../extension/fc2merge.js';

const old = { source: 'fc2db', filledFrom: 'paipancon', title: 'A', date: '2024-01-01', thumb: 'https://x/db.jpg', seller: { name: 'S1' }, actors: [{ name: 'a' }], tags: ['t1'] };
const hub = { title: 'B', date: '2024/01/01', thumb: 'https://x/hub.jpg', seller: { name: 'S2' }, actors: [{ name: 'b' }], tags: ['t2'] };

test('FC2HUB(fill)는 빈 칸만 채우고 판매자 대표·출처 유지', () => {
  const d = mergeFc2(old, [['javten', hub]], { fill: true });
  assert.equal(d.title, undefined); assert.equal(d.date, '2024-01-01'); assert.equal(d.thumb, 'https://x/db.jpg');
  assert.equal(d.seller.name, 'S1'); assert.deepEqual(d.sellerAlt.map(s => s.name), ['S2']);
  assert.deepEqual(d.actors.map(a => a.name), ['a', 'b']); assert.equal(d.tags, undefined);
  assert.equal(d.source, 'fc2db'); assert.equal(d.filledFrom, 'paipancon+javten');
  assert.deepEqual(d.thumbs, { fc2db: 'https://x/db.jpg', javten: 'https://x/hub.jpg' });
});

test('잠근 칸(edited)은 그대로, 출연자 잠그면 합치지 않음', () => {
  const d = mergeFc2({ ...old, edited: ['title', 'actors'] }, [['paipancon', hub]]);
  assert.deepEqual(d.actors.map(a => a.name), ['a']); assert.equal(d.date, '2024/01/01');
});

test('출연자 번호를 출처별로 기록(기존 값 유지, 이름 대소문자 무시)', () => {
  const d = mergeFc2({ actorIds: { A: { paipancon: '9' } } }, [['fc2db', { actors: [{ name: 'a', id: '1' }, { name: 'c', id: null }] }], ['paipancon', { actors: [{ name: 'B', id: 2 }] }]]);
  assert.deepEqual(d.actorIds, { A: { paipancon: '9', fc2db: '1' }, B: { paipancon: '2' } });
});

test('제목·태그는 항목 칸으로 바로: 앞 출처 제목, 직접 넣은 제목·잠근 제목·태그는 그대로', () => {
  const it = { title: '', tags: ['t1'], tagFrom: { t1: ['manual'] } };
  intoItem(it, [['fc2db', { title: 'DB', tags: ['T1', 'x'] }], ['paipancon', { title: 'PP', tags: ['t3'] }]]);
  assert.deepEqual([it.title, it.titleFrom, it.tags, it.tagFrom], ['DB', 'fc2db', ['t1', 'x', 't3'], { t1: ['manual', 'fc2db'], x: ['fc2db'], t3: ['paipancon'] }]);
  it.title = '내 제목'; it.titleFrom = 'manual'; intoItem(it, [['fc2db', { title: '새' }]]); assert.equal(it.title, '내 제목');
  const l = { title: '옛', titleFrom: 'fc2db', titleLocked: true, tags: ['a'], tagsLocked: true };
  intoItem(l, [['paipancon', { title: '새', tags: ['b'] }]]); assert.deepEqual([l.title, l.tags], ['옛', ['a']]);
});
