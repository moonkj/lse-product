# KO / EN 영문판 작업 규칙 (2026-12-02)

화면 원문은 한국어. 영어 전환은 헤더 **KO / EN** 버튼 (`src/components/layout/LangToggle.tsx`).

## 1. 화면 글자 (코드)

```ts
import { t, tTable } from '../lib/i18n';   // 상대 경로는 파일 위치에 맞게
<h2>{t('경쟁 대응')}</h2>
title={t('{name} 기기 설명 보기', { name: e.name })}
```

- 화면에 보이는 한국어(글자, `title`, `aria-label`, `placeholder`, `alt`, 버튼, 알림, 오류 문구, `document.title`)는 모두 `t('한국어 원문')`으로 감싼다.
- 값이 들어가면 템플릿 문자열 대신 자리표시 `{이름}`: `t('제품 {n}개', { n })`. 사전 키에도 `{n}` 그대로.
- 문장 중간에 `<b>` 등 태그가 있으면 조각마다 `t()` 를 나눠 쓰거나, 영어 어순에 맞게 구조를 바꿔도 된다(의미가 같게).
- 한국어 조사 처리(`은(는)`, `을(를)`)는 영어 문장에서 자연스럽게 다시 쓴다.
- 언어를 바꾸면 App 이 화면 전체를 다시 그린다(`<Routes key={lang}>`) → 훅(`useT`) 없이 그냥 `t()` 를 불러도 된다. 모듈 최상위(파일을 불러올 때 한 번만 실행되는 곳)에서 `t()` 를 부르면 안 됨 → 그 자리는 한국어로 두고 쓸 때 `t(값)`.
- 한국어 상수표(라벨 표 등)는 값은 한국어 그대로 두고 `export const X = tTable({...})` 로 감싸면 읽을 때 번역된다(Proxy). 그 값들은 사전에도 넣는다.
- **바꾸지 말 것**: 주석, `data-testid`, 콘솔 로그, 정규식·매칭 사전(예: counter-dict 의 검색어), 한국어로 비교하는 로직 값(예: `p.label === '선정 포인트'`). 비교가 데이터 글자와 엮여 있으면 `getSourceData()`(한국어 원문 데이터)로 비교하고, 보여 줄 때만 `getData()` 를 쓴다.
- 데이터에서 온 글자(기기 이름·설명·제품명·분류명 등)는 `getData()` 가 이미 영어판을 준다 → `t()` 로 감싸지 않는다.

## 2. 사전 파일

- `src/lib/i18n/en/<묶음>.json` — `{ "한국어 원문": "English" }`. **자기 묶음 파일만** 고친다(동시에 여러 사람이 작업).
- 같은 한국어가 다른 묶음 사전에도 있어도 괜찮다(값은 같게 — 아래 용어집).

## 3. 데이터 (영어 덮어쓰기)

- `src/data/en/<원본 파일명>.json` — 원본 구조를 따르고 바꿀 글자만 넣는다(`src/lib/i18n/overlay.ts`).
- 원본이 `id`·`code` 가 있는 객체 배열이면 `{ "<id>": { ... } }` 로 쓴다. 그 밖의 배열은 같은 순서의 배열.
- 바꾸지 말 것: id, code, url, 숫자, 영문 제품명/모델명(Susol, GIMAC, iS7 …), 날짜.

## 4. 문체·용어집

- 짧고 명확한 업무용 영어(미국식 철자), 문장형 설명은 마침표, 버튼·제목은 Title/Sentence case 중 **Sentence case** 로 통일.
- 회사명 **LS ELECTRIC**, 계열사 **LS Cable & System**(LS전선). 전력 용어는 IEC 기준 표현.
- 해외 고객 앞에서 쓰는 화면 — 내부 영업 말투(steer toward, hard to respond, not a competitive target 등) 대신 고객이 읽어도 되는 표현.
- 개수: 영어 값에 `{n} {n|product|products}` 처럼 단수·복수 문법 (`(s)` 쓰지 않음). 개수 변수가 다르면 그 변수로 (`{total} {total|type|types}`).
- 숫자와 단위 사이 띄어쓰기(`500 kVA`, `{ka} kA`), 범위는 en dash(`0.75–22 kW`, 부호 있는 %는 `-15% to +10%`). 사용자가 그대로 입력할 예시(`MCCB 3P 250A 50kA`)는 붙여 둔다.
- 제품명은 sentence case (공식 브랜드명만 대문자: Susol, Metasol, GIMAC …) — 예: Cast resin transformer, Digital energy meter, Integrated safety PLC.
- 구분 기호는 `: ` (예: "Fault simulation: …"). 면책 문구의 KEC 는 "applicable standards (IEC, local codes such as KEC)".

