# 제품 사진 전수 점검 (2026-12-08)

계기: '적층형 조립식 분전반'(Power Distribution › LV SWGR & MCC, 카탈로그 C83091) 화면이 "사진 없음"인데 카탈로그 표지에 사진이 있음.
범위: products.json 317개 전부 — 사진 없는 제품은 출처를 찾아 넣고, 사진 있는 308개는 한 장씩 눈으로 대조(제품명·분류와 비교).

## 원인
- 제품 사진은 2026-11-18 · 12-01 에 **한 번만** 모은 결과였고, 다시 돌릴 수집기가 저장소에 없었다
  (`scripts/fetch-images.mjs` 는 기기 대표 사진용).
- 그 뒤 2026-12-04 에 자료실(D 코드)·미국(US) 제품이 추가됐지만 사진 수집이 다시 돌지 않아 "사진 없음"으로 남았다.
  자료실 제품은 주소가 제품 페이지가 아니라 **카탈로그 PDF** 라서 제품 페이지 방식으로는 원래 받을 수 없었다.

## 고친 것
1. **다시 돌릴 수 있는 수집기** `scripts/fetch-product-images.py`
   - 사진 없는 제품(또는 `--only`)만: ① 지정표 `scripts/product-image-sources.json` → ② 공식 제품·분류 페이지 `#hd_entity` 대표 이미지 →
     ③ 카탈로그 PDF 1~2쪽 자동 선택(투명 배경 우선, `[검토]` 표시).
   - 밝은 단색 배경 투명 처리 · 여백 자르기 · 최대 600px 정사각 + 160px 썸네일 · 색인 항목(origin·catalogUrl·catalogTitle·page) 기록.
   - `--audit` 로 사진 없음·같은 파일 공유·200px 미만·파일 누락을 바로 점검.
   - UA `LSE-ProductMap/0.1`, 요청 사이 1.5초, 한 번에 하나, lselectricamerica.com `/api/` 는 받지 않음, PDF 는 `.cache/` 에 보관.
2. **재발 방지 테스트** DI-88b: 사진 없는 제품은 지정표에 사유(`none`)가 있어야 통과 → 새 제품을 넣고 수집을 잊으면 테스트가 실패.
3. 데이터 (13개 반영)

| 제품 | 이전 | 지금 (출처) |
|---|---|---|
| D418200 적층형 조립식 분전반 | 사진 없음 | C83091 카탈로그 표지 분전반 사진 |
| D417547 SI ELCB | 사진 없음 | SI ELCB 카탈로그 표지 |
| D419483 RKJ-b RCBO | 사진 없음 | RKJ-b 리플릿 표지 |
| D418438 Beyond X PowerONE | 사진 없음 | PowerONE 카탈로그 표지 외함 라인업 |
| D418205 Beyond X CUBE | 사진 없음 | CUBE 카탈로그 표지 대시보드 이미지(플랫폼 소프트웨어) |
| US-1727 SCADA | 사진 없음 | Beyond X SCADA 카탈로그 표지 화면 |
| US-1677 Thermal Overload Relay | 사진 없음 | UL 리플릿 'MT type Thermal Overload Relays' 쪽 MT 사진 |
| P02055~P02058 XGB 옵션 아날로그 입력·출력·혼합·온도입력 | **다른 제품**(XGB 기본유닛 사진) | XGB 카탈로그 p107 옵션모듈 외형 사진(4개 공통) |
| SSQ-836 SSC 소프트 스타터 | 160px 썸네일 | 소프트스타터 카탈로그 p2 SSC 사진 (336px) |
| SSQ-290 SSM 소프트 스타터 | 153px 썸네일 | 소프트스타터 카탈로그 p2 SSM 사진 (475px) |

## 숫자 (전/후)

