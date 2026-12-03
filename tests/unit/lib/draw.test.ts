/** 단선도 그리기 (src/lib/draw) — 모델·확인 규칙·고치기·예시·제품 목록 */
import { describe, expect, it } from 'vitest';
import specsJson from '../../../src/data/specs.json';
import { getData } from '../../../src/data/load';
import type { ProductSpecs } from '../../../src/lib/schema';
import { PANEL_TYPES, emptyDiagram, makeNode, sideVoltage, type Diagram } from '../../../src/lib/draw/model';
import { validateDiagram, summarizeDiagram, pickTransformer } from '../../../src/lib/draw/validate';
import { addItem, addItems, addNode, applyDFix, connect, diagramBom, fillProducts, insertBetween, removeNode, updateItem } from '../../../src/lib/draw/ops';
import { ampsOptions, itemKA, variantFor } from '../../../src/lib/draw/ratings';
import { balancePhases, circuitAmps, phaseSummary } from '../../../src/lib/draw/load';
import { dropPct, recommendCable, shortCircuitMinMM2, voltageDrop } from '../../../src/lib/draw/cable';
import { panelShortCircuitKA } from '../../../src/lib/draw/validate';
import { ikKA, shortCircuitAt, transformerZ, trTerminalKA } from '../../../src/lib/draw/sc';
import { scheduleCsv, SCHEDULE_HEAD } from '../../../src/lib/draw/schedule';
import { updateEdge, bomByFormat, updateNode } from '../../../src/lib/draw/ops';
import { feederMap, feederPlan, feederVoltageDrop, cumulativeFeederDrop, pinFeederFixes, vdLimitFor } from '../../../src/lib/draw/feeder';
import { downstreamKW, transformerLoadPct } from '../../../src/lib/draw/load';
import { diagramFile, readDiagramFile } from '../../../src/lib/draw/share';
import { splitItem } from '../../../src/lib/draw/ops';
import { PRESETS } from '../../../src/lib/draw/presets';
import { decodeDiagram, encodeDiagram } from '../../../src/lib/draw/share';
import { diagramSvg } from '../../../src/lib/draw/exportSvg';

const specs = new Map(Object.entries((specsJson as { products: Record<string, ProductSpecs> }).products));
const pid = (name: string) => [...getData().productById.values()].find((p) => p.name === name)!.id;
const rules = (d: Diagram) => validateDiagram(d, specs);
const serious = (d: Diagram) => rules(d).filter((i) => i.severity !== 'info');

function chain(...nodes: ReturnType<typeof makeNode>[]): Diagram {
  let d = emptyDiagram('t');
  for (const n of nodes) d = addNode(d, n);
  for (let i = 1; i < nodes.length; i++) d = connect(d, nodes[i - 1].id, nodes[i].id);
  return d;
}

describe('모델', () => {
  it('반 종류 4가지 — 받는 기기는 모두 실제 기기, 기본 구성은 받는 기기 안에서, 주차단기 포함', () => {
    const eq = getData().equipmentTypeById;
    expect(PANEL_TYPES.map((p) => p.id)).toEqual(['mv-swgr', 'lv-swgr', 'panelboard', 'mcc']);
    for (const p of PANEL_TYPES) {
      expect(eq.has(p.id), p.id).toBe(true);
      for (const a of p.accepts) expect(eq.has(a), `${p.id}:${a}`).toBe(true);
      for (const d of p.defaults) expect(p.accepts, `${p.id}:${d.eq}`).toContain(d.eq);
      expect(p.defaults.some((d) => p.main.includes(d.eq)), p.id).toBe(true);
    }
  });
  it('변압기는 선이 붙은 쪽 전압 — 위(1차) 22.9kV, 아래(2차) 380V', () => {
    const tr = makeNode('equipment', 0, 0, 'cast-tr');
    expect(sideVoltage(tr, 'in')).toBe('22.9');
    expect(sideVoltage(tr, 'out')).toBe('0.38');
    expect(pickTransformer('22.9', '0.38')).toBe('cast-tr');
    expect(pickTransformer('154', '22.9')).toBe('main-tr');
    expect(pickTransformer('22.9', '345')).toBe('step-up-tr');
    expect(pickTransformer('22.9', 'dc0.8')).toBe('sst');
  });
});

describe('확인 규칙·고치기', () => {
  it('예시 3종: 제품 채우기 후 오류·경고 0', () => {
    for (const p of PRESETS) {
      const d = fillProducts(p.make(), specs);
      expect(serious(d).map((i) => i.message), p.id).toEqual([]);
    }
  });

  it('22.9kV 반과 380V 반을 바로 이으면 오류 → "사이에 몰드변압기 넣기"로 고치면 사라짐', () => {
    const d = chain(makeNode('source', 0, 0), makeNode('panel', 0, 120, 'mv-swgr'), makeNode('panel', 0, 300, 'lv-swgr'));
    const e = rules(d).find((i) => i.rule === 'DRW-02')!;
    expect(e.severity).toBe('error');
    expect(e.message).toContain('변압기 없이');
    expect(e.fix?.label).toContain('몰드변압기');
    const fixed = applyDFix(d, e.fix!.fix);
    expect(fixed.nodes).toHaveLength(4);
    expect(rules(fixed).filter((i) => i.rule === 'DRW-02')).toEqual([]);
    // 새 변압기는 두 반 사이, 아래 반은 자리를 내준다
    const tr = fixed.nodes.find((n) => n.eq === 'cast-tr')!;
    const lv = fixed.nodes.find((n) => n.eq === 'lv-swgr')!;
    expect(tr.y).toBeLessThan(lv.y);
  });

  it('저압 배전반에 VCB → 오류 + ACB 로 바꾸기, 주차단기를 빼면 경고 + 넣기', () => {
    let d = chain(makeNode('panel', 0, 0, 'lv-swgr'));
    const panel = d.nodes[0];
    d = addItem(d, panel.id, 'vcb');
    const e = rules(d).find((i) => i.rule === 'DRW-06')!;
    expect(e.message).toContain('저압 배전반');
    expect(e.fix?.label).toBe(`${'ACB 기중차단기'}(으)로 바꾸기`);
    // 기본 ACB 를 빼면 주차단기 없음 경고
    const acb = d.nodes[0].items!.find((i) => i.eq === 'acb')!;
    const noMain = applyDFix(d, { type: 'removeItem', node: panel.id, item: acb.id });
    const w = rules(noMain).find((i) => i.rule === 'DRW-07')!;
    expect(w.severity).toBe('warn');
    expect(rules(applyDFix(noMain, w.fix!.fix)).find((i) => i.rule === 'DRW-07')).toBeUndefined();
  });

  it('특고압반 VCB 에 보호계전기가 없으면 경고 → 넣기', () => {
    let d = chain(makeNode('panel', 0, 0, 'mv-swgr'));
    const relay = d.nodes[0].items!.find((i) => i.eq === 'protection-relay')!;
    d = applyDFix(d, { type: 'removeItem', node: d.nodes[0].id, item: relay.id });
    const w = rules(d).find((i) => i.rule === 'DRW-08' && i.severity === 'warn')!;
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-08' && i.severity === 'warn')).toBeUndefined();
  });

  it('비상발전기가 ATS 없이 저압반에 → 경고 → 사이에 저압 ATS 넣기', () => {
    const d = chain(makeNode('equipment', 0, 0, 'emergency-gen'), makeNode('panel', 0, 160, 'lv-swgr'));
    const w = rules(d).find((i) => i.rule === 'DRW-05')!;
    expect(w.fix?.label).toContain('저압 ATS');
    const fixed = applyDFix(d, w.fix!.fix);
    expect(fixed.nodes.some((n) => n.eq === 'lv-ats')).toBe(true);
    expect(rules(fixed).find((i) => i.rule === 'DRW-05')).toBeUndefined();
  });

  it('변압기 2,000kVA 아래 저압반 주차단기가 1,600A 제품이면 경고 → 맞는 제품·옵션으로', () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 2000 };
    let d = chain(tr, makeNode('panel', 0, 160, 'lv-swgr'));
    const panel = d.nodes[1];
    const acb = panel.items!.find((i) => i.eq === 'acb')!;
    d = applyDFix(d, { type: 'setProduct', node: panel.id, item: acb.id, product: pid('Susol Compact ACB') });
    const w = rules(d).find((i) => i.key.endsWith(':09a'))!;
    expect(w.message).toContain('3,039A');
    const fixed = applyDFix(d, w.fix!.fix);
    expect(rules(fixed).find((i) => i.key.endsWith(':09a'))).toBeUndefined();
  });

  it('22.9kV 상자에 17.5kV 제품 → 오류 + 24kV 옵션 제품으로', () => {
    const d = chain(makeNode('source', 0, 0), { ...makeNode('equipment', 0, 120, 'vcb'), product: pid('Metasol VCB') });
    const e = rules(d).find((i) => i.rule === 'DRW-03')!;
    expect(e.fix?.label).toBe('Susol VCB 24kV(으)로 바꾸기');
  });

  it('연결 안 된 상자는 경고, 상자를 지우면 붙은 선도 지워짐, 계전기 같은 신호 기기는 선 없어도 됨', () => {
    let d = chain(makeNode('source', 0, 0), makeNode('panel', 0, 120, 'mv-swgr'));
    d = addNode(d, makeNode('panel', 400, 0, 'lv-swgr'));
    d = addNode(d, makeNode('equipment', 400, 300, 'power-meter'));
    expect(rules(d).filter((i) => i.rule === 'DRW-01')).toHaveLength(1);
    const after = removeNode(d, d.nodes[1].id);
    expect(after.edges).toHaveLength(0);
  });

  it('선 가운데 넣기는 위·아래 상자 사이로 선을 둘로 나눈다', () => {
    const d = chain(makeNode('source', 0, 0), makeNode('panel', 0, 120, 'mv-swgr'));
    const next = insertBetween(d, d.edges[0].id, 'alts');
    expect(next.edges).toHaveLength(2);
    expect(next.nodes).toHaveLength(3);
  });
});

