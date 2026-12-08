# 확장을 WEBUI 0.2.32 / 서버 0.7.12에 맞추기 (계획 1판, 2026-12-08)

지금 확장 2.1.15. 공용 파일(ItemEditor·SuggestInput·StarRating·suggest.ts·rating-filter.ts)은 WEBUI와 이미 같음.
차이는 아래 3가지. 배우 관리(대표 이름·배우 상세)는 확장에서 하지 않음(사용자, WEBUI에서만).

## 1. 출연자 사이트별 번호 기록 (꼭 필요)

- 서버는 0.7.12-test12부터 `fc2.actorIds {이름: {fc2db: 번호, paipancon: 번호}}`를 기록하고 배우 DB가 이걸로 FC2DB 번호를 연결함.
- 확장 fc2merge.js(mergeFc2)는 기존 actorIds를 지우진 않지만 새로 기록하지 않음
  → 확장이 FC2DB로 수집한 작품은 FC2DB 배우 번호가 actorIds에 안 남음(출처 하나일 때만 예전 규칙으로 연결).
- 수정: mergeFc2에 서버 merge_fc2와 같은 규칙 추가
  - 각 출처의 출연자 중 id가 있으면 `actorIds[이름(대소문자 무시, 기존 키 우선)][출처] = id`, 기존 값 유지.
  - 비어 있으면 칸을 만들지 않음.
- 테스트: tests/fc2merge.test.js에 actorIds 1개 추가(서버 merge_sources와 같은 예).

## 2. 출처 색 모양 (WEBUI 0.2.28과 같게)

- 지금 확장: 출처 둘 이상이면 기본색(text-primary), 기록 없으면 색 없음.
- WEBUI: 출처 여럿이면 바탕은 첫 출처 색(FC2DB → paipancon → FC2 → FC2HUB 순) + 이름 앞 출처별 색 점,
  기록 없으면 작품 출처(fc2.source, 없으면 FC2DB) 색·제목에 '추정', 직접 넣음은 회색 테두리.
- 수정: VaultPanel 상세의 출연자·판매자·태그 표시를 같은 규칙으로(code.ts srcOf를 가져와 확장 글자색 방식에 맞춤), 범례에 '점 = 그 이름을 준 출처'.

## 3. 작은 것

- paipancon 출연자 가려짐(fc2.actorsHidden): 상세에 'paipancon에서 가려져 아직 못 읽음' 한 줄(버튼 없이).
- 정보 출처 줄: filledFrom이 'paipancon+fc2' 같은 여러 개일 때도 표시(지금은 fc2·javten 하나만 앎).

## 버전·순서

- 확장 2.1.16-test1(manifest 2.1.16), 서버·WEBUI 변경 없음.
- 순서: 1 → 2 → 3 → 테스트(동작·화면)·빌드. 실제 LibreWolf 수집·표시는 사용자 확인.

## 확인할 것

- 2번에서 확장은 Nuxt UI 배지 대신 글자색으로 보여 주는데, WEBUI처럼 배지(바탕색)로 바꿀지, 글자색 + 점으로 둘지.
