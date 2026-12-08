import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeFc2 } from '../extension/fc2merge.js';

const old = { source: 'fc2db', filledFrom: 'paipancon', title: 'A', date: '2024-01-01', thumb: 'https://x/db.jpg', seller: { name: 'S1' }, actors: [{ name: 'a' }], tags: ['t1'] };
const hub = { title: 'B', date: '2024/01/01', thumb: 'https://x/hub.jpg', seller: { name: 'S2' }, actors: [{ name: 'b' }], tags: ['t2'] };

test('FC2HUB(fill)는 빈 칸만 채우고 판매자 대표·출처 유지', () => {
  const d = mergeFc2(old, [['javten', hub]], { fill: true });
  assert.equal(d.title, 'A'); assert.equal(d.date, '2024-01-01'); assert.equal(d.thumb, 'https://x/db.jpg');
  assert.equal(d.seller.name, 'S1'); assert.deepEqual(d.sellerAlt.map(s => s.name), ['S2']);
  assert.deepEqual(d.actors.map(a => a.name), ['a', 'b']); assert.deepEqual(d.tags, ['t1', 't2']);
  assert.equal(d.source, 'fc2db'); assert.equal(d.filledFrom, 'paipancon+javten');
  assert.deepEqual(d.thumbs, { fc2db: 'https://x/db.jpg', javten: 'https://x/hub.jpg' });
});

test('잠근 칸(edited)은 그대로, 출연자 잠그면 합치지 않음', () => {
  const d = mergeFc2({ ...old, edited: ['title', 'actors'] }, [['paipancon', hub]]);
  assert.equal(d.title, 'A'); assert.deepEqual(d.actors.map(a => a.name), ['a']); assert.equal(d.date, '2024/01/01');
});

test('출연자 번호를 출처별로 기록(기존 값 유지, 이름 대소문자 무시)', () => {
  const d = mergeFc2({ actorIds: { A: { paipancon: '9' } } }, [['fc2db', { actors: [{ name: 'a', id: '1' }, { name: 'c', id: null }] }], ['paipancon', { actors: [{ name: 'B', id: 2 }] }]]);
  assert.deepEqual(d.actorIds, { A: { paipancon: '9', fc2db: '1' }, B: { paipancon: '2' } });
});