describe('제품 목록·요약', () => {
  it('반 안 품목까지 수량을 합쳐 한 줄씩, 요약은 보유 아닌 기기 수', () => {
    const d = fillProducts(PRESETS[0].make(), specs);
    const bom = diagramBom(d, specs);
    const lv = d.nodes.find((n) => n.eq === 'lv-swgr')!;
    expect(bom.find((r) => r.key === `${lv.id}:${lv.items!.find((i) => i.eq === 'mccb')!.id}`)?.qty).toBe(4);
    const s = summarizeDiagram(d, rules(d));
    expect(s.nodes).toBe(d.nodes.length);
    expect(s.attention).toBe(0);
    expect(s.notOwned).toBeGreaterThan(0); // 전동기·조명 부하 = 사업 범위 밖
  });
});

describe('공유 링크·그림', () => {
  const strip = (d: Diagram) => ({
    nodes: d.nodes.map(({ id: _i, items, ...n }) => ({ ...n, items: items?.map(({ id: _j, ...it }) => it) })),
    edges: d.edges.map((e) => [d.nodes.findIndex((n) => n.id === e.from), d.nodes.findIndex((n) => n.id === e.to)]),
  });
  it('예시 3종: 코드 → 단선도가 같은 배치·구성·선 (이름엔 "(공유)")', () => {
    for (const p of PRESETS) {
      const d = fillProducts(p.make(), specs);
      const back = decodeDiagram(encodeDiagram(d))!;
      expect(back.name).toBe(`${d.name} (공유)`);
      expect(strip(back), p.id).toEqual(strip(d));
      expect(encodeDiagram(d).length, p.id).toBeLessThan(6000);
    }
  });
  it('모르는 기기·반·전압·제품은 버리고 숫자는 범위 안으로, 깨진 코드는 null', () => {
    const d = chain(makeNode('source', 0, 0), makeNode('panel', 0, 120, 'mv-swgr'));
    d.nodes.push({ id: 'x', kind: 'equipment', x: 99999, y: -5, eq: 'nope' });
    d.nodes[1] = { ...d.nodes[1], product: 'P-NOPE', v: 'zz' as never, items: [...d.nodes[1].items!, { id: 'q', eq: 'nope' }] };
    const back = decodeDiagram(encodeDiagram(d))!;
    expect(back.nodes).toHaveLength(2);
    expect(back.nodes[1].product).toBeUndefined();
    expect(back.nodes[1].v).toBeUndefined();
    expect(back.nodes[1].items!.some((i) => i.eq === 'nope')).toBe(false);
    expect(back.edges).toHaveLength(1);
    expect(decodeDiagram('%%%')).toBeNull();
    expect(decodeDiagram(encodeDiagram(d).slice(0, 12))).toBeNull();
  });
  it('그림(SVG): 상자·선·반 안 구성·제목·안내 문구, 오류 선은 빨간 점선, 글자는 이스케이프', () => {
    const d = chain(makeNode('source', 0, 0), makeNode('panel', 0, 120, 'mv-swgr'), { ...makeNode('panel', 0, 300, 'lv-swgr'), label: 'A&B <반>' });
    const svg = diagramSvg(d, rules(d), '2026-11-26');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect((svg.match(/<path /g) ?? []).length).toBe(2);
    expect(svg).toContain('stroke-dasharray="8 5"');
    expect(svg).toContain('ACB');
    expect(svg).toContain('A&amp;B &lt;반&gt;');
    expect(svg).toContain('2026-11-26');
    expect(svg).toContain('설계 검토');
  });
  it('그림(SVG) 기기 상자: 빈 네모 대신 기호, 제품 사진이 있으면 사진 (2026-11-27)', () => {
    const vcb = { ...makeNode('equipment', 0, 0, 'vcb'), product: 'P01062' };
    const tr = makeNode('equipment', 0, 200, 'cast-tr');
    const d = chain(vcb, tr);
    const plain = diagramSvg(d);
    expect(plain).not.toMatch(/<rect x="[^"]+" y="[^"]+" width="24" height="24"/); // 예전 빈 네모 없음
    expect((plain.match(/scale\(/g) ?? []).length).toBe(2); // 두 상자 모두 기호
    const withPhoto = diagramSvg(d, [], '', new Map([['P01062', 'data:image/png;base64,AAAA']]));
    expect(withPhoto).toContain('<image href="data:image/png;base64,AAAA"');
    expect((withPhoto.match(/scale\(/g) ?? []).length).toBe(1); // 사진 없는 변압기만 기호
  });
});

describe('반 안 구성 (회로표)', () => {
  it('분전반: 기본 품목에 정격·극수·회로명, 회로 여러 개 넣기', () => {
    let d = chain(makeNode('panel', 0, 0, 'panelboard'));
    const n = d.nodes[0];
    const main = n.items!.find((i) => i.eq === 'branch-mccb')!;
    expect(main).toMatchObject({ amps: 100, poles: 4 });
    expect(main.name).toBeUndefined();
    expect(n.items!.find((i) => i.eq === 'elcb')).toMatchObject({ amps: 30, poles: 2, name: '회로 1' });
    d = addItems(d, n.id, 'mcb-rcbo', 3);
    const added = d.nodes[0].items!.slice(-3);
    expect(added.map((i) => i.name)).toEqual(['회로 3', '회로 4', '회로 5']);
    expect(added.every((i) => i.amps === 20 && i.poles === 2)).toBe(true);
  });
  it('정격 후보: 분전반용 차단기 50AF 프레임 → 5~50A, 60A 를 고르면 100AF 프레임', () => {
    const p = pid('분전반용 차단기');
    const f50 = variantFor(p, 40, specs)!;
    expect(f50.label).toContain('50AF');
    expect(ampsOptions(p, f50.id, specs)).toEqual([5, 10, 15, 20, 30, 40, 50]);
    expect(variantFor(p, 60, specs)!.label).toContain('100AF');
  });
  it('분기 회로가 주차단기보다 크면 경고 → 주차단기를 올리기', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'panelboard')), specs);
    const n = d.nodes[0];
    const br = n.items!.find((i) => i.eq === 'elcb')!;
    d = updateItem(d, n.id, br.id, { amps: 125, variant: undefined });
    const w = rules(d).find((i) => i.rule === 'DRW-10')!;
    expect(w.message).toContain('125A가 주차단기 100A보다');
    const fixed = applyDFix(d, w.fix!.fix);
    expect(rules(fixed).find((i) => i.rule === 'DRW-10')).toBeUndefined();
  });
  it('고른 정격이 프레임 범위 밖이면 경고 → 맞는 프레임으로', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'panelboard')), specs);
    const n = d.nodes[0];
    const main = n.items!.find((i) => i.eq === 'branch-mccb')!;
    const f30 = variantFor(main.product, 20, specs)!; // 30AF
    d = updateItem(d, n.id, main.id, { variant: f30.id, amps: 100 });
    const w = rules(d).find((i) => i.rule === 'DRW-11')!;
    expect(w.fix?.label).toContain('100AF');
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-11')).toBeUndefined();
  });
  it('변압기 1,000kVA 아래 저압반: 제품 채우기는 주차단기 1,600A, 낮추면 경고 → 올리기', () => {
    let d = fillProducts(chain(makeNode('equipment', 0, 0, 'cast-tr'), makeNode('panel', 0, 160, 'lv-swgr')), specs);
    const n = d.nodes[1];
    const main = n.items!.find((i) => i.eq === 'acb')!;
    expect(main.amps).toBe(1600);
    expect(main.variant).toBeTruthy();
    d = updateItem(d, n.id, main.id, { amps: 800 });
    const w = rules(d).find((i) => i.rule === 'DRW-12')!;
    expect(w.fix?.label).toBe('1600A로 올리기');
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-12')).toBeUndefined();
  });
  it('회로명·프레임·정격·극수는 제품 목록과 공유 코드에 그대로', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'panelboard')), specs);
    const n = d.nodes[0];
    const br = n.items!.find((i) => i.eq === 'elcb')!;
    d = updateItem(d, n.id, br.id, { name: '1층 콘센트' });
    const row = diagramBom(d, specs).find((r) => r.key === `${n.id}:${br.id}`)!;
    expect(row.where).toContain('1층 콘센트');
    expect(row.rating).toMatch(/2P · 30A/);
    const back = decodeDiagram(encodeDiagram(d))!;
    const it = back.nodes[0].items!.find((i) => i.name === '1층 콘센트')!;
    expect(it).toMatchObject({ amps: 30, poles: 2, eq: 'elcb', variant: br.variant });
  });
});

