import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCode, codeKey, applyCode } from '../extension/code.js';

test('기존 AHK 규칙과 같은 결과', () => {
  assert.equal(extractCode('FC2PPV 5014499 ※初回数量限定1560pt→300pt※【個撮】'), '5014499');
  assert.equal(extractCode('一本道 112624_001 제목'), '112624_001-1PON');
  assert.equal(extractCode('HEYZO 3456'), 'HEYZO 3456');
  assert.equal(extractCode('heyzo-3456'), 'HEYZO 3456');
  assert.equal(extractCode('제목만 4834815'), null);
  assert.equal(codeKey('112624_001-1PON'), '112624_0011PON');
  assert.equal(codeKey(null), null);
});

test('applyCode: 자동 계산, 직접 입력 우선, 바뀔 때만 true', () => {
  const i = { title: 'FC2PPV 5014499' };
  assert.equal(applyCode(i), true);
  assert.deepEqual([i.code, i.codeKey], ['5014499', '5014499']);
  assert.equal(applyCode(i), false);
  i.codeManual = 'abc-123';
  assert.equal(applyCode(i), true);
  assert.deepEqual([i.code, i.codeKey], ['abc-123', 'ABC123']);
  const n = { title: '뉴스' }; applyCode(n);
  assert.deepEqual([n.code, n.codeKey], [null, null]);
});

test('사이트 별칭 + 번호 → 정식 품번 (supjav 제목·파일 이름)', () => {
  const F = { general: true, looseFc2: true };
  const cases = {
    'Caribbeancom カリビアンコム 103026-001 ご奉仕': '103026-001-CARIB',
    '10musume 天然むすめ 042126_01 顔': '042126_01-10MU',
    'Pacopacomama パコパコママ 092226_100 奥': '092226_100-PACO',
    '101325_01-10MU': '101325_01-10MU',
    '042719_01-10mu-1080p': '042719_01-10MU',
    '10Musume-042719_01': '042719_01-10MU',
    'Caribbean-030919-874': '030919-874-CARIB',
    'CaribbeanPR-042415_184-HD': '042415_184-CARIBPR',
    '042415_184-caribpr-high': '042415_184-CARIBPR',
    '081615_3222-1pon-1080p': '081615_3222-1PON',
    '10826_01-10MU': null,
    'HEYZO-3640': 'HEYZO 3640',
    'hey-4080-2146_hd.mp4': 'HEYDOUGA 4080-2146',
    'heydouga 4017 PPV 123.mp4': 'HEYDOUGA 4017-123',
    'Heydouga-4017-123': 'HEYDOUGA 4017-123',
    'heydouga_4017123': 'HEYDOUGA 4017-123',
    'Tokyo-Hot-n1365': 'n1365',
    '[JAV] [Uncensored] Tokyo Hot bouga0115 [1080p]': 'bouga0115',
    'Tokyo-Hot gedo38-kan224.com': 'gedo0038',
    'Tokyo Hot shiroutozanmai0035 [1080p]': 'shiroutozanmai0035',
    '[Tokyo-Hot] Prime.raw.meat.-.Kaho.Noguchi': null,
    '10musume-09202201': '092022_01-10MU',
    'hhd800.com@SONE-778': 'SONE-778',
    'START-391V': 'START-391',
    'SHIROTSUMA0023 ': 'shirotsuma0023',
    '[JAV] [Uncensored] CRAZYASIA00452 [720p]': 'crazyasia00452',
    '326FCT-091': '326FCT-091',
    'HAMESAMURAI0023': 'hamesamurai0023',
    'H4610-ori1640_hd': 'H4610-ori1640',
    '[JAV] [Uncensored] H4610 ori1769 [1080p]': 'H4610-ori1769',
    '[JAV] [Uncensored] N0925 [1080p]': 'n0925',
    '[JAV] [Uncensored] SHIROUTOZANMAI0036 [1080p]': 'shiroutozanmai0036',
    'SONE-662ch': 'SONE-662',
    '169bbs.com@SDJS-304v_[4K]': 'SDJS-304',
    '4610182_SP': '4610182',
    'CC31(2024-04)': null,
    '[10musume] Amateur - Mai [080812] -B': null,
    '20240101 x': null,
  };
  for (const [t, want] of Object.entries(cases)) assert.equal(extractCode(t, F), want, t);
  assert.equal(extractCode('101325_01.mp4', F), null, '날짜형 번호는 FC2로 안 봄');
  assert.equal(extractCode('RTX-4090 리뷰'), null, '일반 품번은 허용할 때만');
});

test('applyCode: 일반 품번은 supjav 항목만', () => {
  const a = { title: 'SONE-704 제목', url: 'https://supjav.com/ja/123.html' }; applyCode(a);
  const b = { title: 'RTX-4090 리뷰', url: 'https://example.com/' }; applyCode(b);
  assert.deepEqual([a.code, b.code], ['SONE-704', null]);
});

test('태그 칸 하나로 합치기(서버 unify_tags와 같은 규칙)', async () => {
  const { unifyTags } = await import('../extension/code.js');
  const m = { tags: ['supjav', 'mine'], tagsHidden: ['Gone'], fc2: { source: 'paipancon', tags: ['A', 'b', 'gone'], from: { tags: { A: ['fc2db', 'paipancon'] }, actors: {} } }, meta: { provider: 'JavBus', genres: ['a', 'C'] } };
  assert.equal(unifyTags(m), true);
  assert.deepEqual(m.tags, ['mine', 'A', 'b', 'C']);
  assert.deepEqual(m.tagFrom, { mine: ['manual'], A: ['fc2db', 'paipancon', 'metatube:JavBus'], b: ['paipancon'], C: ['metatube:JavBus'] });
  assert.equal(unifyTags(m), false);
});
