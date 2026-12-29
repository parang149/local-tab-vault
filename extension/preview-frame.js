// 프리뷰 받기(docs/preview-plan.md): 페이지·재생기 프레임 안에 넣어 그 환경으로 HLS를 받아 서버에 차례로 올림
if (!window.__ltvPreview) {
  window.__ltvPreview = true;
  const W = window.wrappedJSObject || window;
  const pf = (typeof content !== 'undefined' && content.fetch) ? content.fetch.bind(content) : fetch;
  const text = async u => { const r = await pf(u); if (!r.ok) throw new Error(`HTTP ${r.status}`); return String(await r.text()); };
  const bin = async u => { const r = await pf(u); if (!r.ok) throw new Error(`HTTP ${r.status}`); return new Uint8Array(structuredClone(await r.arrayBuffer())); };
  const unpack = (p, a, c, k) => {
    const e = c => (c < a ? '' : e(Math.floor(c / a))) + ((c = c % a) > 35 ? String.fromCharCode(c + 29) : c.toString(36));
    const d = {}; while (c--) d[e(c)] = k[c] || e(c);
    return p.replace(/\b\w+\b/g, w => d[w] ?? w);
  };
  // nJAV: 페이지 변수 또는 압축된 스크립트에서 재생 목록 주소
  const njavSource = () => {
    try { if (typeof W.source === 'string') return W.source; } catch { /* 없음 */ }
    for (const s of document.scripts) {
      const m = s.textContent.match(/\}\('(.*?)',(\d+),(\d+),'([^']*)'\.split\('\|'\)/s);
      if (!m || !m[4].includes('surrit')) continue;
      const t = unpack(m[1].replace(/\\'/g, "'"), +m[2], +m[3], m[4].split('|'));
      const x = t.match(/source='([^']+)'/); if (x) return x[1];
    }
    return null;
  };
  // 조각 앞에 가짜 그림(PNG 등)을 붙이는 서버가 있음 → 실제 영상(TS: 0x47이 188바이트마다, MP4 조각: ftyp/styp/moof 상자) 시작점부터. 못 찾으면 -1
  const BOX = ['ftyp', 'styp', 'moof', 'sidx'];
  const isTs = (b, i) => [0, 188, 376].every(k => b[i + k] === 0x47);
  const isBox = (b, i) => BOX.includes(String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]));
  const realStart = b => { for (let i = 0; i < Math.min(b.length, 65536); i++) if (isTs(b, i) || isBox(b, i)) return i; return -1 };
  const hex = b => [...b.slice(0, 24)].map(x => x.toString(16).padStart(2, '0')).join('');
  async function playlist(url, quality) {
    let t = await text(url), label = '';
    const vs = [...t.matchAll(/#EXT-X-STREAM-INF:[^\n]*RESOLUTION=\d+x(\d+)[^\n]*\n([^\n]+)/g)].map(x => ({ h: +x[1], u: new URL(x[2].trim(), url).href })).sort((a, b) => b.h - a.h);
    if (vs.length) { const v = quality === 'src' ? vs[0] : (vs.find(v => v.h === +quality) || vs.find(v => v.h < +quality) || vs[vs.length - 1]); url = v.u; label = v.h + 'p'; t = await text(url); }
    if (/METHOD=AES/.test(t)) throw new Error('암호화된 영상');
    const segs = t.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => new URL(l, url).href);
    if (!segs.length) throw new Error('조각 없음');
    // 목록에 적힌 조각 길이 합 = 전체 길이(받기 전에 앎)
    const duration = [...t.matchAll(/#EXTINF:([\d.]+)/g)].reduce((a, m) => a + +m[1], 0);
    return { segs, label, duration };
  }
  // 이 목록의 첫 조각이 실제 영상인지
  // 재생기를 멈춤: 재생기도 가짜 조각을 받다 오류 → supjav가 다음 서버로 바꿔 이 프레임(받던 작업)이 사라짐
  const stopPlayer = () => { try { const w = window.wrappedJSObject; if (w.jwplayer) w.jwplayer().stop() } catch {} for (const v of document.querySelectorAll('video')) { try { v.pause(); v.removeAttribute('src'); v.load() } catch {} } };
  // 소리 없이 잠깐 재생(VAS는 재생한 뒤 받으면 빨라짐). limit초 안에 시작이 안 되면 그만, 시작했으면 최대 45초. 실제로 재생된 초를 돌려줌
  async function play({ need, limit }) {
    const at = () => Math.max(0, ...[...document.querySelectorAll('video')].map(v => v.currentTime || 0));
    const t0 = Date.now(); let got = 0, last = at();
    const start = () => {
      for (const v of document.querySelectorAll('video')) v.muted = true;
      try { if (W.jwplayer) { const p = W.jwplayer(); p.setMute(true); p.play(true); } } catch { /* 다른 재생기 */ }
      for (const v of document.querySelectorAll('video')) if (v.paused) v.play().catch(() => {});
    };
    for (let n = 0; got < need && Date.now() - t0 < (got > 0 ? 45 : limit) * 1000; n++) {
      if (n % 4 === 0 && got <= 0) start();
      await new Promise(r => setTimeout(r, 500));
      // 가짜 조각을 건너뛰며 위치가 껑충 뛰는 것은 재생으로 안 셈
      const now = at(), step = now - last; last = now;
      if (step > 0 && step < 1.5) got += step;
    }
    return got;
  }
  // 소리 없이 재생 누르기(ST·VOE·FST: 눌러야 주소가 나옴). click이면 재생 단추도. 사람 확인 화면은 건드리지 않음
  function poke({ click }) {
    const words = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50);
    if (document.querySelector('iframe[src*="captcha"],iframe[src*="challenges.cloudflare"],.g-recaptcha,.h-captcha,.cf-turnstile') || /verify you are human|just a moment/i.test(document.title + words)) return `${location.host} 사람 확인 화면`;
    const vs = [...document.querySelectorAll('video')]; let state = '';
    for (const v of vs) v.muted = true;
    try { if (W.jwplayer) { const p = W.jwplayer(); state = String(p.getState()); p.setMute(true); p.play(true); } } catch { /* 다른 재생기 */ }
    for (const v of vs) if (v.paused) v.play().catch(() => {});
    if (click && !vs.some(v => !v.paused && v.currentTime > 0)) document.querySelector('.play-overlay,.plyr-overlay,.plyr__control--overlaid,.vjs-big-play-button,.jw-icon-display,.play-button')?.click();
    return vs.length || state ? `${location.host} ${state} ${words}`.trim() : '';
  }
  async function grab({ url, range }) {
    const r = await pf(url, range ? { headers: { Range: range } } : {});
    if (!r.ok || (range && r.status !== 206)) { try { r.body?.cancel(); } catch { /* 끝남 */ } return {}; }
    return { b: new Uint8Array(structuredClone(await r.arrayBuffer())), total: +(r.headers.get('content-range') || '').split('/')[1] || 0 };
  }
  const seenHeight = () => Math.max(0, ...[...document.querySelectorAll('video')].map(v => v.videoHeight || 0));
  // 재생기가 읽은 영상 높이(최대 6초 기다림)
  async function height() { for (let n = 0; n < 12 && !seenHeight(); n++) await new Promise(r => setTimeout(r, 500)); return { h: seenHeight() }; }
  async function probe({ url, quality }) {
    const shown = seenHeight();
    stopPlayer();
    const { segs, label, duration } = await playlist(url, quality);
    let b
    for (let n = 0; n < 4; n++) { b = await bin(segs[0]); if (realStart(b) >= 0) return { ok: true, h: parseInt(label) || shown, duration }; await new Promise(r => setTimeout(r, 1000 * (n + 1))) }
    return { ok: false, message: `영상 아님(앞부분 ${hex(b)})` };
  }
  async function run({ url, quality, up, total }) {
    stopPlayer();
    const { segs, label, duration } = await playlist(url, quality);
    const post = async (path, body, json) => {
      const r = await fetch(up + path, { method: 'POST', headers: json ? { 'content-type': 'application/json' } : {}, body: json ? JSON.stringify(body) : body });
      if (r.status === 410) throw new Error('취소됨');
      if (!r.ok) throw new Error(`서버 HTTP ${r.status}`);
    };
    await post('/start', { ...total, total: segs.length, quality: label, duration }, true);
    const got = []; let i = 0, next = 0, sending = Promise.resolve();
    const flush = () => { sending = sending.then(async () => { while (got[next]) { const b = got[next]; got[next] = null; await post(`/chunk?seq=${next}`, b); next++; } }); return sending; };
    const work = async () => {
      while (i < segs.length) {
        const k = i++;
        // 서버가 몰린 요청엔 200으로 가짜 그림(70B)만 줌 → 영상 없으면 쉬었다 다시
        for (let n = 0; ; n++) { try { const b = await bin(segs[k]); const s0 = realStart(b); if (s0 < 0) throw new Error(`영상 아님 ${b.length}B`); if (s0 > 0 && k < 2) void post(`/sample?seq=${k}`, b).catch(() => {}); got[k] = s0 > 0 ? b.slice(s0) : b; break; } catch (e) { if (n >= 7) throw new Error(`조각 ${k}: ${e.message}`); await new Promise(r => setTimeout(r, 1000 * (n + 1))); } }
        await flush();
        while (k - next > 16) await new Promise(r => setTimeout(r, 200)); // 앞 조각이 늦으면 메모리에 너무 쌓지 않음
      }
    };
    // supjav 재생 서버(EVS)는 몰리면 가짜 조각을 줘서 2개씩, nJAV는 4개씩
    await Promise.all(Array.from({ length: /^njav/.test(total?.source || '') ? 4 : 2 }, work));
    await flush();
    await post('/finish', {}, true);
    return label;
  }
  browser.runtime.onMessage.addListener(m => {
    if (m.t === 'preview-source') return Promise.resolve({ source: njavSource(), title: document.title });
    if (m.t === 'preview-poke') return Promise.resolve(poke(m));
    if (m.t === 'preview-height') return height();
    if (m.t === 'preview-stop') { stopPlayer(); return Promise.resolve(true); }
    if (m.t === 'preview-grab') return grab(m).catch(() => ({}));
    if (m.t === 'preview-play') return play(m).then(played => ({ played }), () => ({ played: 0 }));
    if (m.t === 'preview-probe') return probe(m).catch(e => ({ ok: false, message: e.message }));
    if (m.t === 'preview-run') return run(m).then(label => ({ ok: true, label }), e => ({ ok: false, message: e.message }));
  });
}