| 한국어 | English |
|---|---|
| 계통도 | Grid map |
| 제품 조회 | Products |
| 라인업 현황 | Lineup (메뉴·화면 제목·문서 제목 모두 같은 이름, "Lineup status" 쓰지 않음) |
| 단선도 그리기 (메뉴·화면, 예전 '계통 구성') | SLD builder (`단선도 그리기@@nav`; 빌더 안 '직접 그리기' 탭 = Draw) |
| 계통 구성 (단선도 검토 항목) | System configuration |
| 경쟁 대응 | Competitive response (메뉴도 같은 이름, "Competitors" 쓰지 않음) |
| 제품·기기 비교 (비교 화면 제목) | Compare |
| 보기 전환 계통맵 / 단계별 (2026-12-03 사용자: 한국어는 그대로 유지) | Diagram / By stage |
| 계통 예시 (계통 선택, 예전 '계통') | Grid example |
| 시장 지표 / 시장 신호 | Market indicators / Market signals |
| 보유 | In lineup |
| 일부 / 일부 보유 | Partial |
| 계열사 / 계열사 보유 | LS Group affiliate (긴 문장: "supplied by LS Group affiliate {name}") |
| 패널 구성품 / 패널 구성품(타사 조달) / 수배전반에 넣어 공급 | Supplied in LS switchgear (긴 설명: "third-party component supplied within LS switchgear") |
| 개발 중 | In development |
| 미보유 | Not in lineup |
| 해당 없음 | N/A |
| 보유율 | Lineup coverage |
| 보유 상태 / 보유 현황 | Coverage ("Ownership…" 표현 쓰지 않음) |
| 보완 필요 | Not covered (계통도 타일 `보완 필요@@node` 만 Gap) |
| 보완 {n} / 보완 필요 {n} (개수 배지) | Not in lineup {n} (영어에서 "gap(s)" 쓰지 않음, 2026-12-03) |
| 보완 없음 | All in lineup |
| 자사 제품 없음 | Not in lineup (조달품 라벨이 필요하면 `자사 제품 없음@@sourced` = Third-party supply) |
| 자사 | LS ELECTRIC (문맥상 our) |
| 대응 가능 / 확인 필요 / 개발 필요 / (사양) 미충족 | Available / Needs review / Development needed / Not met |
| 읽은 제품 종류 / 읽은 사양 | Detected product type / Detected specs |
| 경쟁 n | Competitor n |
| 단선도 검토 판정 통과 / 확인 / 고칠 점 | Pass / Review (`확인@@review`) / Fix · 규칙에 맞지 않음 = Fix needed |
| 택1 (연결·구성) | Either-or ("Either-or: {name}", "Either-or connection (one of them)", "Either-or configuration") |
| 수요처 | Application (2026-12-03 — "Market" 은 시장 지표와 헷갈려 바꿈) |
| 판매 중 | Available |
| 매뉴얼 / 데이터시트 / 카탈로그 | Manuals / Datasheets / Catalogs (목록·개수 라벨) |
| 전원 (한전 수전) / 한전 수전 | Source (utility incoming) / Utility incoming |
| 전력시장 지표 | Korea power market indicators |
| 기기 | Equipment |
| 제품 | Product |
| 계층 | Layer |
| 단선도(단선결선도) | Single-line diagram |
| 수배전반 | Switchgear |
| 특고압 / 고압 / 저압 | Medium voltage (MV) / High voltage (국내 고압 1–7 kV는 문맥상 MV) / Low voltage (LV) |
| 초고압 | High voltage (HV) · 345 kV 이상은 EHV |
| 분전반 | Panelboard (기기명: Panelboard / distribution board) |
| 저압 배전반 / 저압 수배전반 | LV switchgear (LV switchboard 쓰지 않음) |
| 인버터 (드라이브) | MV drive / LV drive (MV inverter 쓰지 않음) |
| 고장구간자동개폐기 (ASS) | automatic section switch (ASS) |
| MMS | Manual motor starter (MMS) |
| MOF | Combined CT/VT metering unit (MOF) |
| 전력량계 | Energy meter (kWh) |
| 전자개폐기+열동계전기 (MS) | DOL starter (contactor + thermal overload relay) |
| 주변압기 (main-tr) | Power transformer (main) |
| 지락 / 접지 | earth fault / earthed, earthing (계전기 약어 OCGR 등은 그대로) |
| 차단기 | Circuit breaker |
| 변압기 | Transformer |
| 피뢰기 | Surge arrester |
| 계기용 변성기 | Instrument transformer |
| 보호계전기 | Protection relay |
| 입찰 / 뉴스 | Tenders / News (계통도 배지 "Tenders {n}") |
| 정격차단전류 | Rated short-circuit breaking current |
| 정격 단시간 전류 | Rated short-time withstand current (Icw) |
| 정격감도전류 / 누전동작 타입 | Rated residual operating current (IΔn) / Residual current type |
| 정격용량 / 결선방식 / 극수 | Rated power / Wiring system / Number of poles (표 머리글은 `극수@@column` = Poles) |
| 조작전원 / 제어전원 | Control supply voltage |
| 형식 (옵션 축·발주 형식) | Model |
| NNNV급 | NNN V class |
| 사업부 | Business unit |
| 관리자 | Admin |
| 사용법 | Help |
| 넓게 보기 | Wide view |

