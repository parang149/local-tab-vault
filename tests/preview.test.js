import test from 'node:test';
import assert from 'node:assert/strict';
const ev = { addListener() {} };
globalThis.browser ??= { webRequest: { onBeforeRequest: ev, onHeadersReceived: ev }, tabs: { onCreated: ev } };
const { fmp4Jobs, needsPlay, pickVariant, serverOrder } = await import('../extension/preview-more.js');
test('재생 서버 순서: VAS 먼저, ST → VOE → FST는 맨 뒤', () => {
  const o = n => serverOrder(n).map(i => n[i]).join();
  assert.equal(o(['FST', 'ST', 'VOE']), 'ST,VOE,FST');
  assert.equal(o(['FST', 'EVS', 'VOE', 'TV', 'ST', 'VAS']), 'VAS,EVS,TV,ST,VOE,FST');
  assert.ok(needsPlay(' ST ') && needsPlay('voe') && !needsPlay('EVS') && !needsPlay('VAS'));
});
test('fMP4 목록: 화질과 소리 목록 고르기, 시작 조각 먼저', () => {
  const m = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",DEFAULT=YES,URI="a.m3u8"\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080,AUDIO="a"\nv1.m3u8\n#EXT-X-STREAM-INF:RESOLUTION=1280x720,AUDIO="a"\nv2.m3u8';
  const v = pickVariant(m, 'https://x.test/d/master.m3u8', '720');
  assert.deepEqual([v.h, v.url, v.audio], [720, 'https://x.test/d/v2.m3u8', 'https://x.test/d/a.m3u8']);
  const t = '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:6,\ns1.m4s\n#EXT-X-ENDLIST';
  assert.deepEqual(fmp4Jobs(t, v.url, true).map(j => j.url), ['https://x.test/d/init.mp4', 'https://x.test/d/s1.m4s']);
  assert.throws(() => fmp4Jobs(t.replace('#EXTINF', '#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF'), v.url), /암호화/);
  assert.throws(() => fmp4Jobs(t.replace('#EXT-X-ENDLIST', ''), v.url), /불완전/);
});