describe('회로 부하·상 배분', () => {
  const it2 = (o: object) => ({ id: Math.random().toString(36), eq: 'elcb', poles: 2 as const, ...o });
  it('전류: 단상 2.2kW ≈ 11.1A, 삼상 10kW ≈ 16.9A (역률 0.9)', () => {
    expect(circuitAmps(it2({ loadKW: 2.2 }))).toBeCloseTo(11.11, 1);
    expect(circuitAmps({ id: 'x', eq: 'mccb', poles: 3, loadKW: 10 })).toBeCloseTo(16.88, 1);
  });
  it('상별 합계·불평형률, 자동 배분으로 30% 이하', () => {
    const items = [it2({ loadKW: 3, phase: 'R' }), it2({ loadKW: 3, phase: 'R' }), it2({ loadKW: 3, phase: 'R' }), { id: 'm', eq: 'mccb', poles: 3 as const, loadKW: 6 }];
    const s1 = phaseSummary(items);
    expect(s1.kW).toEqual({ R: 11, S: 2, T: 2 });
    expect(s1.unbalance).toBeCloseTo((9 / (15 / 3)) * 100, 5);
    const s2 = phaseSummary(balancePhases(items));
    expect(s2.unbalance).toBe(0);
  });
  it('분전반 규칙: 회로 과부하 → 차단기 올리기, 불평형 → 상 자동 배분, 상 전류 > 주차단기 → 주차단기 올리기', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'panelboard')), specs);
    const n = d.nodes[0];
    const [, elcb, mcb] = n.items!;
    d = updateItem(d, n.id, elcb.id, { loadKW: 8, qty: undefined, phase: 'R' }); // 8kW 단상 ≈ 40A > 30A
    const w13 = rules(d).find((i) => i.rule === 'DRW-13')!;
    expect(w13.fix?.label).toBe('차단기를 50A로');
    d = applyDFix(d, w13.fix!.fix);
    d = updateItem(d, n.id, elcb.id, { loadKW: 4 });
    d = updateItem(d, n.id, mcb.id, { loadKW: 4, qty: undefined, phase: 'R' });
    d = addItems(d, n.id, 'mcb-rcbo', 1, { loadKW: 4, phase: 'R' });
    const w14 = rules(d).find((i) => i.rule === 'DRW-14')!;
    expect(w14.fix?.label).toBe('상 자동 배분');
    d = applyDFix(d, w14.fix!.fix);
    expect(rules(d).find((i) => i.rule === 'DRW-14')).toBeUndefined();
    d = updateItem(d, n.id, elcb.id, { loadKW: 30, amps: 160, variant: undefined, phase: 'R' }); // 상 전류 ≈ 152A > 100A
    const w15 = rules(d).find((i) => i.rule === 'DRW-15')!;
    expect(w15.fix?.label).toMatch(/주차단기를 \d+A로/);
    expect(rules(applyDFix(d, w15.fix!.fix)).find((i) => i.rule === 'DRW-15')).toBeUndefined();
  });
  it('수량 4 회로를 나누면 회로 4개 (이름 -1~-4, 같은 제품·정격)', () => {
    let d = chain(makeNode('panel', 0, 0, 'panelboard'));
    const n = d.nodes[0];
    const elcb = n.items!.find((i) => i.eq === 'elcb')!;
    d = updateItem(d, n.id, elcb.id, { qty: 4, name: '콘센트' });
    d = splitItem(d, n.id, elcb.id);
    const parts = d.nodes[0].items!.filter((i) => i.eq === 'elcb');
    expect(parts.map((i) => i.name)).toEqual(['콘센트-1', '콘센트-2', '콘센트-3', '콘센트-4']);
    expect(parts.every((i) => !i.qty && i.amps === 30)).toBe(true);
    expect(new Set(parts.map((i) => i.id)).size).toBe(4);
  });
});

describe('차단용량·전선·전압강하', () => {
  const trLv = () => fillProducts(chain({ ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 }, makeNode('panel', 0, 160, 'lv-swgr'), makeNode('panel', 0, 360, 'panelboard')), specs);
  // 2026-12-03 배전 설계 검토: IEC 60909 간이식(c = 1.05, %R 1%, KT 보정)으로 바꿔 25.3kA(= I₂/%Z) → 약 27.6kA
  it('예상 단락전류는 변압기 바로 아래 반만 (1,000kVA·%Z 6% → 약 27.6kA, IEC 60909 c = 1.05), 그 아래 분전반은 계산 안 함', () => {
    const d = trLv();
    expect(panelShortCircuitKA(d, d.nodes[1].id)).toBeCloseTo(27.6, 1);
    expect(panelShortCircuitKA(d, d.nodes[2].id)).toBeUndefined();
  });
  it('변압기 아래 저압반 분기 MCCB 차단용량이 단락전류보다 작으면 경고 → 맞는 프레임', () => {
    let d = trLv();
    const lv = d.nodes[1];
    const mccb = lv.items!.find((i) => i.eq === 'mccb')!;
    d = updateItem(d, lv.id, mccb.id, { product: pid('Metasol MCCB'), variant: undefined, amps: 30 });
    const mm = productRatingsVariant('Metasol MCCB', '30AF');
    d = updateItem(d, lv.id, mccb.id, { variant: mm });
    const w = rules(d).find((i) => i.rule === 'DRW-16')!;
    expect(w.message).toContain('27.6kA'); // (IEC 60909 간이식, 예전 25.3kA)
    expect(w.fix).toBeDefined();
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-16' && i.item === mccb.id)).toBeUndefined();
  });
  it('권장 전선: 20A → 2.5mm², 100A → 25mm², 1600A → 없음(병렬)', () => {
    expect(recommendCable(20)).toBe(2.5);
    expect(recommendCable(100)).toBe(25);
    expect(recommendCable(1600)).toBeUndefined();
  });
  it('가는 전선 → 경고 → 권장 굵기, 긴 전선 전압강하 5% 초과 → 굵은 전선', () => {
    let d = trLv();
    const pb = d.nodes[2];
    const elcb = pb.items!.find((i) => i.eq === 'elcb')!;
    d = updateItem(d, pb.id, elcb.id, { cable: 2.5 }); // 30A 차단기에 2.5mm²(24A)
    const w17 = rules(d).find((i) => i.rule === 'DRW-17')!;
    expect(w17.fix?.label).toBe('4SQ로');
    d = applyDFix(d, w17.fix!.fix);
    // 4kW 단상 ≈ 20.2A, 100m, 4mm² → ΔU = 2·I·L·(R90·cosφ + X·sinφ) ≈ 9.8% (예전 간이식 35.6·L·I/1000A 는 8.2% — 리액턴스·운전 온도 빠짐)
    d = updateItem(d, pb.id, elcb.id, { lengthM: 100, loadKW: 4 });
    const it = d.nodes[2].items!.find((i) => i.id === elcb.id)!;
    expect(voltageDrop(it)).toBeCloseTo(dropPct(circuitAmps(it), 100, 4, false), 5);
    expect(voltageDrop(it)).toBeCloseTo(9.8, 1);
    // 수용가 변압기가 있으니(고압 수전) 기본 기준은 기타 8% (KEC 232.3.9) — 9.8% 라 여전히 경고
    const w18 = rules(d).find((i) => i.rule === 'DRW-18')!;
    d = applyDFix(d, w18.fix!.fix);
    expect(rules(d).find((i) => i.rule === 'DRW-18')).toBeUndefined();
    const back = decodeDiagram(encodeDiagram(d))!;
    expect(back.nodes[2].items!.find((i) => i.lengthM === 100)).toMatchObject({ cable: d.nodes[2].items!.find((i) => i.id === elcb.id)!.cable });
  });
});

