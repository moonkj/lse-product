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

## 2차 검증 — 나머지 기기 종류 카탈로그 26부 (사양 데이터 없는 종류 포함)

- 결과: 종류 일치 19/26, 개발 필요 0, 글자 없음 0
- 불일치 7건 중 3건은 파일 기준 정답(Power Transformer → 주변압기, GIS 170kV → 154kV GIS, [ESS] 플랫폼 → ESS), 4건은 여러 제품을 한데 다룬 문서(변전소 지명원·초고압 제안서·Factory Automation·Power IT)
- 2차 검증으로 사전 보강: ESS·PCS 점수 상향, String PCS·DC ACB·Smart MV·원격검침시스템·EPC/턴키 용어, 문맥 제외(PCS·ESS 문서의 인버터, DC ACB 의 ACB, 원격검침의 전력량계)
- 1차 재검증: 종류 일치 27/30 (나머지 3건도 파일 기준 정답), 개발 필요 0

| # | 제품 | 기대 기기 | 방식 | 찾은 주 제품 | 일치 | 판정 | 읽은 사양 | 파일명 |
|---|---|---|---|---|---|---|---|---|
| 0 | 초고압 변압기 (Power Transformer) | step-up-tr | document | main-tr | MISS | unknown | 550kV 800MVA 4000A | [Power Transformer] KO C84501-10-201812 |
| 1 | GIS (가스절연개폐장치, 25.8~420kV) | ehv-gis | document | gis-154 | MISS | unknown | 50kA 170kV 2000A | [GIS] 170kV KO C81021-04-202606 |
| 2 | FACTS (유연송전시스템) | facts | document | facts | OK | unknown | 345kV 10kVA | [FACTS] Beyond X PQUP KO C84621-06-202610 |
| 3 | 변전소 EPC (시공·엔지니어링) | substation | document | facts | MISS | incomplete |  | 초고압 수변전 설비 지명원 KO C84521-03-202602 |
| 4 | GIS (가스절연개폐장치, 25.8~420kV) | gis-154 | document | gis-154 | OK | unknown | 25.8kV 63kA 3150A | [GIS] Total Solution KO C81001-08-202206 |
| 5 | 초고압 변압기 (Power Transformer) | main-tr | document | hvdc | MISS | unknown | 500kV 6300A 2000MVA 63kA 3P | 초고압 제안서 KO C84511-01-201808 |
| 6 | FCL (한류기·고장전류 제한기) | fcl | document | fcl | OK | unknown | 400A 154kV | [FCL] KO C800Q1-02-202212 |
| 7 | PF (한류형 전력퓨즈) | pf | document | pf | OK | unknown | 40kA 24kV 200A | [PF] 기종선정 조견표 KO C09521-03-202510 |
| 8 | VC (고압 전자접촉기) | vc-vi | document | vc-vi | OK | unknown | 12kV 50kA 400A 3P | [Susol VCS] KO C05061-09-202510 |
| 9 | M1000 (고압 인버터) | mv-drive | document | mv-drive | OK | unknown | 3kV 3000kVA 600kW 5610A | M1000 Catalog KR 202505 |
| 10 | Sag Protector (순간전압보상장치) | sag-protector | document | sag-protector | OK | unknown | 208V 300kVA 832A 3P | [VSP] KO C16051-02-202604 |
| 11 | APS (아크 보호 시스템) | aps | document | aps | OK | unknown | 12kV 104kA 5A | [APS] KO C800F1-04-202601 |
| 12 | Metasol MMS (모터보호용 배선용차단기) | mms | document | mms | OK | unknown | 100AF 300A 690V 100kA 3P | [Metasol MMS] KO C01821-06-202609 |
| 13 | MSS (범용 유성감속기) | gearbox | document | servo | MISS | unknown | 1200A 240V 2P 1kW | Factory Automaion KO 202607 |
| 14 | XMC | servo | document | servo | OK | unknown | 32A 100V | Motion Controller KR 01 201124 |
| 15 | EdgeHub | plc | document | plc | OK | incomplete |  | EDGE Hub KO 202608 |
| 16 | iXP3 시리즈 | hmi | document | hmi | OK | unknown | 1500A 8kV | XGT Panel KR 202607 |
| 17 | DMC (디지털계측제어기) | dmc | document | dmc | OK | unknown | 10A 480V | DMC Catalog KO 202212 |
| 18 | 태양광 발전 시스템 (PV) | pv | document | pv | OK | unknown | 40kVA 600kW 22.9kV 2.49A | [PV] Catalog KO 201809 |
| 19 | Modular Scalable Platform | pcs | document | ess | MISS | unknown | 3.2MVA 1500V | [ESS] Modular Scalable String Platform KO C820A1-0 |
| 20 | Susol DC ACB·개폐기 (직류 기중차단기) | dc-devices | document | dc-devices | OK | unknown | 7000AF 1200V 7000A 4P 150kA | [DC ACB] KO C06021-08-202606 |
| 21 | 마이크로그리드 시스템 | microgrid | document | scada | MISS | unknown | 3000A 330kV 154kVA | [Solution] Power IT KO C87501-02-202104 |
| 22 | E-House (모듈형 전기실) | modular-substation | document | modular-substation | OK | unknown | 12kV 5000A 50kA | 육상전원공급시설(AMP) 제안서 KO C800M1-01-202001 |
| 23 | FEMS (공장 에너지관리) | xems | document | xems | OK | incomplete |  | Beyond X FEMS C87571-02-202505 |
| 24 | Smart MV 솔루션 (스마트 특고압 배전반) | care | document | care | OK | unknown | 50kA 5000A 24V 17.5kW | [Smart MV Solution] KO C800X1-04-202309 |
| 25 | AMRS (원격검침시스템) | amrs | document | amrs | OK | unknown | 380V 3P 26.4kW 500A | 전력량계 원격검침시스템구형 KO C11561-01-202604 |
