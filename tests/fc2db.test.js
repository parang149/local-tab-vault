import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { parseFc2db, parseFc2Page, parseJavten, Fc2Runner, workUrl, fc2Url } from '../extension/fc2db.js';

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

const FC2 = `<html><head><title>FC2-PPV-4975150 x | FC2 Content Market</title><meta property="og:title" content="FC2-PPV-4975150 これは出会って"><meta property="og:url" content="https://adult.contents.fc2.com/article/4975150/"><meta property="og:image" content="https://storage202000.contents.fc2.com/file/389/1.jpg"></head><body>
<p class="items_article_info">44:42</p><li class="items_article_writer">by <a href="https://adult.contents.fc2.com/users/bokking/" data-article-seller-name="">ぼっきんがむ宮殿</a></li>
<a class="tag" data-tag="ハメ撮り">ハメ撮り</a><a class="tag" data-tag="素人">素人</a><div><p>Sale Day : 2026/09/10</p></div></body></html>`;
const FC2_MISSING = `<html><head><title>We couldn't find any products that match your search | FC2 Content Market</title></head><body><div class="items_notfound_wp"><h3>The product you were looking for was not found.</h3></div></body></html>`;

test('fc2 page: info, seller name only, not found', () => {
  assert.deepEqual(parseFc2Page(doc(FC2)), { status: 'ok', data: { source: 'fc2', title: 'これは出会って', date: '2026-09-10', duration: '44:42', mosaic: null,
    seller: { name: 'ぼっきんがむ宮殿', id: null }, actors: [], makerCodes: [], tags: ['ハメ撮り', '素人'], v: 2, thumb: 'https://storage202000.contents.fc2.com/file/389/1.jpg' } });
  assert.equal(parseFc2Page(doc(FC2_MISSING)).status, 'missing');
  assert.equal(parseFc2Page(doc('<html><head><title>Age check</title></head><body></body></html>')).status, 'challenge');
});

test('fc2 runner: fc2db first, then FC2, then hold', async () => {
  const pages = { [workUrl('1')]: [CHALLENGE, OK], [workUrl('2')]: [MISSING], [fc2Url('2')]: [FC2], [workUrl('3')]: [MISSING], [fc2Url('3')]: [FC2_MISSING] };
  let cur = null; const listeners = new Set(), visited = [];
  const api = { tabs: {
    onUpdated: { addListener: f => listeners.add(f), removeListener: f => listeners.delete(f) },
    onRemoved: { addListener() {}, removeListener() {} },
    update: async (id, { url }) => { visited.push(url); cur = url; setTimeout(() => [...listeners].forEach(f => f(id, { status: 'complete' }, { url })), 0); },
    executeScript: async () => [pages[cur].length > 1 ? pages[cur].shift() : pages[cur][0]],
  } };
  const saved = {}; let challenged = 0;
  const r = await new Fc2Runner(api, { parse: h => doc(h), delay: async () => {}, poll: 1 }).run({ tabId: 7,
    targets: [{ id: 'a', code: '1' }, { id: 'b', code: '2' }, { id: 'c', code: '3' }], save: async (id, d) => { saved[id] = d; }, onChallenge: () => challenged++ });
  assert.deepEqual(visited, [workUrl('1'), workUrl('2'), fc2Url('2'), workUrl('3'), fc2Url('3')]);
  assert.equal(challenged, 1);
  assert.deepEqual([r.ok, r.fc2, r.hold, r.failed, r.reason], [1, 1, 1, 0, 'end']);
  assert.equal(saved.a.seller.name, 'KING POWER D');
  assert.equal(saved.b.source, 'fc2');
  assert.equal(saved.c.hold, true);
});

test('fc2db without tags: fill empty fields from FC2, keep fc2db values', async () => {
  const NOTAG = OK.replace(/<div><a href="https:\/\/fc2db\.net\/work-tags[\s\S]*?<\/div>/, '');
  const pages = { [workUrl('5')]: [NOTAG], [fc2Url('5')]: [FC2] };
  let cur = null; const listeners = new Set();
  const api = { tabs: { onUpdated: { addListener: f => listeners.add(f), removeListener: f => listeners.delete(f) }, onRemoved: { addListener() {}, removeListener() {} },
    update: async (id, { url }) => { cur = url; setTimeout(() => [...listeners].forEach(f => f(id, { status: 'complete' }, { url })), 0); },
    executeScript: async () => [pages[cur][0]] } };
  const r = await new Fc2Runner(api, { parse: h => doc(h), poll: 1 }).fetchOne(1, '5');
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.data.tags, ['ハメ撮り', '素人']);
  assert.equal(r.data.seller.name, 'KING POWER D');
  assert.equal(r.data.filledFrom, 'fc2');
});

test('javten 작품 페이지(JSON-LD Movie)를 읽고 다른 품번 주소는 없음으로 본다', () => {
  const html = `<html><head><title>作品</title><script type="application/ld+json">{"@type":"Movie","name":"夏の終わり","image":"https://javten.com/i/a.jpg","datePublished":"2020-11-08T00:00:00+09:00","duration":"PT61M","actor":["由香","杏奈",""],"genre":["素人","素人","中出し"],"director":"売り手"}</script></head><body></body></html>`;
  const url = 'https://javten.com/video/571409/id1537619/x';
  assert.deepEqual(parseJavten(doc(html), url, '1537619'), { status: 'ok', data: { title: '夏の終わり', date: '2020-11-08', duration: '61:00', seller: { name: '売り手', id: null },
    actors: [{ name: '由香', id: null }, { name: '杏奈', id: null }], tags: ['素人', '中出し'], thumb: 'https://javten.com/i/a.jpg' } });
  assert.equal(parseJavten(doc(html), 'https://javten.com/search?kw=1537619', '1537619').status, 'missing');
  assert.equal(parseJavten(doc('<title>Just a moment...</title>'), url, '1537619').status, 'challenge');
});