function productRatingsVariant(name: string, label: string): string {
  const s = specs.get(pid(name))!;
  return s.variants!.find((v) => v.label.startsWith(label))!.id;
}

describe('피더·보호협조·회로표', () => {
  // 변압기 → 저압반 → 모선 → 분전반 (모선 → 분전반 선이 피더)
  const build = () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 };
    const lv = makeNode('panel', 0, 160, 'lv-swgr');
    const bus = makeNode('bus', 0, 340);
    const pb = makeNode('panel', 0, 420, 'panelboard');
    return fillProducts(chain(tr, lv, bus, pb), specs);
  };
  it('분전반 단락전류: 피더 정보가 없으면 계산 안 함, 35mm² 50m 넣으면 변압기 바로 아래보다 작게', () => {
    let d = build();
    const pb = d.nodes[3];
    expect(shortCircuitAt(d, pb.id).kind).toBe('missing');
    d = updateEdge(d, d.edges[2].id, { cable: 35, lengthM: 50 });
    const sc = shortCircuitAt(d, pb.id);
    expect(sc.kind).toBe('ok');
    const ka = sc.kind === 'ok' ? sc.ka : 0;
    // 2026-12-03 IEC 60909 간이식: Zt(KT 보정) R 0.00139 · X 0.00823Ω, 전선 R = 0.0178·50/35 = 0.0254Ω(20℃), X = 0.004Ω
    //   → |Z| ≈ 0.0295Ω → Ik = 1.05·380/(√3·|Z|) ≈ 7.8kA (≈ 8kA, 예전 0.0225Ω·mm²/m·c = 1 식은 6.4kA)
    expect(ka).toBeCloseTo(7.8, 1);
    expect(panelShortCircuitKA(d, d.nodes[1].id)).toBeCloseTo(27.6, 1);
  });
  it('보호협조: 하위 주차단기가 보내는 회로보다 크면 경고 → 보내는 회로를 하위 이상(1.0배)으로, 비가 작으면 참고', () => {
    let d = build();
    const lv = d.nodes[1];
    const pb = d.nodes[3];
    const feederItem = lv.items!.find((i) => i.eq === 'mccb')!; // 250A
    d = updateEdge(d, d.edges[2].id, { feeder: feederItem.id });
    d = updateItem(d, lv.id, feederItem.id, { amps: 100 });
    const pbMain = pb.items!.find((i) => i.eq === 'branch-mccb')!;
    d = updateItem(d, pb.id, pbMain.id, { amps: 125 });
    const w = rules(d).find((i) => i.key.endsWith(':19a'))!;
    expect(w.message).toContain('125A가 위쪽');
    // 하위를 낮추면 하위 과부하와 부딪치므로 위쪽 보내는 회로를 하위 주차단기 이상(125×1.0 → 125A)으로 올리는 제안
    // (2026-12-03 배전 설계 검토: 예전 1.6배(→ 200A)는 퓨즈 선택차단 규칙이라 피더·전선을 과하게 키웠다)
    expect(w.fix?.label).toBe('위쪽 회로 1를 125A로 (이 선에 고정)');
    d = applyDFix(d, w.fix!.fix);
    expect(rules(d).find((i) => i.key.endsWith(':19a'))).toBeUndefined();
    // 수량 4 회로였으므로 고치기는 1개를 떼어 125A 로 고정 → 그 고정된 회로를 100A 로 낮춰 비를 줄임 (1.6배 미만은 참고)
    d = updateItem(d, lv.id, d.edges[2].feeder!, { amps: 100 });
    d = updateItem(d, pb.id, pbMain.id, { amps: 75 });
    expect(rules(d).find((i) => i.key.endsWith(':19b'))?.severity).toBe('info');
  });
  it('피더 전선이 보내는 차단기보다 가늘면 경고 → 권장 굵기', () => {
    let d = build();
    const lv = d.nodes[1];
    const feederItem = lv.items!.find((i) => i.eq === 'mccb')!;
    d = updateEdge(d, d.edges[2].id, { feeder: feederItem.id, cable: 16, lengthM: 30 });
    const w = rules(d).find((i) => i.rule === 'DRW-20')!;
    expect(w.fix?.label).toBe('피더 전선 240SQ로'); // 저압반 분기 기본 400A → 240SQ(400A)
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-20')).toBeUndefined();
  });
  it('공유 코드에 피더 전선·길이·보내는 회로', () => {
    let d = build();
    const feederItem = d.nodes[1].items!.find((i) => i.eq === 'mccb')!;
    d = updateEdge(d, d.edges[2].id, { feeder: feederItem.id, cable: 120, lengthM: 30 });
    const back = decodeDiagram(encodeDiagram(d))!;
    const e = back.edges[2];
    expect(e).toMatchObject({ cable: 120, lengthM: 30 });
    expect(back.nodes[1].items!.find((i) => i.id === e.feeder)?.eq).toBe('mccb');
  });
  it('회로표 CSV: 반마다 제목·요약·머리글·회로 행', () => {
    const d = build();
    const csv = scheduleCsv(d, specs, '2026-11-26');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('저압 배전반 (저압 배전반 · 380V');
    expect(csv).toContain('예상 단락전류 약 27.6kA'); // IEC 60909 간이식 (예전 25.3kA)
    expect(csv).toContain('IEC 60909'); // 계산 근거·빠진 것(전동기 기여) 한 줄
    expect(csv.split(SCHEDULE_HEAD.join(',')).length - 1).toBe(2);
    expect(csv).toContain('주,주차단기,ACB 기중차단기');
  });
});

