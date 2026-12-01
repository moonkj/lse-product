# 사양·파일로 찾기 — 자사 카탈로그·매뉴얼 실검증 (2026-12-01)

자사 공식 카탈로그 25부 + 매뉴얼 11부를 내려받아 앱과 같은 방식(pdf.js 글자 추출 → analyzeSpecText, 파일명 힌트)으로 분석.

- 결과: 종류 일치 28/30, 개발 필요 판정 0
- 종류 불일치 2건은 실제로는 맞음: #3 은 [Metasol_MCCB] 카탈로그(MCCB·ELCB 합본) → MCCB, #18 은 docs.json 이 LV SWGR 에 LV CTTS 카탈로그를 연결해 둔 데이터 문제 → ATS 가 그 파일로는 맞음
- 매뉴얼 6부는 글자 정보가 없는 PDF(글자를 그림·윤곽선으로 저장) → 브라우저에서 읽을 수 없음 (앱은 안내 문구 표시)
- 판정이 확인 필요인 것은 카탈로그 전체 범위(문서 최대 정격)가 사양 데이터(specs.json)에 등록된 모델 범위를 넘기 때문 — 문서 모드는 자사 보유 제품군이면 개발 필요로 단정하지 않음

| # | 종류 | 제품 | 기대 기기 | 방식 | 찾은 주 제품 | 일치 | 판정 | 읽은 사양 |
|---|---|---|---|---|---|---|---|---|
| 0 | cat | Susol ACB | acb+lv-ats | document | acb | OK | ok:1 | 150kA 6300AF 4P 600V 6300A |
| 0 | man | Susol ACB | acb+lv-ats | document | acb | OK | ok:1 | 7A 24V |
| 1 | cat | Susol MCCB | mccb | document | mccb | OK | unknown:1 | 1000V 400A 50kA 4P 400AF |
| 1 | man | Susol MCCB | | | | | 글자 없음(스캔·그림 PDF) | |
| 2 | cat | 분전반용 차단기 | mccb+branch-mccb | document | branch-mccb | OK | unknown:1 | 1000V 100AF 4P 100A 10kA |
| 3 | cat | Metasol ELCB | elcb | document | mccb | MISS | ok:1 | 460V 85kA 1200AF 4P 125A |
| 4 | cat | Susol VCB | vcb | document | vcb | OK | unknown:1 | 110kV 50kA 5000A |
| 4 | man | Susol VCB | | | | | 글자 없음(스캔·그림 PDF) | |
| 5 | cat | 고압가스 부하개폐기 (RMU) | auto-switch | document | auto-switch | OK | unknown:1 | 36kV 950A |
| 6 | cat | Cast Resin Transformer (몰드변압기) | cast-tr | document | cast-tr | OK | unknown:1 | 36kV 30MVA |
| 6 | man | Cast Resin Transformer (몰드변압기) | cast-tr | document | cast-tr | OK | ok:1 | 22.9kV |
| 7 | cat | Oil-immersed Transformer (유입변압기) | oil-tr | document | oil-tr | OK | ok:1 | 550kV 800MVA |
| 8 | cat | XGIPAM | relay-tx+protection-relay | document | protection-relay | OK | unknown:1 | 22.9kV 10A |
| 8 | man | XGIPAM | | | | | 글자 없음(스캔·그림 PDF) | |
| 9 | cat | GIMAC-V | power-meter | document | power-meter | OK | unknown:1 | 452V 52A |
| 9 | man | GIMAC-V | | | | | 글자 없음(스캔·그림 PDF) | |
| 10 | cat | Digital Electricity Meter (디지털 전력량계) | meter | document | meter | OK | unknown:1 | 380V 500A |
| 10 | man | Digital Electricity Meter (디지털 전력량계) | | | | | 글자 없음(스캔·그림 PDF) | |
| 11 | cat | USP Series(Din Type) | spd | document | spd | OK | ok:1 | 460V 4P |
| 11 | man | USP Series(Din Type) | spd | document | spd | OK | ok:1 | 2P 250V |
| 12 | cat | Metasol MS | ms | document | ms | OK | unknown:1 | 4P 1000V 2650AF 2650A |
| 13 | cat | GMP | empr | document | empr | OK | unknown:1 | 600A |
| 13 | man | GMP | | | | | 글자 없음(스캔·그림 PDF) | |
| 14 | cat | LVSS Soft Starter | soft-starter | document | soft-starter | OK | ok:1 | 230V 1080A |
| 15 | cat | iS7 | lv-drive | document | lv-drive | OK | unknown:1 | 1207V 450kW 1400A |
| 15 | man | iS7 | lv-drive | document | lv-drive | OK | ok:1 | 480V 375kW 5A |
| 16 | cat | Susol Compact ACB | acb | document | acb | OK | unknown:1 | 4000A 220kA 690V 4P 1600AF |
| 16 | man | Susol Compact ACB | acb | document | acb | OK | unknown:1 | 1000V 1600A 4P 1000AF 130kA |
| 17 | cat | MCSG (금속폐쇄형 특고압 배전반) | mv-swgr | document | mv-swgr | OK | unknown:1 | 50kA 36kV 5000A |
| 18 | cat | Susol LV SWGR | lv-swgr | document | lv-ats | MISS | unknown:1 | 690V 3200A 187kA 4P |
| 19 | cat | Smart MCC | mcc | document | mcc | OK | ok:1 | 5000A 500V |
| 20 | cat | Susol Busway | busway | document | busway | OK | ok:1 | 7500A 1000V |
| 21 | cat | LV CTTS | lv-ats | document | lv-ats | OK | unknown:1 | 690V 3200A 187kA 4P |
| 22 | cat | MV CTTS | alts | document | alts | OK | ok:1 | 7.2kV 2000A |
| 23 | cat | LBS/ASS (부하개폐기·자동고장구분개폐기) | lbs | document | lbs | OK | unknown:1 | 25.8kV 900A 52kA |
| 24 | cat | L-Series MCB | mcb-rcbo | document | mcb-rcbo | OK | unknown:1 | 4P 70kA 6000A 400V |
