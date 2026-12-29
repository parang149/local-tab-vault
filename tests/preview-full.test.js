import test from 'node:test';
import assert from 'node:assert/strict';
// 가짜 브라우저: CD마다 서버 단추가 따로 있는 supjav 글(저장한 5030020 글과 같은 구조)
const ev = () => { const s = new Set(); return { addListener: f => s.add(f), removeListener: f => s.delete(f), fire: (...a) => [...s].forEach(f => f(...a)) }; };
const updated = ev(), request = ev();
let url = '', site;
globalThis.browser = {
  webRequest: { onBeforeRequest: request, onHeadersReceived: ev() },
  tabs: {
    onUpdated: updated, onRemoved: ev(), onCreated: ev(),
    create: async () => ({ id: 1, windowId: 1 }), get: async () => ({ id: 1, windowId: 1 }), query: async () => [], remove: async () => {},
    update: async (id, o) => { if (o.url) { url = o.url; site.opened.push(url); setTimeout(() => updated.fire(1, { status: 'complete' }), 0); } },
    executeScript: async (id, { code }) => {
      if (!code) return [];
      if (code.includes('document.links')) return [{ url, title: '', links: site.links || [] }];
      if (code.includes('replaceChildren')) { site.cleared = true; return []; }
      if (code.includes('.click()')) {
        assert.ok(site.cleared, '앞 재생기를 치운 뒤에 누름'); site.cleared = false;
        const i = +code.match(/\[(\d+)\]\.click/)[1]; if (site.dead?.includes(i)) return [];
        request.fire({ tabId: 1, frameId: 0, url: `https://cdn.invalid/${i}/master.m3u8`, type: 'xmlhttprequest' }); return [];
      }
      return [site.page[url]];
    },
    sendMessage: async (id, m) => {
      const i = +(m.url?.match(/invalid\/(\d+)\//)?.[1] ?? -1);
      if (m.t === 'preview-probe') return { ok: true, h: site.h[i], duration: site.short?.includes(i) ? 30 : 1800 };
      if (m.t === 'preview-run') { site.runs.push([i, m.quality, m.total.cd, m.total.cds, m.total.source]); return site.bad?.includes(i) ? { ok: false, message: 'HTTP 404' } : { ok: true }; }
      return {};
    }
  }
};
const { runFull } = await import('../extension/preview.js');
const post = 'https://supjav.com/ja/482747.html', two = [[['EVS', 1], ['LUC', 1], ['EVS', 2], ['LUC', 2]], 2];
async function go(over, cmd = {}) {
  site = { opened: [], runs: [], sent: [], page: { [post]: two }, h: [720, 1080, 720, 1080], ...over };
  const real = setTimeout, realFetch = fetch, reports = [];
  globalThis.setTimeout = (f, ms, ...a) => real(f, (ms || 0) / 500, ...a);
  globalThis.fetch = async (u, o) => { site.sent.push([String(u).split('/').pop(), JSON.parse(o.body)]); return new Response(null, { status: site.gone ? 410 : 204 }); };
  try { await runFull({ id: 'c', key: 'full_5030020', code: 'FC2-PPV-5030020', supjav: [post], have: [], ...cmd }, { state: { url: 'http://x.invalid' }, request: async (m, p, b) => { reports.push(b); } }); }
  finally { globalThis.setTimeout = real; globalThis.fetch = realFetch; }
  return { ...site, last: reports.at(-1), end: site.sent.find(([p]) => p === 'end')?.[1] };
}
test('본편: CD마다 화질이 가장 높은 서버에서 원본 화질로 받는다', async () => {
  const r = await go();
  assert.deepEqual(r.runs, [[1, 'src', 1, 2, 'supjav LUC'], [3, 'src', 2, 2, 'supjav LUC']]);
  assert.deepEqual(r.end, { cds: 2, missing: [] }); assert.equal(r.last.status, 'done');
  assert.deepEqual((await go({ h: [720, 720, 720, 720] })).runs.map(x => x[0]), [0, 2], '같으면 원래 순서');
});
test('본편: 이미 있는 CD는 건너뛰고, 실패하면 다음 서버, 다 안 되면 그 CD만 빠진 것으로', async () => {
  assert.deepEqual((await go({}, { have: [1] })).runs.map(x => x[0]), [3]);
  assert.deepEqual((await go({ bad: [1] })).runs.map(x => x[0]), [1, 0, 3]);
  const r = await go({ bad: [2, 3] });
  assert.deepEqual(r.end, { cds: 2, missing: [{ cd: 2, message: 'LUC: HTTP 404 / EVS: HTTP 404' }] });
  assert.deepEqual((await go({ short: [1, 3] })).runs.map(x => x[0]), [0, 2], '광고처럼 짧은 영상은 안 받음');
});
test('본편: CD가 없는 글은 하나로, 취소면 바로 멈추고, 글이 없으면 없음', async () => {
  const one = { page: { [post]: [[['EVS', 1]], 1] } };
  assert.deepEqual((await go(one)).runs, [[0, 'src', 1, 1, 'supjav EVS']]);
  assert.deepEqual((await go(one, { have: [0] })).end, { cds: 1, missing: [] });
  const g = await go({ gone: true }); assert.equal(g.runs.length, 0); assert.equal(g.last.message, '취소됨');
  const n = await go({}, { supjav: [] }); assert.equal(n.last.status, 'missing'); assert.match(n.opened.at(-1), /\?s=5030020$/);
});