describe('1회차: 부하 합산·변압기 용량·형식 목록·파일', () => {
  const build = () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 300 };
    const lv = makeNode('panel', 0, 160, 'lv-swgr');
    const bus = makeNode('bus', 0, 340);
    const pb = makeNode('panel', 0, 420, 'panelboard');
    const motor = { ...makeNode('equipment', 400, 420, 'motor'), loadKW: 75, qty: 2 };
    let d = fillProducts(chain(tr, lv, bus, pb), specs);
    d = addNode(d, motor);
    d = connect(d, bus.id, motor.id);
    return d;
  };
  it('아래쪽 합산: 분전반 회로 부하 × 수용률 + 전동기 75kW×2, 피더 회로는 이중 합산 안 함', () => {
    let d = build();
    const [tr, lv, , pb] = d.nodes;
    const elcb = pb.items!.find((i) => i.eq === 'elcb')!;
    d = updateItem(d, pb.id, elcb.id, { loadKW: 5, qty: 4 }); // 20kW
    expect(downstreamKW(d, tr.id)).toBeCloseTo(170, 5);
    d = updateNode(d, pb.id, { demand: 0.5 });
    expect(downstreamKW(d, tr.id)).toBeCloseTo(160, 5);
    // 저압반 피더 회로에 부하를 적어도, 분전반으로 가는 선의 보내는 회로로 자동 추정돼 빼고 합산 (중복 없음)
    const feeder = lv.items!.find((i) => i.eq === 'mccb')!;
    d = updateItem(d, lv.id, feeder.id, { loadKW: 10, qty: undefined });
    expect(downstreamKW(d, tr.id)).toBeCloseTo(160, 5);
    // 수량 4 회로 중 분전반·전동기로 가는 2회로가 피더(자동 추정) → 나머지 2회로(20kW)만 합산
    d = updateItem(d, lv.id, feeder.id, { qty: 4 });
    expect(downstreamKW(d, tr.id)).toBeCloseTo(180, 5);
    d = updateEdge(d, d.edges.find((e) => e.to === pb.id)!.id, { feeder: feeder.id });
    expect(downstreamKW(d, tr.id)).toBeCloseTo(180, 5);
  });
  it('변압기 300kVA에 합산 약 189kVA → 부하율 63%, 부하를 늘려 넘으면 경고 → 표준 용량으로', () => {
    let d = build();
    const [tr] = d.nodes;
    expect(transformerLoadPct(d, tr)).toBeCloseTo((150 / 0.9 / 300) * 100, 3);
    const motor = d.nodes.find((n) => n.eq === 'motor')!;
    d = updateNode(d, motor.id, { qty: 4 }); // 300kW → 333kVA
    const w = rules(d).find((i) => i.rule === 'DRW-21' && i.severity === 'warn')!;
    expect(w.fix?.label).toBe('500kVA로 올리기');
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-21' && i.severity === 'warn')).toBeUndefined();
  });
  it('저압반 아래쪽까지 합산한 전류가 주차단기보다 크면 경고', () => {
    let d = build();
    const [, lv] = d.nodes;
    const main = lv.items!.find((i) => i.eq === 'acb')!;
    d = updateItem(d, lv.id, main.id, { amps: 200 });
    const w = rules(d).find((i) => i.rule === 'DRW-22')!;
    expect(w.message).toContain('150kW');
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-22')).toBeUndefined();
  });
  it('형식 문자열과 형식별 합계 (같은 형식은 수량 합산)', () => {
    const d = build();
    const rows = diagramBom(d, specs);
    const mcb = rows.find((r) => r.equipment.startsWith('MCB'))!;
    expect(mcb.format).toMatch(/L-Series MCB · .* · 20A · 2P · \d+kA/);
    const sums = bomByFormat(rows);
    const elcbSum = sums.find((r) => r.equipment.startsWith('ELCB'))!;
    expect(elcbSum.qty).toBe(6);
  });
  it('파일 저장 → 불러오기: 같은 구성(이름에 "(공유)" 없음), 다른 형식·새 버전 파일은 거부', () => {
    const d = build();
    const back = readDiagramFile(diagramFile(d))!;
    expect(back.name).toBe(d.name);
    expect(back.nodes).toHaveLength(d.nodes.length);
    expect(back.nodes.find((n) => n.eq === 'motor')).toMatchObject({ loadKW: 75, qty: 2 });
    expect(readDiagramFile('{"format":"other"}')).toBeNull();
    expect(readDiagramFile(JSON.stringify({ format: 'lse-draw', version: 99, code: 'x' }))).toBeNull();
    expect(readDiagramFile('not json')).toBeNull();
  });
});

describe('2회차 수정: 단상 반·불평형·수용률·전압강하·공유 순번·파일 한도', () => {
  it('220V 반: 주차단기 합산 전류는 단상 식, 불평형 경고 없음', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'panelboard'), { ...makeNode('equipment', 0, 200, 'lighting-outlet'), loadKW: 30 }), specs);
    d = updateNode(d, d.nodes[0].id, { v: '0.22' });
    const w = rules(d).find((i) => i.rule === 'DRW-22')!;
    expect(w.message).toMatch(/약 15\dA/); // 30kW / (220×0.9) ≈ 152A
    const pb = d.nodes[0];
    d = updateItem(d, pb.id, pb.items![1].id, { loadKW: 5, phase: 'R' });
    expect(rules(d).find((i) => i.rule === 'DRW-14')).toBeUndefined();
  });
  it('수용률은 상 전류 규칙에도 같게 적용', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'panelboard')), specs);
    const pb = d.nodes[0];
    d = updateItem(d, pb.id, pb.items![1].id, { loadKW: 30, amps: 160, variant: undefined, phase: 'R', qty: undefined });
    expect(rules(d).find((i) => i.rule === 'DRW-15')).toBeDefined();
    d = updateNode(d, pb.id, { demand: 0.5 });
    expect(rules(d).find((i) => i.rule === 'DRW-15')).toBeUndefined(); // 152A × 0.5 < 100A
  });
  it('MS·EMPR 은 부하를 합산하지 않음 (같은 전동기 중복 방지)', () => {
    const items = [
      { id: 'a', eq: 'mms', poles: 3 as const, loadKW: 11 },
      { id: 'b', eq: 'ms', poles: 3 as const, loadKW: 11 },
      { id: 'c', eq: 'empr', loadKW: 11 },
    ];
    expect(phaseSummary(items).totalKW).toBeCloseTo(11, 5);
  });
  it('부하 없이 길이만 넣으면 전압강하는 참고(정격 기준), 300SQ 넘는 차단기는 한 가닥 굵기를 권하지 않음', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'panelboard')), specs);
    const pb = d.nodes[0];
    d = updateItem(d, pb.id, pb.items![1].id, { lengthM: 200 });
    const i18 = rules(d).find((i) => i.rule === 'DRW-18')!;
    expect(i18.severity).toBe('info');
    expect(i18.message).toContain('차단기 정격 전류로 계산');
  });
  it('공유 코드: 모르는 품목이 빠져도 피더가 원래 회로를 가리킴', () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 };
    let d = fillProducts(chain(tr, makeNode('panel', 0, 160, 'lv-swgr'), makeNode('panel', 0, 360, 'panelboard')), specs);
    const lv = d.nodes[1];
    d = updateNode(d, lv.id, { items: [{ id: 'junk', eq: 'nope' }, ...lv.items!] });
    const mccb = d.nodes[1].items!.find((i) => i.eq === 'mccb')!;
    d = updateEdge(d, d.edges[1].id, { feeder: mccb.id });
    const back = decodeDiagram(encodeDiagram(d))!;
    expect(back.nodes[1].items!.find((i) => i.id === back.edges[1].feeder)?.eq).toBe('mccb');
  });
  it('파일은 공유 링크보다 넉넉한 한도 (긴 이름·라벨 유지), 전압강하 기준도 저장', () => {
    let d = chain({ ...makeNode('panel', 0, 0, 'panelboard'), label: '가'.repeat(50) });
    d = { ...d, name: '나'.repeat(50), vdLimit: 3 };
    const back = readDiagramFile(diagramFile(d))!;
    expect(back.name).toHaveLength(50);
    expect(back.nodes[0].label).toHaveLength(50);
    expect(back.vdLimit).toBe(3);
  });
});