| 항목 | 전 | 후 |
|---|---|---|
| 제품 | 317 | 317 |
| 사진 있음 | 308 | **315** |
| 사진 없음 | 9 | **2** (SSR·SAR) |
| 다른 제품 사진 | 4 (P02055~58) | **0** |
| 로고·글자 이미지(소프트웨어) | 3 | 3 (유지) |
| 깨진 파일·404 (로컬 파일·썸네일) | 0 | 0 |
| 200px 미만 작은 사진 | 9 | **7** |
| 같은 파일을 여러 제품이 공유 | 4묶음 15개 | 4묶음 15개 (아래 설명) |
| 시스템·솔루션 장면 사진(장비 사진 아님) | 14 | 14 (유지) |

사진 있는 308개 대조 결과(겹치지 않게 센 수): 맞음 268 · 다른 제품 4 · 로고·작은 사진 11(wLXP 는 둘 다) · 같은 계열 공용 사진 11 · 장면 사진 14.
원본 주소(sourceUrl) 생존 확인 결과는 맨 아래.

## 남은 것과 이유
- **사진 없음 2 — SSQ-167-SSR, SSQ-167-SAR (유성 감속기)**: Solution Square 에 개별 페이지가 없고 분류 공용 사진뿐(2026-12-04 공용 사진은 일부러 뺌).
  유성감속기 카탈로그·리플릿에 SSR/SAR 표기 없음, FA 종합 카탈로그 p3 에 "SSS/SSO/SSR · SAS/SAO/SAR 시리즈" 이름만 있고 사진 없음. 지정표에 사유 기록.
- **같은 계열 공용 사진 3묶음 11개** — XGB 디지털 입력·출력·혼합(P02026~28), 아날로그 입력·출력(P02029~30), 통신 Cnet·FEnet·RAPIEnet·Rnet·EtherNet/IP·CANopen(P02044~51):
  공식 제품 페이지 사진이 그 계열 모듈 묶음 사진이다(다른 제품 아님). XGB 카탈로그 140쪽과 데이터시트 12종을 확인했으나 모듈별 실사는 없고 도면뿐이라 유지.
  P02055~58 는 옵션보드 공통 외형 1장을 함께 쓴다(4묶음째).
- **작은 사진 7** — SSQ-860 wLXP(97px, 앱 아이콘), SSQ-679 머신 비전(133), EN-P00003 SIS(149), SSQ-886 E 모터·SSQ-312 Smart I/O EtherCAT·SSQ-831 XGL-EOPCT(160), AAA018002 디지털 입출력기기(190):
  제품은 맞는 사진. 공식 페이지가 이 크기뿐이고, 확인한 카탈로그(EtherCAT I/O 2019, FA 종합)에도 더 큰 단독 사진이 없어 유지. 화면은 원본보다 크게 늘리지 않으므로 깨져 보이지는 않는다.
- **로고 3** — P01504 DEXA, SSQ-846 3DView, SSQ-860 wLXP: 소프트웨어라 공식 페이지 대표 이미지가 로고. 유지.
- **장면 사진 14** — EMS·ECMS·PQMS·SAS·DMS·BEMS·FEMS·마이크로그리드·충전 솔루션·변전소 EPC·PV·철도 AC/DC·DCS(영문 사이트, 경기장 항공 사진):
  시스템·솔루션이라 공식 분류 페이지 대표 이미지가 장면 사진. 다른 제품 사진은 아니어서 유지(DCS 는 내용과 거리가 있어 다음 검토 후보).
- 카탈로그 표지를 그대로 자른 사진 3(D418439 STS·D418441 Smart DC·D421195 RTU350i)은 글자가 함께 보이지만 제품이 맞아 유지.

## 다시 할 때
```
python scripts/fetch-product-images.py --audit
python scripts/fetch-product-images.py              # 새 제품만
python scripts/fetch-product-images.py --only=ID --force
```
자동 선택(`[검토]`)이나 지정표로 넣은 사진은 꼭 눈으로 확인하고, 맞지 않으면 지정표에 `pdf·page·xref` 또는 `clip`, 없으면 `none` 사유를 적는다.
이전 검수 목록: [docs/research/product-photo-review.md](research/product-photo-review.md).