계층 이름: L1 초고압 발전·송전 = HV generation & transmission · L2 송변전 = Transmission substation · L3 특고압 배전 = MV distribution · L4 수전설비 = Incoming substation · L5 변압 = Transformation · L6 저압 배전 = LV distribution · L7 분전반 및 부하 = Panelboards & loads · MON 감시·제어 = Monitoring & control · REN 신재생·저장 연계 = Renewables & storage

기기 범주: 개폐 Switching · 보호 Protection · 변성 Transformation · 계측 Metering · 제어 Control · 감시 Monitoring · 발전 Generation · 선로 Lines · 부하 Loads · 시스템 Systems

메뉴 이름 규칙 (2026-12-03 정보 구조 정리): 헤더 메뉴 = ☰ 메뉴 = 화면 제목(h1) = 문서 제목(`<title>`) 은 한 이름. 헤더 메뉴는 `'<이름>@@nav'` 키(`fix.json`), 이름을 바꿀 때는 `_overrides.json` 에서 꼬리표 없는 키도 함께 바꾼다(다른 묶음 사전의 옛 값을 덮어씀).

## 5. 범위 밖 (원문 유지)

- 관리자 화면(`/admin`)과 데이터 점검 메시지(`lib/admin`, `lib/integrity`) — 운영 담당 전용.
- 뉴스·입찰 원문(기사 제목·요약), 한전 계획서·시장 보고서 원문, 카탈로그 문서 제목 — 원문 그대로 두고 화면에 "Original (Korean)" 정도로 표시.

## 6. 확인

- `npx tsc --noEmit` 통과, 관련 단위 테스트 통과. 기본 언어는 한국어라 기존 테스트 기대값(한국어)은 바꾸지 않는다.
- 영어가 길어 넘치는 곳은 그 화면 CSS 에서 `:lang(en)` 선택자로 손봐도 된다.

## 7. getData() 밖 데이터

- stages.json, builder-templates.json, market-*.json 처럼 코드에서 직접 import 하는 데이터는 쓰는 자리에서 `localized(json, '<파일명>')` (`src/lib/i18n/overlay.ts`)로 감싼다 — 영어면 `src/data/en/<파일명>.json` 덮어쓰기가 입혀진 값.
- 큰 파일은 나눠 써도 된다: `src/data/en/equipment-types.part1.json`, `...part2.json` (합쳐서 적용).
- specs.json 은 `loadSpecs()` 가 언어별로 덮어쓰기를 입힌다.