describe('3회차 수정: 피더 후보·단상 피더·가장 나쁜 경로·일괄 제안', () => {
  const mccTree = () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 };
    const mcc = makeNode('panel', 0, 160, 'mcc');
    const motor = { ...makeNode('equipment', 0, 360, 'motor'), loadKW: 7.5 };
    return fillProducts(chain(tr, mcc, motor), specs);
  };
  it('MCC → 전동기 선: 전자개폐기(MS)가 아니라 MMS 를 피더로 추정, 특고압반에서 나가는 선은 추정 안 함', () => {
    const d = mccTree();
    const f = feederMap(d).get(d.edges[1].id)!;
    expect(f.item.eq).toBe('mms');
    const mv = fillProducts(chain(makeNode('source', 0, 0), makeNode('panel', 0, 120, 'mv-swgr'), makeNode('equipment', 0, 300, 'cast-tr')), specs);
    expect(feederMap(mv).size).toBe(0);
  });
  it('220V 로 가는 피더는 단상식 전압강하', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'lv-swgr'), { ...makeNode('equipment', 0, 200, 'lighting-outlet'), loadKW: 4 }), specs);
    d = updateEdge(d, d.edges[0].id, { cable: 4, lengthM: 50 });
    const i = (4000 / (220 * 0.9));
    // 단상 k = 2, R(90℃)·cosφ + X·sinφ (2026-12-03: 예전 간이식 35.6·L·I/1000A 대신)
    expect(feederVoltageDrop(d, d.edges[0])).toBeCloseTo(dropPct(i, 50, 4, false), 5);
    expect(feederVoltageDrop(d, d.edges[0])).toBeCloseTo(4.9, 1);
  });
  it('들어오는 선이 둘이면 간선 강하는 가장 나쁜 경로', () => {
    const a = makeNode('panel', 0, 0, 'lv-swgr');
    const b = makeNode('panel', 300, 0, 'lv-swgr');
    const pb = { ...makeNode('equipment', 0, 300, 'motor'), loadKW: 30 };
    let d = chain(a, pb);
    d = addNode(d, b);
    d = connect(d, b.id, pb.id);
    d = updateEdge(d, d.edges[0].id, { cable: 50, lengthM: 20 });
    d = updateEdge(d, d.edges[1].id, { cable: 16, lengthM: 80 });
    const worst = Math.max(feederVoltageDrop(d, d.edges[0])!, feederVoltageDrop(d, d.edges[1])!);
    expect(cumulativeFeederDrop(d, pb.id)).toBeCloseTo(worst, 6);
  });
  // 2026-12-03 배전 설계 검토: 보내는 회로 = 아래 반 주차단기 이상(1.0배) — 예전 1.6배(160A·70SQ)는 퓨즈 규칙이라 과대
  it('피더 일괄 제안: 분전반 주차단기 100A → 보내는 회로 100A·피더 전선 25SQ, 적용하면 그 회로가 이 선에 고정', () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 };
    let d = fillProducts(chain(tr, makeNode('panel', 0, 160, 'lv-swgr'), makeNode('bus', 0, 340), makeNode('panel', 0, 420, 'panelboard')), specs);
    const e = d.edges[2];
    const plan = feederPlan(d, e)!;
    expect(plan.amps).toBe(100);
    expect(plan.cable).toBe(25); // 100A → 25SQ(허용 101A)
    const fixes = plan.item
      ? [
          { type: 'setItem' as const, node: plan.src.id, item: plan.item.id, patch: { amps: plan.amps } },
          { type: 'setEdge' as const, edge: e.id, patch: { feeder: plan.item.id, cable: plan.cable } },
        ]
      : [{ type: 'addFeeder' as const, node: plan.src.id, edge: e.id, eq: 'mccb', amps: plan.amps, cable: plan.cable }];
    d = applyDFix(d, { type: 'multi', fixes });
    const f = feederMap(d).get(e.id)!;
    expect(f.auto).toBe(false);
    expect(f.item.amps).toBe(100);
    expect(d.edges[2].cable).toBe(25);
  });
  it('보내는 반에 피더 회로가 없으면 보호협조 고치기는 새 피더 회로 넣기', () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 };
    let d = fillProducts(chain(tr, makeNode('panel', 0, 160, 'lv-swgr'), makeNode('panel', 0, 360, 'mcc')), specs);
    const lv = d.nodes[1];
    // 저압반 분기(MCCB)를 모두 빼고 주차단기만 남김 → 피더 자동 추정 불가
    d = updateNode(d, lv.id, { items: lv.items!.filter((i) => i.eq === 'acb').map((i) => ({ ...i, amps: 200 })) });
    const mcc = d.nodes[2];
    d = updateItem(d, mcc.id, mcc.items![0].id, { amps: 400 });
    const w = rules(d).find((i) => i.key.endsWith(':19a'))!;
    expect(w.fix?.label).toContain('400A 피더 회로 넣기'); // 아래 MCC 주차단기 400A × 1.0 (예전 1.6배 → 700A)
    const fixed = applyDFix(d, w.fix!.fix);
    expect(fixed.edges[1].feeder).toBeDefined();
    expect(rules(fixed).find((i) => i.key.endsWith(':19a'))).toBeUndefined();
  });
});

describe('3회차 마무리: 자동 상·수량 회로 고정·새 피더 극수', () => {
  it("상을 '자동'으로 둔 단상 회로는 계산할 때 고르게 나뉘어 불평형 경고 없음", () => {
    const items = [1, 2, 3].map((k) => ({ id: `a${k}`, eq: 'elcb', poles: 2 as const, loadKW: 3 }));
    const s1 = phaseSummary(items);
    expect(s1.kW).toEqual({ R: 3, S: 3, T: 3 });
    expect(s1.unbalance).toBe(0);
  });
  it('수량 4 회로를 피더로 맞추면 1개를 떼어 새 회로로 (나머지 3개는 그대로), 이미 충분하면 고정만', () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 };
    let d = fillProducts(chain(tr, makeNode('panel', 0, 160, 'lv-swgr'), makeNode('bus', 0, 340), makeNode('panel', 0, 420, 'panelboard')), specs);
    const lv = d.nodes[1];
    const mccb = lv.items!.find((i) => i.eq === 'mccb')!; // 400A × 4
    const e = d.edges[2];
    d = applyDFix(d, { type: 'multi', fixes: pinFeederFixes(d, e, lv, { ...mccb, amps: 100 }, 160) });
    // amps 100 < 160 이고 수량 4 → 1개 분리
    const after = d.nodes[1].items!;
    expect(after.find((i) => i.id === mccb.id)!.qty).toBe(3);
    const fid = d.edges[2].feeder!;
    expect(after.find((i) => i.id === fid)).toMatchObject({ eq: 'mccb', amps: 160 });
    const onlyPin = pinFeederFixes(d, e, lv, { ...mccb, amps: 400 }, 160);
    expect(onlyPin).toEqual([{ type: 'setEdge', edge: e.id, patch: { feeder: mccb.id } }]);
  });
  it('새 피더 회로: 아래쪽이 220V 면 2P, 800A 넘으면 ACB', () => {
    let d = fillProducts(chain(makeNode('panel', 0, 0, 'lv-swgr'), { ...makeNode('equipment', 0, 200, 'lighting-outlet'), loadKW: 4 }), specs);
    const lv = d.nodes[0];
    const f1 = pinFeederFixes(d, d.edges[0], lv, undefined, 30)[0];
    expect(f1).toMatchObject({ type: 'addFeeder', poles: 2, eq: 'mccb' });
    const f2 = pinFeederFixes(d, d.edges[0], lv, undefined, 1000)[0];
    expect(f2).toMatchObject({ eq: 'acb' });
  });
});

describe('상자 크기', () => {
  it('사용자 크기는 선 경로·그림·공유 코드에 반영', () => {
    let d = chain(makeNode('panel', 0, 0, 'lv-swgr'), makeNode('equipment', 0, 300, 'mccb'));
    d = updateNode(d, d.nodes[0].id, { w: 320, h: 200 });
    const back = decodeDiagram(encodeDiagram(d))!;
    expect(back.nodes[0]).toMatchObject({ w: 320, h: 200 });
    expect(diagramSvg(d)).toContain('width="320" height="200"');
  });
});

describe('같은 단선도 정리 (dedupeSaved, 2026-11-27)', () => {
  it('이름·내용이 완전히 같으면 하나만 (지금 보던 것 우선), 고친 것·이름 다른 것은 그대로', async () => {
    const { dedupeSaved } = await import('../../../src/lib/draw/store');
    const base = PRESETS[0].make();
    const a = { ...structuredClone(base), id: 'a' };
    const b = { ...structuredClone(base), id: 'b' };
    const c = { ...structuredClone(base), id: 'c' };
    const edited = { ...structuredClone(base), id: 'e', nodes: base.nodes.map((n, i) => (i === 0 ? { ...n, x: n.x + 10 } : n)) };
    const renamed = { ...structuredClone(base), id: 'r', name: '내 단선도' };
    const v = { currentId: 'b', order: ['a', 'b', 'c', 'e', 'r'], diagrams: { a, b, c, e: edited, r: renamed } };
    const { saved, removed } = dedupeSaved(v);
    expect(removed).toBe(2);
    expect(saved.order).toEqual(['b', 'e', 'r']);
    expect(saved.currentId).toBe('b');
    expect(dedupeSaved(saved).removed).toBe(0);
  });
});

describe('선 끝 자리 고정 (2026-12-01 "붙은 곳은 움직이지 않아야")', async () => {
  const { edgeEnds, edgePath } = await import('../../../src/lib/draw/geometry');
  const { connect: conn, moveNode: mv } = await import('../../../src/lib/draw/ops');
  it('상자 끝은 늘 아랫변·윗변 가운데, 모선 쪽 자리는 이을 때 정해져 다른 상자를 옮겨도 그대로', () => {
    const tr = makeNode('equipment', 100, 0, 'cast-tr');
    const bus = makeNode('bus', 0, 300);
    const panel = makeNode('panel', 400, 500, 'lv-swgr');
    let d: Diagram = { ...emptyDiagram('t'), nodes: [tr, bus, panel] };
    d = conn(conn(d, tr.id, bus.id), bus.id, panel.id);
    const eBus = d.edges.find((e) => e.from === bus.id)!;
    expect(eBus.fx).toBeTypeOf('number');
    const before = edgeEnds(d.nodes[1], d.nodes[2], eBus);
    // 아래 반을 옆으로 옮겨도 모선 쪽 붙는 자리(x1)는 그대로
    const d2 = mv(d, panel.id, 700, 520);
    const after = edgeEnds(d2.nodes.find((n) => n.id === bus.id)!, d2.nodes.find((n) => n.id === panel.id)!, d2.edges.find((e) => e.id === eBus.id));
    expect(after.x1).toBe(before.x1);
    // 상자 쪽 끝은 그 상자 윗변 가운데
    const pn = d2.nodes.find((n) => n.id === panel.id)!;
    expect(after.y2).toBe(pn.y);
  });
  it('가운데가 같으면 곧은 선', () => {
    const a = makeNode('source', 100, 0);
    const b = { ...makeNode('equipment', 0, 200, 'cast-tr') };
    const ea = edgeEnds(a, b);
    b.x += ea.x1 - ea.x2;
    expect(edgePath(a, b)).toMatch(/^M[\d.]+,[\d.]+ V[\d.]+$/);
  });
});