## 원본 주소 생존 확인
2026-12-08 HEAD 요청(순차, 1초 간격): 원본 주소 229개 중 216개 확인 → **404 0개** (모두 200). 미국 사이트 `/api/` 주소 13개는 규칙상 확인하지 않음
(사진 파일은 저장소에 있어 화면에는 영향 없음).

## 월간 자동 갱신 (2026-12-08 추가)

`.github/workflows/monthly-update.yml` — 매월 2일 04:17(KST) 자동, Actions 탭에서 **Run workflow** 로 언제든 수동 실행.

| 순서 | 하는 일 | 스크립트 |
|---|---|---|
| 1 | 공식 메뉴에서 **새로 등록된 제품·분류만 덧붙임** (손질한 이름·메뉴 밖 SSQ·영문·미국·자료실 제품은 그대로, 지우지 않음, 단종 `p_status=close`·일람표·`scripts/product-exclusions.json` 제외) | `node scripts/fetch-products.mjs --merge` |
| 2 | 전 제품 카탈로그·데이터시트·매뉴얼 링크 다시 수집 (실패한 제품은 기존 자료 유지, 사이트가 연결을 뺀 기존 자료도 유지) | `node scripts/fetch-docs.mjs --keep-missing` |
| 3 | 사진 없는 기기 대표 사진 | `node scripts/fetch-images.mjs` |
| 4 | 사진 없는 제품 사진 (제품 페이지 → 카탈로그), 못 찾으면 지정표에 '확인 필요' | `python scripts/fetch-product-images.py --record-missing` |
| 5 | 안전 검사 + 한국어 요약 | `node scripts/monthly-update-report.mjs` |
| 6 | `tsc --noEmit` · `vitest run` · `npm run build` | |
| 7 | 바뀐 것이 있으면 `auto/monthly-update-YYYY-MM` 브랜치에 커밋하고 PR 생성(같은 달 PR 이 있으면 본문 갱신) | `gh pr create` |

- **안전 검사**(하나라도 걸리면 실패, PR 없음): 제품 수 5% 넘게 감소 · 기존 제품 5% 넘게 삭제 · 사진 항목 max(3개, 2%) 넘게 사라짐 ·
  자료 있는 제품 5% 넘게 감소 · 자료 링크 총수 10% 넘게 감소 · docs.json 제품 항목 5% 넘게 사라짐. 테스트·빌드 실패도 같다. 실패하면 GitHub 가 알림 메일을 보낸다.
- **PR 본문**: 추가·삭제·바뀐 제품, 메뉴에서 사라진 제품(지우지 않고 단종 확인 요청), 자료 추가·삭제, 사진 추가(자동 선택은 "눈으로 확인"), 사양 재검토 대상.
- **사양(specs.json)은 자동으로 바꾸지 않는다.** 사람이 카탈로그 표와 대조해 넣고 검수(reviewed)하는 값이라, 기계 추출을 그대로 올리면 틀린 정격이 화면에 나갈 수 있다.
  대신 출처 카탈로그가 자료 목록에서 빠지거나 새 판으로 바뀐 제품, 카탈로그가 있는 새 제품을 PR 에 "사양 재검토"로 적는다.
- **왜 main 에 바로 넣지 않고 PR 인가**: main 에 푸시하면 곧바로 공개 사이트에 배포되는데, 자동으로 고른 사진·새 제품의 계통도 연결·영문 이름은 사람이 봐야 하고,
  배포는 사용자가 "커밋 배포"로 따로 승인하는 규칙이라서. PR 을 병합해야 배포된다.
