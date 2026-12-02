/** 경쟁 대응 — 사양으로 자사 대응 제품 찾기 (2026-12-01) */
import { describe, expect, it } from 'vitest';
import { getData, loadSpecs } from '../../../src/data/load';
import { analyzeSpecText, ownFromTitle, parseSpecs, searchBySpec } from '../../../src/lib/counter/spec';

describe('parseSpecs', () => {
  it('A·AF·kA·kV·P·kW·kVA·mA 를 구분해 읽음', () => {
    const r = Object.fromEntries(parseSpecs('MCCB 3P 250A 50kA 690V').map((x) => [x.field, x.value]));
    expect(r).toEqual({ breaking: 50, current: 250, voltage: 690, poles: 3 });
    expect(Object.fromEntries(parseSpecs('VCB 24kV 630A 25kA').map((x) => [x.field, x.value]))).toEqual({ breaking: 25, current: 630, voltage: 24000 });
    expect(parseSpecs('ACB 4000AF').map((x) => x.field)).toEqual(['frame']);
    expect(parseSpecs('인버터 37kW').map((x) => [x.field, x.value])).toEqual([['power', 37]]);
    expect(parseSpecs('ELCB 30mA').map((x) => [x.field, x.value])).toEqual([['sensitivity', 30]]);
    expect(parseSpecs('몰드변압기 2MVA').map((x) => [x.field, x.value])).toEqual([['capacity', 2000]]);
  });
});

describe('searchBySpec (실제 사양 데이터)', async () => {
  const specs = await loadSpecs();
  const data = getData();
  it('ACB 4000A 85kA → 대응 가능 제품 있음', () => {
    const s = searchBySpec('ACB 4000A 85kA', specs, data);
    expect(s.equipment.map((e) => e.id)).toContain('acb');
    expect(s.results.some((r) => r.verdict === 'ok')).toBe(true);
  });
  it('ACB 20000A → 자사 대응 불가 (모두 미충족)', () => {
    const s = searchBySpec('ACB 20000A', specs, data);
    expect(s.results.length).toBeGreaterThan(0);
    expect(s.results.every((r) => r.verdict === 'fail')).toBe(true);
  });
  it('ACB 8000A → 가장 가까운 것은 정격전류가 가장 큰 옵션 (미충족끼리 가까운 순)', () => {
    const s = searchBySpec('ACB 8000A', specs, data);
    const maxOf = (r: (typeof s.results)[number]) => Number(r.options[0].checks[0].have!.replace(/[^\d.]/g, ''));
    const first = maxOf(s.results[0]);
    for (const r of s.results) expect(maxOf(r)).toBeLessThanOrEqual(first);
    expect(first).toBeGreaterThanOrEqual(5000);
  });
});

describe('자사 라인업에 없는 제품 (정류기)', async () => {
  const { analyzeSpecText } = await import('../../../src/lib/counter/spec');
  const specs = await loadSpecs();
  it('렉티파이어 사양서 → 개발 필요, DC 스위치 등 함께 나온 제품은 대응 제품이 아님', () => {
    const text = ['Rectifier (정류기) 사양서', 'DC power output 125V 200A', 'AC input 380V 3P', 'DC switch disconnector 포함'].join(String.fromCharCode(10));
    const { items } = analyzeSpecText(text, specs, getData());
    expect(items.length).toBeGreaterThan(0);
    for (const it of items.filter((i) => i.search.notInLineup.length > 0)) expect(it.verdict).toBe('dev');
    expect(items.some((i) => i.search.notInLineup.some((k) => k.id === 'rectifier'))).toBe(true);
    // 'DC power output 125V 200A' 줄도 정류기 사양 → 개발 필요 (DC 스위치 디스커넥터로 대응 가능이라 하지 않음)
    expect(items.every((i) => i.verdict === 'dev')).toBe(true);
  });
  it('견적 목록에 정류기와 ACB 가 섞여 있으면 ACB 줄은 그대로 판단', () => {
    const { items } = analyzeSpecText(['정류기 125V 200A 1EA', 'ACB 4P 4000A 100kA 2EA'].join(String.fromCharCode(10)), specs, getData());
    expect(items.map((i) => i.verdict)).toEqual(['dev', 'ok']);
  });
  it('렉티파이어 한 줄 입력 → 개발 필요', () => {
    const [it] = analyzeSpecText('렉티파이어 125V 100A', specs, getData()).items;
    expect(it.verdict).toBe('dev');
  });
});