describe('연결 안내 (2026-12-01)', async () => {
  const { connectionGuide } = await import('../../../src/lib/draw/guide');
  const { connect: conn } = await import('../../../src/lib/draw/ops');
  it('22.9kV 피뢰기 → 22.9kV 수전은 연결 가능, 380V 모선은 전압이 달라 불가(이유 표시)', () => {
    const src = makeNode('source', 100, 0);
    const tr = makeNode('equipment', 100, 200, 'cast-tr');
    const bus = makeNode('bus', 60, 400);
    const la = makeNode('equipment', 500, 0, 'la');
    let d: Diagram = { ...emptyDiagram('t'), nodes: [src, tr, bus, la] };
    d = conn(conn(d, src.id, tr.id), tr.id, bus.id);
    const g = connectionGuide(d, la.id)!;
    expect(g.ok.map((t) => t.id), JSON.stringify(g)).toContain(src.id);
    const b = g.blocked.find((t) => t.id === bus.id);
    expect(b, JSON.stringify(g)).toBeTruthy();
    expect(b!.reason).toBeTruthy();
  });
});

describe('이중 연결·선 방향 (2026-12-01 "전원이 2개")', async () => {
  const { connectionGuide } = await import('../../../src/lib/draw/guide');
  const { connect: conn } = await import('../../../src/lib/draw/ops');
  it('전원을 받는 상자에서 끌어도 / 아래 상자에서 끌어도 선 방향은 전원 쪽 → 아래', () => {
    const src = makeNode('source', 100, 0);
    const tr = makeNode('equipment', 100, 200, 'cast-tr');
    let d: Diagram = { ...emptyDiagram('t'), nodes: [src, tr] };
    d = conn(d, tr.id, src.id); // 아래 상자에서 시작해도
    expect(d.edges[0]).toMatchObject({ from: src.id, to: tr.id });
  });
  it('이미 전원을 받는 피뢰기는 다른 전원 쪽 상자에 또 이을 수 없음(이중 연결), 잇는 경우 검사 오류 DRW-24', () => {
    const src = makeNode('source', 100, 0);
    const panel = makeNode('panel', 100, 200, 'mv-swgr');
    const la = makeNode('equipment', 500, 400, 'la');
    let d: Diagram = { ...emptyDiagram('t'), nodes: [src, panel, la] };
    d = conn(conn(d, src.id, panel.id), src.id, la.id);
    const g = connectionGuide(d, la.id)!;
    expect(g.ok.map((t) => t.id)).not.toContain(panel.id);
    const twice = conn(d, la.id, panel.id);
    expect(validateDiagram(twice).some((i) => i.rule === 'DRW-24' && i.severity === 'error')).toBe(true);
  });
});

describe('연결 규칙 전수 검토 (2026-12-01): 끝단 기기·전원 기기', async () => {
  const { connectionGuide } = await import('../../../src/lib/draw/guide');
  const { connect: conn } = await import('../../../src/lib/draw/ops');
  const feed = (eq: string) => {
    const src = makeNode('source', 0, 0);
    const tr = makeNode('equipment', 0, 200, 'cast-tr');
    const a = makeNode('equipment', 0, 400, eq);
    let d: Diagram = { ...emptyDiagram('t'), nodes: [src, tr, a] };
    d = conn(conn(d, src.id, tr.id), tr.id, a.id);
    return { d, a };
  };
  it('부하(전동기)·피뢰기 아래에는 반·차단기를 이을 수 없음 (DRW-25)', () => {
    for (const eq of ['motor', 'spd']) {
      const { d, a } = feed(eq);
      const panel = makeNode('panel', 0, 700, 'panelboard');
      const d2 = { ...d, nodes: [...d.nodes, panel] };
      expect(connectionGuide(d2, panel.id)!.ok.map((t) => t.id), eq).not.toContain(a.id);
      // 이으려 해도 방향은 반 → 끝단 기기(끝단 기기는 늘 아래), 이미 전원을 받는 끝단 기기라 이중 연결 오류
      const d3 = conn(d2, a.id, panel.id);
      expect(d3.edges[d3.edges.length - 1], eq).toMatchObject({ from: panel.id, to: a.id });
      expect(validateDiagram(d3).some((i) => i.rule === 'DRW-24' && i.severity === 'error'), eq).toBe(true);
      // 끝단 기기에서 아래로 나가는 선이 이미 있으면(옛 단선도) DRW-25
      const legacy = { ...d2, edges: [...d2.edges, { id: 'x', from: a.id, to: panel.id }] };
      expect(validateDiagram(legacy).some((i) => i.rule === 'DRW-25'), eq).toBe(true);
    }
  });
  it('비상발전기는 어느 쪽에서 이어도 전원 쪽(선의 시작)', () => {
    const { d } = feed('lv-ats');
    const gen = makeNode('equipment', 300, 700, 'emergency-gen');
    const ats = d.nodes[2];
    const d2 = conn({ ...d, nodes: [...d.nodes, gen] }, ats.id, gen.id);
    expect(d2.edges[d2.edges.length - 1]).toMatchObject({ from: gen.id, to: ats.id });
    expect(validateDiagram(d2).some((i) => i.rule === 'DRW-26')).toBe(false);
  });
});