- 수집 규칙은 기존과 같음: UA `LSE-ProductMap/0.1`, 순차·요청 간 1.1~1.5초, 통계 API(hits·addDownloadCount·addClickCount) 호출 금지, lselectricamerica.com `/api/` 받지 않음. Secret 불필요.
- **처음 한 번 설정**: 저장소 Settings → Actions → General → Workflow permissions 에서 "Read and write permissions" 와
  "Allow GitHub Actions to create and approve pull requests" 를 켠다(꺼져 있으면 마지막 PR 단계만 실패, 요약은 실행 결과의 artifact 로 남음).
- **자료 유지(`--keep-missing`, 2026-12-08 첫 수동 실행 실패 후 추가)**: 첫 수동 실행(run 48012900235)이 "자료 있는 제품 311 → 282"로 멈췄다.
  사이트가 바뀐 게 아니라 수집기 설계 문제였다 — 성공한 제품은 자료 목록을 통째로 새로 받은 것으로 바꾸는데, 공식 자료실 API 는 제품에 직접 연결된 문서만 돌려주므로
  손으로 넣은 영문·미주판·통합 카탈로그([SPD] C01551-08, [MCB and CP] 분전반용, [EV CHARGER], for Americas 판 등)가 빠졌다.
  사양 재검토 14건도 전부 이 때문(사양 출처 카탈로그가 바로 그 빠진 자료)이었다. 이제 이번에 안 돌아온 기존 자료는 남기고(같은 유형·같은 제목의 새 링크가 오면 새 판으로 보고 옛 링크만 버림),
  PR 본문에 "사이트 연결이 빠졌지만 유지한 자료"로 따로 적어 사람이 폐기 여부를 고르게 한다. 안전 검사 기준은 그대로 두었다(유지 덕에 진짜 대량 소실일 때만 걸림).
  반대로 손으로 새 판으로 바꿔 둔 자료의 옛 판을 사이트가 아직 돌려주면(예: SPD C01551-07) `scripts/docs-superseded.json` 에 주소 조각을 적어 두면 받지 않는다.
- GITHUB_TOKEN 으로 만든 PR 에는 다른 워크플로가 자동으로 돌지 않는다(배포는 main 푸시 때만이라 영향 없음).

### 관리자 모드에서 이력 보기
관리자 모드(`/#/admin`) → **자동 갱신** 탭. 화면을 열 때 GitHub Actions 실행 기록을 읽어 보여 준다(저장소에 따로 쌓지 않아 변경 없는 달도 남음).
- 실행 시각(한국 시간) · 방식(예약/수동) · 결과(진행 중 / 확인 완료·변경 없음 / 변경 있음 → PR / 실패 / 취소됨) · 걸린 시간 · 그 달 PR(열림·병합됨·닫힘) · 실행 화면 링크
- '마지막 확인'과 지금 사이트 자료 수집 시각(docs.json generatedAt)을 위에 표시. 실행 화면 Summary 에 그 회차 요약(추가·삭제 제품, 자료·사진, 사양 재검토)이 남는다.
- 공개 저장소라 키 없이 읽는다(IP 당 시간 60회 한도 — 넘으면 안내 문구). 코드: `src/lib/updateHistory.ts`, `src/pages/admin/UpdateHistory.tsx`.

### 손으로 돌리기
```
node scripts/fetch-products.mjs --merge
node scripts/fetch-docs.mjs --keep-missing  # 약 20~30분
node scripts/fetch-images.mjs
python scripts/fetch-product-images.py --record-missing
node scripts/monthly-update-report.mjs      # 요약: .cache/monthly/summary.md, 검사 실패 시 종료 코드 1
npx tsc --noEmit && npx vitest run && npm run build
```

## 검증 (2026-12-08)
tsc 통과 · vitest 1029 통과(1 skip) · build 통과 · Playwright 282개 중 다시 돌려 남은 실패 2개(layout.spec:77 계통도 높이 220<250, sim.spec:11 ACB 클릭 후 주소)는
**바꾸기 전 HEAD(4f3e53b)에서도 똑같이 실패**하는 기존 문제(이번 변경과 무관). 나머지 실패는 부하로 인한 시간 초과였고 단독 재실행에서 통과.