describe('사양서·카탈로그 한 부 (문서 모드)', async () => {
  const { analyzeSpecText } = await import('../../../src/lib/counter/spec');
  const specs = await loadSpecs();
  it('자사 소프트 스타터 카탈로그 → 주 제품 소프트 스타터, 개발 필요라 단정하지 않음(확인 필요), 우연히 나온 전동기 줄은 항목이 아님', () => {
    const lines = ['Low Voltage Soft Starter', 'LVSS 시리즈', 'Soft Starter 사용 장점', '• Energy Cost 저감 전동기 효율 향상 • DIN rail (60A까지)', '모터 전압 2.3-13.8 kV', 'LV SSC Series (200~575Vac 18~200A)', 'LV SSM Series (200~690Vac 24~1250A)'];
    for (let i = 0; i < 30; i++) lines.push(`정격 표 ${i}`);
    const a = analyzeSpecText(lines.join(String.fromCharCode(10)), specs, getData());
    expect(a.mode).toBe('document');
    expect(a.why).toContain('소프트 스타터');
    expect(a.items).toHaveLength(1);
    expect(a.items[0].search.equipment.map((e) => e.id)).toEqual(['soft-starter']);
    expect(a.items[0].verdict).not.toBe('dev');
  });
});

describe('정류기 — 철도 직류 전력설비는 자사 공급 (공식 제품 페이지)', async () => {
  const { analyzeSpecText } = await import('../../../src/lib/counter/spec');
  const specs = await loadSpecs();
  it('도시철도 DC 정류기 → 라인업 밖 아님 (철도 전력공급 시스템), 일반 렉티파이어는 개발 필요', () => {
    const [a] = analyzeSpecText('도시철도 DC 정류기 1500V 4000A', specs, getData()).items;
    expect(a.search.notInLineup).toEqual([]);
    expect(a.search.equipment.map((e) => e.id)).toContain('railway');
    const [b] = analyzeSpecText('렉티파이어 125V 200A', specs, getData()).items;
    expect(b.verdict).toBe('dev');
  });
});


// 2026-12-02 사용자: 자사 카탈로그를 넣었는데 대응 제품이 없다고 나옴 → 자사 카탈로그·매뉴얼이면 그 자사 제품이 대응 제품
describe('자사 카탈로그·매뉴얼 판단', () => {
  const body = (n: number) => Array.from({ length: n }, (_, i) => `Section ${i + 1} general description of the product family and accessories`).join('\n');
  it('파일명에 자사 제품명 → 대응 가능 + 그 제품', async () => {
    const specs = await loadSpecs();
    const text = ['Air Circuit Breaker', 'Rated current 8000A', 'Breaking capacity 150kA', body(90)].join('\n');
    const a = analyzeSpecText(text, specs, getData(), { title: '[Susol ACB] Catalog EN 202301' });
    expect(a.mode).toBe('document');
    expect(a.own?.by).toBe('name');
    expect(a.own?.eq.id).toBe('acb');
    expect(a.own!.products.length).toBeGreaterThan(0);
    expect(a.items[0].verdict).toBe('ok');
  });
  it('제품명 없이 자사 누리집 주소 → 자사 자료(brand), 한 번 언급(동등 이상)은 아님', async () => {
    const specs = await loadSpecs();
    const doc = ['Air Circuit Breaker catalog', 'Rated current 8000A 150kA', body(90)].join('\n');
    const own = analyzeSpecText(`${doc}\nwww.ls-electric.com`, specs, getData(), { title: 'catalog' });
    expect(own.own?.by).toBe('brand');
    expect(own.items[0].verdict).toBe('ok');
    const other = analyzeSpecText(`${doc}\nLS ELECTRIC 동등 이상`, specs, getData(), { title: '입찰 사양서' });
    expect(other.own).toBeUndefined();
  });
  it('글자 없는 PDF: 파일명으로 자사 제품 (GIMAC-B 매뉴얼 → GIMAC-B), 자사 제품명이 없으면 없음', () => {
    const o = ownFromTitle('[GIMAC-B MAIN] Manual EN 202206', getData());
    expect(o?.products.map((p) => p.name).join(',')).toContain('GIMAC-B');
    expect(ownFromTitle('scan 20261201', getData())).toBeUndefined();
  });
});

// 2026-12-02 페르소나 검토: 감도전류가 A 로 적힌 카탈로그(0.03/0.1/0.3/0.5 A)를 mA 로 읽지 못해 30mA 누전차단기가 '개발 필요'로 나오던 문제
describe('감도전류 단위', () => {
  it('ELCB/RCCB 4P 63A 30mA → 개발 필요 아님, 30mA 충족 제품 있음', async () => {
    const specs = await loadSpecs();
    for (const q of ['ELCB 4P 63A 30mA', 'RCCB 4P 63A 30mA']) {
      const s = searchBySpec(q, specs, getData());
      const a = analyzeSpecText(q, specs, getData());
      expect(a.items[0].verdict, q).not.toBe('dev');
      const sens = s.results.flatMap((r) => r.options.flatMap((o) => o.checks)).filter((c) => c.field === 'sensitivity');
      expect(sens.some((c) => c.verdict === 'ok'), q).toBe(true);
    }
  });
});