describe('배전 설계 검토 반영 (2026-12-03)', async () => {
  const { buildReview, reviewHtml } = await import('../../../src/lib/draw/review');
  const { diagramBomCsv } = await import('../../../src/lib/draw/ops');
  const { useAudience } = await import('../../../src/lib/audience');

  it('단락전류 IEC 60909 간이식: 1,000kVA %Z 6% 단자 ≈ 27.6kA, 50m·35mm² 아래 ≈ 7.8kA (≈ 8kA)', () => {
    expect(trTerminalKA(1000, 0.38, 6)).toBeCloseTo(27.6, 1);
    const zt = transformerZ(1000, 0.38, 6);
    const ik = ikKA(0.38, { r: zt.r + (0.0178 * 50) / 35, x: zt.x + 0.00008 * 50 });
    expect(ik).toBeCloseTo(7.8, 1);
    expect(ik).toBeGreaterThan(7.5); // 예전 식 6.4kA 보다 큼 (c = 1.05, 20℃ 저항)
  });

  it('전압강하 R·X 식: 400A·100m·240mm² ≈ 2.2%, 100A·50m·35mm² ≈ 1.4% (삼상 380V, cosφ 0.9)', () => {
    expect(dropPct(400, 100, 240, true)).toBeCloseTo(2.2, 1);
    expect(dropPct(100, 50, 35, true)).toBeCloseTo(1.45, 1);
    // 단상은 k = 2, 220V 기준
    expect(dropPct(100, 50, 35, false) / dropPct(100, 50, 35, true)).toBeCloseTo((2 / 220) / (Math.sqrt(3) / 380), 5);
  });

  it('단락 열적 강도(단열): 25kA·0.1초 → 약 55SQ 필요, 피더 전선이 가늘면 DRW-28 경고 → 굵은 전선', () => {
    expect(shortCircuitMinMM2(25)).toBeCloseTo((25000 * Math.sqrt(0.1)) / 143, 6);
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 };
    let d = fillProducts(chain(tr, makeNode('panel', 0, 160, 'lv-swgr'), makeNode('bus', 0, 340), makeNode('panel', 0, 420, 'panelboard')), specs);
    d = updateEdge(d, d.edges[2].id, { cable: 35, lengthM: 20 });
    const w = rules(d).find((i) => i.rule === 'DRW-28')!;
    expect(w.severity).toBe('warn');
    expect(w.fix?.label).toBe('피더 전선 70SQ로'); // 27.6kA → 61SQ 이상 → 70SQ
    expect(rules(applyDFix(d, w.fix!.fix)).find((i) => i.rule === 'DRW-28')).toBeUndefined();
  });

  it('전압강하 기본 기준 (KEC 232.3.9): 수용가 변압기 있으면 조명 6%·기타 8%, 없으면 3%·5%, 100m 넘는 부분 +0.005%/m (최대 +0.5%), 직접 고르면 그 값', () => {
    const hv = chain({ ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 500 }, makeNode('panel', 0, 160, 'lv-swgr'));
    const lv = chain(makeNode('source', 0, 0), makeNode('panel', 0, 160, 'lv-swgr'));
    expect(vdLimitFor(hv)).toBe(8);
    expect(vdLimitFor(hv, { lighting: true })).toBe(6);
    expect(vdLimitFor(lv)).toBe(5);
    expect(vdLimitFor(lv, { lighting: true })).toBe(3);
    expect(vdLimitFor(lv, { lengthM: 160 })).toBeCloseTo(5.3, 6);
    expect(vdLimitFor(lv, { lengthM: 500 })).toBeCloseTo(5.5, 6);
    expect(vdLimitFor({ ...hv, vdLimit: 3 })).toBe(3);
  });

  it('피더 제안: 위쪽이 ACB 면 단한시 지연 0.1초 안내', () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 2000 };
    let d = fillProducts(chain(tr, makeNode('panel', 0, 160, 'lv-swgr'), makeNode('bus', 0, 340), makeNode('panel', 0, 420, 'lv-swgr')), specs);
    const down = d.nodes[3];
    d = updateItem(d, down.id, down.items!.find((i) => i.eq === 'acb')!.id, { amps: 1000 });
    const plan = feederPlan(d, d.edges[2])!;
    expect(plan.amps).toBe(1000);
    expect(plan.stDelay).toBe(0.1);
  });

  it('제품 채우기: 반 안 모든 차단기를 예상 단락전류 이상 차단용량 제품·프레임으로 (주차단기만이 아님)', () => {
    const d = fillProducts(chain({ ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 1000 }, makeNode('panel', 0, 160, 'lv-swgr')), specs);
    const lv = d.nodes[1];
    const isc = panelShortCircuitKA(d, lv.id)!;
    const breakers = lv.items!.filter((i) => ['acb', 'mccb'].includes(i.eq) && i.product);
    expect(breakers.length).toBeGreaterThan(1);
    expect(rules(d).filter((i) => i.rule === 'DRW-16')).toEqual([]);
    for (const b of breakers) expect(itemKA(b, specs)!, b.eq).toBeGreaterThanOrEqual(isc);
  });

  it('DRW-24: ATS 를 저압반의 두 번째 전원으로 이으면 경고 → 상용 선을 ATS 로 옮기기, 절체기 자신은 정상 · DRW-27 절체기 입력은 2개', () => {
    const src = makeNode('source', 0, 0);
    const tr = { ...makeNode('equipment', 0, 120, 'cast-tr'), kVA: 500 };
    const gen = makeNode('equipment', 400, 120, 'emergency-gen');
    const ats = makeNode('equipment', 400, 320, 'lv-ats');
    const lv = makeNode('panel', 0, 520, 'lv-swgr');
    let d: Diagram = { ...emptyDiagram('t'), nodes: [src, tr, gen, ats, lv] };
    d = connect(connect(connect(connect(d, src.id, tr.id), tr.id, lv.id), gen.id, ats.id), ats.id, lv.id);
    const w = rules(d).find((i) => i.rule === 'DRW-24')!;
    expect(w.severity).toBe('warn');
    expect(w.node).toBe(lv.id);
    // 절체기는 입력이 하나뿐이라 DRW-27
    expect(rules(d).some((i) => i.rule === 'DRW-27' && i.node === ats.id)).toBe(true);
    const fixed = applyDFix(d, w.fix!.fix);
    expect(fixed.edges.filter((e) => e.to === lv.id).map((e) => e.from)).toEqual([ats.id]);
    expect(fixed.edges.filter((e) => e.to === ats.id).map((e) => e.from).sort()).toEqual([gen.id, tr.id].sort());
    expect(rules(fixed).find((i) => i.rule === 'DRW-24' && i.severity !== 'info')).toBeUndefined();
    expect(rules(fixed).find((i) => i.rule === 'DRW-27')).toBeUndefined();
    expect(rules(fixed).find((i) => i.rule === 'DRW-24' && i.node === ats.id)?.severity).toBe('info');
  });

  it('DRW-05: 상용 전원도 받는 반에 발전기를 바로 이으면 고치기는 새 ATS 로 두 전원을 함께 받게', () => {
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 500 };
    const gen = makeNode('equipment', 400, 0, 'emergency-gen');
    const lv = makeNode('panel', 0, 200, 'lv-swgr');
    let d: Diagram = { ...emptyDiagram('t'), nodes: [tr, gen, lv] };
    d = connect(connect(d, tr.id, lv.id), gen.id, lv.id);
    const w = rules(d).find((i) => i.rule === 'DRW-05')!;
    const fixed = applyDFix(d, w.fix!.fix);
    const ats = fixed.nodes.find((n) => n.eq === 'lv-ats')!;
    expect(fixed.edges.filter((e) => e.to === lv.id).map((e) => e.from)).toEqual([ats.id]);
    expect(fixed.edges.filter((e) => e.to === ats.id)).toHaveLength(2);
    expect(rules(fixed).filter((i) => ['DRW-05', 'DRW-27'].includes(i.rule) || (i.rule === 'DRW-24' && i.severity !== 'info'))).toEqual([]);
  });

  it('데이터센터 예시: 변압기·비상발전기 → ATS → 저압반 (ATS 가 두 전원을 받음)', () => {
    const d = PRESETS.find((p) => p.id === 'datacenter')!.make();
    const ats = d.nodes.find((n) => n.eq === 'lv-ats')!;
    const lv = d.nodes.find((n) => n.eq === 'lv-swgr')!;
    const name = (id: string) => d.nodes.find((n) => n.id === id)!.eq;
    expect(d.edges.filter((e) => e.to === ats.id).map((e) => name(e.from)).sort()).toEqual(['cast-tr', 'emergency-gen']);
    expect(d.edges.filter((e) => e.to === lv.id).map((e) => e.from)).toEqual([ats.id]);
  });

  it('검토: 부하·전선을 안 넣은 항목은 "해당 없음", 부하 합계는 피더 회로와 아래 부하를 이중으로 더하지 않음', () => {
    const d = fillProducts(PRESETS.find((p) => p.id === 'substation')!.make(), specs);
    const r = buildReview(d, rules(d));
    expect(r.verdict).toBe('pass');
    expect(r.checks.find((c) => c.id === 'load')!.na).toContain('해당 없음');
    expect(r.verdictText).toContain('해당 없음');
    expect(r.checks.find((c) => c.id === 'connect')!.na).toBeUndefined();
    // 피더 회로(부하 10kW 적음) → 아래 전동기 10kW: 합계는 10kW (예전엔 20kW)
    const tr = { ...makeNode('equipment', 0, 0, 'cast-tr'), kVA: 500 };
    const mcc = makeNode('panel', 0, 160, 'mcc');
    const motor = { ...makeNode('equipment', 0, 360, 'motor'), loadKW: 10 };
    let m = fillProducts(chain(tr, mcc, motor), specs);
    const f = feederMap(m).get(m.edges[1].id)!;
    m = updateItem(m, mcc.id, f.item.id, { loadKW: 10, qty: undefined });
    m = updateEdge(m, m.edges[1].id, { feeder: f.item.id });
    expect(buildReview(m, rules(m)).system.loadKW).toBe(10);
  });

  it('검토서·제품 목록 CSV: 라인업 밖 기기는 중립 문구, 고객 보기면 공급 구분 줄·보유 상태 열을 뺌', () => {
    const d = { ...emptyDiagram('t'), nodes: [makeNode('equipment', 0, 0, 'la'), makeNode('equipment', 0, 200, 'mof')] };
    const internal = reviewHtml(d, buildReview(d, rules(d)), '', '2026-12-03');
    expect(internal).not.toContain('자사 미보유');
    expect(internal).toContain('LS 수배전반에 포함해 공급');
    const csvIn = diagramBomCsv(d, diagramBom(d, specs), '2026-12-03');
    expect(csvIn).toContain('보유 상태');
    useAudience.getState().setCustomer(true);
    try {
      const html = reviewHtml(d, buildReview(d, rules(d)), '', '2026-12-03');
      expect(html).not.toContain('LS 수배전반에 포함해 공급');
      expect(html).not.toContain('별도 사양');
      const csv = diagramBomCsv(d, diagramBom(d, specs), '2026-12-03');
      expect(csv).not.toContain('보유 상태');
      expect(csv.split('\r\n').find((l) => l.startsWith('위치'))!.split(',')).toHaveLength(6);
    } finally {
      useAudience.getState().setCustomer(false);
    }
  });
});
