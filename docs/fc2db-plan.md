# FC2DB 정보 수집 계획 (1판, 확장 2.1.3.1·WEBUI 0.2.12-test1에 구현)

## 목적
보관함의 FC2 품번 항목(이 PC 서버 기준 약 3,690개, 기록 전용 포함)에 fc2db.net의 작품 정보를 붙인다.

## 사이트 구조 (사용자가 저장한 페이지로 확인)
- 주소: `https://fc2db.net/work/{품번}/`
- 있는 작품: `<script type="application/ld+json">` VideoObject
  - `uploadDate`(판매일), `duration`(수록 시간), `actor[]`{name,url}(출연자, 여러 명), `publisher`{name,url}(판매자), `thumbnailUrl`(webp), `name`(FC2PPV-품번)
  - 모자이크는 정보 표 `<dt>モザイク</dt><dd>なし|あり</dd>`에서
  - 원제목: `<title>` 에서 ` – FC2DB` 제거
- 없는 작품: `<title>ページが見つかりませんでした – FC2DB</title>`, `<body class="error404 …">`, 본문 "作品が削除されたか存在しません。"
- 서버(일반 HTTP)로 요청하면 사람 인증 화면 "One moment, please..." → 서버 수집 안 함(우회 안 함), 확장으로 브라우저 탭에서만.

## 동작 (확장)
- 관리 화면에 **'FC2 정보' 칸**(supjav 칸 옆): 수집/중지 버튼, 한 번에 최대 개수(기본 200), 진행 문구.
- 시작: fc2db.net 아무 페이지나 연 탭에서 수집 → 그 탭이 `work/{품번}/`을 차례로 이동(supjav 목록 수집과 같은 탭 로더).
- 대상: FC2 품번(숫자 6~10자리) 항목 중 `fc2`가 없는 것. 최근 저장 순서대로.
- 페이지 사이 2~4초 쉼. 사람 인증 화면이면 탭을 앞으로 + 알림, 사용자가 통과할 때까지 최대 3분 대기 후 이어서(시간 넘으면 멈춤).
- 저장: 항목에 `fc2 = { date, duration, mosaic, seller:{name,id}, actors:[{name,id}], thumb, title, checkedAt }`, 없는 작품은 `fc2 = { missing: true, checkedAt }` → 다시 시도 안 함.
- 서버 vault는 항목 JSON 그대로 저장 → 서버 수정 없음, Unraid·WEBUI에도 동기화.
- 기록 전용 항목은 썸네일이 없으면 fc2db 썸네일 사용(표시만, supjav 칸은 안 건드림).

## 화면
- 확장·WEBUI 상세 보기에 판매일·수록 시간·모자이크·판매자·출연자 줄(fc2 있을 때).
- 필터(판매자·출연자·모자이크)는 나중.

## 버전
- 확장 2.1.3.1, WEBUI 0.2.12-test1(상세 표시만). 테스트: 저장한 두 페이지로 읽기 함수(있음/없음/인증 화면) 테스트.
