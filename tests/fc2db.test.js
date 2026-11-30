import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { parseFc2db, Fc2Runner, workUrl } from '../extension/fc2db.js';

const doc = html => new JSDOM(html).window.document;
// 실제 페이지(2026-11-30 사용자 저장)에서 필요한 부분만 줄인 것
const OK = `<html><head><title>ピンク髪 – FC2DB</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"VideoObject","name":"FC2PPV-5013734","uploadDate":"2026-11-25","thumbnailUrl":"https://img.fc2db.net/wp-content/uploads/2026/11/25230305/1795609467.08.webp","duration":"01:38:41","actor":[{"@type":"Person","name":"朝日奈みお","url":"https://fc2db.net/actress/88/"}],"publisher":{"@type":"Organization","name":"KING POWER D","url":"https://fc2db.net/seller/2/"}}</script>
<script type="application/ld+json">{"@type":"BreadcrumbList"}</script></head><body>
<dl><dt class="text-text-sub">販売日</dt><dd>2026-11-25</dd><dt>収録時間</dt><dd>01:38:41</dd><dt>モザイク</dt><dd>なし</dd><dt>商品ID</dt><dd>5013734</dd><dt>作品販売者</dt><dd><a href="https://fc2db.net/seller/2/">KING POWER D</a></dd><dt>販売元品番</dt><dd><span><a href="https://dmm.ppvdb.com/?s=MFCS-213">MFCS-213</a> <span>(DMM)</span></span><span>,</span><span><a href="https://www.mgstage.com/x/?aff=Z">MFCS-213</a> <span>(MGS)</span></span><span><a href="https://click.duga.jp/ppv/doc-2231/1">doc-2231</a> <span>(duga)</span></span></dd></dl><div><a href="https://fc2db.net/work-tags/a/">かわいい</a><a href="https://fc2db.net/work-tags/b/">素人</a></div></body></html>`;
const MISSING = `<html><head><title>ページが見つかりませんでした – FC2DB</title></head><body class="error404"><p>作品が削除されたか存在しません。</p></body></html>`;
const CHALLENGE = `<html><head><title>One moment, please...</title></head><body></body></html>`;

test('fc2db page: JSON-LD + info table, missing page, challenge page', () => {
  assert.deepEqual(parseFc2db(doc(OK)), { status: 'ok', data: {
    title: 'ピンク髪', date: '2026-11-25', duration: '01:38:41', mosaic: 'なし',
    seller: { name: 'KING POWER D', id: '2' }, actors: [{ name: '朝日奈みお', id: '88' }],
    makerCodes: [{ code: 'MFCS-213', site: 'DMM' }, { code: 'MFCS-213', site: 'MGS' }, { code: 'doc-2231', site: 'duga' }], tags: ['かわいい', '素人'], v: 2,
    thumb: 'https://img.fc2db.net/wp-content/uploads/2026/11/25230305/1795609467.08.webp' } });
  assert.equal(parseFc2db(doc(MISSING)).status, 'missing');
  assert.equal(parseFc2db(doc(CHALLENGE)).status, 'challenge');
  assert.equal(parseFc2db(doc('<html><head><title>x</title></head><body></body></html>')).status, 'unknown');
});

test('fc2 runner: visits work pages in order, saves ok/missing, waits through challenge', async () => {
  const pages = { '1': [CHALLENGE, OK], '2': [MISSING] };
  let cur = null; const listeners = new Set(), visited = [];
  const api = { tabs: {
    onUpdated: { addListener: f => listeners.add(f), removeListener: f => listeners.delete(f) },
    onRemoved: { addListener() {}, removeListener() {} },
    update: async (id, { url }) => { visited.push(url); cur = /work\/(\d+)/.exec(url)[1]; setTimeout(() => [...listeners].forEach(f => f(id, { status: 'complete' })), 0); },
    executeScript: async () => [pages[cur].length > 1 ? pages[cur].shift() : pages[cur][0]],
  } };
  const saved = {}; let challenged = 0;
  const r = await new Fc2Runner(api, { parse: h => doc(h), delay: async () => {}, poll: 1 }).run({ tabId: 7,
    targets: [{ id: 'a', code: '1' }, { id: 'b', code: '2' }], save: async (id, d) => { saved[id] = d; }, onChallenge: () => challenged++ });
  assert.deepEqual(visited, [workUrl('1'), workUrl('2')]);
  assert.equal(challenged, 1);
  assert.deepEqual([r.ok, r.missing, r.failed, r.reason], [1, 1, 0, 'end']);
  assert.equal(saved.a.seller.name, 'KING POWER D');
  assert.equal(saved.b.missing, true);
});
