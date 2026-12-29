import test from 'node:test';
import assert from 'node:assert/strict';
// 가짜 브라우저: nJAV 페이지에서 영상 주소는 나오는데 받기가 실패하는 경우
const ev = () => { const s = new Set(); return { addListener: f => s.add(f), removeListener: f => s.delete(f), fire: (...a) => [...s].forEach(f => f(...a)) }; };
const updated = ev(), request = ev();
let url = '', site;
globalThis.browser = {
  webRequest: { onBeforeRequest: request, onHeadersReceived: ev() },
  windows: { update: async () => {} },
  tabs: {
    onUpdated: updated, onRemoved: ev(), onCreated: ev(),
    create: async () => ({ id: 1, windowId: 1 }), get: async () => ({ id: 1, windowId: 1 }), query: async () => [], remove: async () => {},
    update: async (id, o) => { if (o.url) { url = o.url; site.opened.push(url); setTimeout(() => updated.fire(1, { status: 'complete' }), 0); } },
    executeScript: async (id, { code }) => {
      if (!code) return [];
      if (code.includes('document.links')) return [{ url, title: '', links: site.links?.(url) || [] }];
      if (code.includes('.click()')) { request.fire({ tabId: 1, frameId: 0, url: 'https://cdn.invalid/master.m3u8', type: 'xmlhttprequest' }); return []; }
      return [[[['EVS', 1]], 1]];
    },
    sendMessage: async (id, m) => m.t === 'preview-source' ? { source: site.njav[url] || null } : m.t === 'preview-probe' ? { ok: true } : m.t === 'preview-run' ? (site.runs.push(m.total.source), site.run(m)) : {}
  }
};
const { runPreview } = await import('../extension/preview.js');
const base = 'https://njavtv.com/ko/fc2-ppv-4939502', post = 'https://supjav.com/ja/1.html';
async function go(over, cmd = {}) {
  site = { opened: [], runs: [], njav: { [base]: 'a' }, run: () => ({ ok: true }), ...over };
  const real = setTimeout, reports = [];
  globalThis.setTimeout = (f, ms, ...a) => real(f, (ms || 0) / 200, ...a);
  try { await runPreview({ id: 'c', key: '4939502', code: '4939502', supjav: [post], ...cmd }, { state: { url: 'http://x.invalid' }, request: async (m, p, b) => { reports.push(b); } }); }
  finally { globalThis.setTimeout = real; }
  return { ...site, last: reports.at(-1) };
}
const no = message => ({ ok: false, message }), nj = m => /^njav/.test(m.total.source);

test('프리뷰: nJAV 영상 서버가 거절하면 supjav로 넘어간다', async () => {
  const r = await go({ run: m => nj(m) ? no('HTTP 403') : { ok: true } });
  assert.deepEqual(r.runs, ['njav', 'supjav EVS']); assert.equal(r.last.status, 'done');
});
test('프리뷰: nJAV 노모판이 거절되면 일반판을 먼저 해 보고, 같은 영상 주소는 다시 안 받는다', async () => {
  const leak = base + '-uncensored-leak', run = m => m.url === 'a' ? { ok: true } : no('HTTP 403');
  assert.deepEqual((await go({ njav: { [leak]: 'b', [base]: 'a' }, run })).runs, ['njav 노모', 'njav']);
  const same = await go({ njav: { [leak]: 'b', [base]: 'b' }, run: m => nj(m) ? no('HTTP 403') : { ok: true } });
  assert.deepEqual(same.runs, ['njav 노모', 'supjav EVS']);
});
test('프리뷰: 모두 실패하면 사이트마다 이유를 남기고, 취소면 바로 멈춘다', async () => {
  const r = await go({ run: m => no(nj(m) ? 'HTTP 403' : 'HTTP 404') });
  assert.deepEqual(r.last, { status: 'error', message: 'nJAV: HTTP 403 / EVS: HTTP 404' });
  const none = await go({ run: () => no('HTTP 403') }, { supjav: [] });
  assert.deepEqual(none.last, { status: 'error', message: 'nJAV: HTTP 403 / supjav: 글 없음' });
  const stop = await go({ run: () => no('취소됨') });
  assert.deepEqual(stop.runs, ['njav']); assert.equal(stop.last.message, '취소됨');
  assert.equal((await go({ njav: {} }, { supjav: [] })).last.status, 'missing');
});
