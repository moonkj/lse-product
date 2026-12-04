/** 사고 시뮬레이션 (src/lib/diagram/sim.ts) — 실제 국내 표준 계통도 데이터로 */
import { describe, expect, it } from 'vitest';
import { getData } from '../../../src/data/load';
import { getDiagramModel } from '../../../src/lib/diagram/model';
import { flowDirMap } from '../../../src/lib/diagram/flow';
import { altGroups, isBreaker, protectiveDevices, simulate, type SimGraph } from '../../../src/lib/diagram/sim';

const data = getData();
const model = getDiagramModel(data);
const g: SimGraph = { edges: model.edges, dirs: flowDirMap(data.diagram.edges), eqOf: (id) => model.nodeById.get(id)?.eq };
const S = (...a: string[]) => new Set(a);

describe('사고 시뮬레이션', () => {
  it('평소: 정전 없음, 차단기 판정', () => {
    const r = simulate(g, S(), S());
    expect(r.dead).toEqual([]);
    expect(r.backup).toEqual([]);
    expect(r.nodes.get('n-acb')).toBe('normal');
    expect(isBreaker(model.nodeById.get('n-vcb')!.eq)).toBe(true);
    expect(isBreaker(model.nodeById.get('n-fcl')!.eq)).toBe(false);
    expect(isBreaker(model.nodeById.get('n-cast-tr')!.eq)).toBe(false);
  });
  it('ACB 열기 → 380V 쪽 정전, 비상 부하는 비상발전기+ATS 로 버팀(전환)', () => {
    const r = simulate(g, S('n-acb'), S());
    expect(r.nodes.get('n-acb')).toBe('open');
    expect(r.nodes.get('n-mccb')).toBe('dead');
    expect(r.nodes.get('n-light')).toBe('dead');
    expect(r.nodes.get('n-ats')).toBe('backup');
    expect(r.transferred).toContain('n-ats');
    // 다른 변압기(TR2) 쪽은 그대로
    expect(r.nodes.get('n-busway')).toBe('normal');
  });
  it('VCB 열기 → 수전 하류 전체 정전, UPS 아래(HMI)는 배터리로 버팀', () => {
    const r = simulate(g, S('n-vcb'), S());
    expect(r.nodes.get('n-busway')).toBe('dead');
    expect(r.nodes.get('n-ups')).toBe('backup');
    expect(r.nodes.get('n-hmi')).toBe('backup');
    expect(r.nodes.get('n-mof')).toBe('normal');
  });
  it('조명 사고 → 바로 위 ELCB·MCB 가 트립, 조명만 정전 (분전반은 살아 있음)', () => {
    expect(protectiveDevices(g, 'n-light').sort()).toEqual(['n-elcb', 'n-mcb']);
    const r = simulate(g, S(), S('n-light'));
    expect(r.nodes.get('n-light')).toBe('fault');
    expect(r.tripped.sort()).toEqual(['n-elcb', 'n-mcb']);
    expect(r.nodes.get('n-panel')).toBe('normal');
    expect(r.nodes.get('n-evc')).toBe('normal');
  });
  it('몰드변압기 사고 → 상위 VCB 트립', () => {
    const r = simulate(g, S(), S('n-cast-tr'));
    expect(r.tripped).toEqual(['n-vcb']);
    expect(r.nodes.get('n-acb')).toBe('dead');
  });
  it('택1 구성: 기본은 묶음의 첫 번째(1회선 LBS) — LBS 를 열면 수전 정전, ALTS 는 미설치', () => {
    const r = simulate(g, S('n-lbs'), S());
    expect(r.nodes.get('n-alts')).toBe('unused');
    expect(r.nodes.get('n-mof')).toBe('dead');
    expect(altGroups(g).map((x) => x.options.map((o) => o.node))).toEqual([
      ['n-pole-tr', 'n-pad-tr'], // 2026-12-04 지상변압기 자리 추가
      ['n-lbs', 'n-alts'],
      ['n-vc', 'n-mv-drive', 'n-mv-soft'], // 고압 소프트 스타터 추가
      ['n-ms', 'n-drive', 'n-soft'],
      ['ep-pcs-out', 'n-ren-tr'], // PV·ESS 22.9kV 연계 추가
    ]);
    // 전동기 기동을 인버터로 고르면 MS·소프트스타터는 미설치, 전동기 사고는 인버터만 끊음
    const m = simulate(g, S(), S('n-motor'), { alt: ['n-drive'] });
    expect(m.tripped).toEqual(['n-drive']);
    expect(m.nodes.get('n-ms')).toBe('unused');
  });
  it('2회선 수전(ALTS 선택): LBS 쪽을 막아도 ALTS 쪽으로 계속 공급', () => {
    const r = simulate(g, S('n-lbs'), S(), { alt: ['n-alts'] });
    expect(r.nodes.get('n-mof')).toBe('normal');
    expect(r.dead).toEqual([]);
  });
  // 2026-12-03 배전 설계 검토: 접지 방식 TN 기본 → 배선용 차단기·MMS 도 지락 고장전류로 끊음 (예전 기대값: n-acb)
  it('지락(TN 기본): 분기 MCCB·MMS 가 지락도 끊음 — 주 ACB 는 그대로, 누전 회로(조명)는 ELCB·RCBO 가 끊음', () => {
    const r = simulate(g, S(), S('n-evc'), { faultType: 'ground' });
    expect(r.tripped).toEqual(['n-bmccb']);
    expect(r.nodes.get('n-acb')).toBe('normal');
    const l = simulate(g, S(), S('n-light'), { faultType: 'ground' });
    expect(l.tripped.sort()).toEqual(['n-elcb', 'n-mcb']);
    const m = simulate(g, S(), S('n-motor'), { faultType: 'ground' });
    expect(m.tripped).toEqual(['n-mms']);
    expect(m.nodes.get('n-acb')).toBe('normal');
  });
  it('단락: 차단 능력이 없는 접촉기·개폐기(MS·LBS·자동화개폐기·ALTS·ATS·VC)는 건너뛰고 위쪽 차단기가 끊음', () => {
    // 전동기 단락 → MS(전자개폐기) 가 아니라 MMS
    expect(simulate(g, S(), S('n-motor')).tripped).toEqual(['n-mms']);
    // MOF 단락 → LBS 를 건너뛰어 변전소 22.9kV 피더 차단기
    expect(simulate(g, S(), S('n-mof')).tripped).toEqual(['n-feeder-cb']);
    // 주상변압기 단락 → 자동화개폐기를 건너뛰어 리클로저
    expect(simulate(g, S(), S('n-pole-tr')).tripped).toEqual(['n-recloser']);
    // 비상 부하 단락 → ATS 를 건너뛰어 상용 쪽 ACB·비상발전기 쪽은 상위 보호기기 없음
    expect(simulate(g, S(), S('ep-emergency')).tripped).not.toContain('n-ats');
    for (const id of ['n-ms', 'n-lbs', 'n-auto-sw', 'n-ats', 'n-vc']) expect(protectiveDevices(g, id === 'n-ms' ? 'n-motor' : 'n-mof', undefined, 'short')).not.toContain(id);
  });
  it('배전선로 단락 → 변전소 22.9kV 피더 차단기만 트립 (154kV GIS·주변압기는 그대로)', () => {
    const r = simulate(g, S(), S('n-dline'));
    expect(r.tripped).toEqual(['n-feeder-cb']);
    expect(r.nodes.get('n-gis154')).toBe('normal');
    expect(r.nodes.get('n-main-tr')).toBe('normal');
    expect(r.nodes.get('n-feeder-cb2')).toBe('normal');
  });
  it('ALTS 절체: 상용 회선(e020)을 잃고 예비 피더가 살아 있을 때만 절체, 예비 쪽만 끊기면 절체 아님', () => {
    const lostNormal = simulate(g, S('n-feeder-cb'), S(), { alt: ['n-alts'] });
    expect(lostNormal.transferred).toEqual(['n-alts']);
    expect(lostNormal.nodes.get('n-mof')).toBe('normal');
    expect(lostNormal.timeline.some((s) => s.kind === 'transfer')).toBe(true);
    const lostStandby = simulate(g, S('n-feeder-cb2'), S(), { alt: ['n-alts'] });
    expect(lostStandby.transferred).toEqual([]);
    expect(lostStandby.nodes.get('n-alts')).toBe('normal');
    expect(lostStandby.timeline.some((s) => s.kind === 'transfer')).toBe(false);
    // 두 회선 모두 끊기면 절체할 곳이 없음 → 수전 정전
    const both = simulate(g, S('n-feeder-cb', 'n-feeder-cb2'), S(), { alt: ['n-alts'] });
    expect(both.transferred).not.toContain('n-alts'); // (비상 부하 ATS 는 비상발전기로 절체)
    expect(both.nodes.get('n-mof')).toBe('dead');
  });
  it('차단 실패(후비 보호): 분전반 사고에서 MCCB 실패 → ACB 가 동작, 정전 범위가 넓어짐', () => {
    const normal = simulate(g, S(), S('n-panel'));
    const fail = simulate(g, S(), S('n-panel'), { failPrimary: true });
    expect(normal.tripped).toEqual(['n-mccb']);
    expect(fail.failed).toEqual(['n-mccb']);
    expect(fail.tripped).toEqual(['n-acb']);
    expect(fail.dead.length).toBeGreaterThan(normal.dead.length);
    expect(fail.timeline.map((s) => s.kind)).toEqual(expect.arrayContaining(['fault', 'failed', 'backup-trip']));
  });
  it('마이크로그리드: VCB 를 열어도 380V 모선 쪽은 ESS·태양광으로 비상 공급', () => {
    const off = simulate(g, S('n-vcb'), S());
    const on = simulate(g, S('n-vcb'), S(), { microgrid: true });
    expect(off.nodes.get('n-mccb')).toBe('dead');
    expect(on.nodes.get('n-mccb')).toBe('backup');
    expect(on.nodes.get('n-pv')).not.toBe('dead');
    expect(on.timeline.some((s) => s.kind === 'microgrid')).toBe(true);
  });
  it('타임라인: 수전 정전 → 트립 → UPS 무순단 → 발전기 기동·ATS 절체 순서, 정전 퍼짐 단계', () => {
    const r = simulate(g, S(), S('n-dline'));
    const kinds = r.timeline.map((s) => s.kind);
    expect(kinds[0]).toBe('fault');
    expect(kinds).toEqual(expect.arrayContaining(['trip', 'ups', 'genstart']));
    expect(r.timeline.find((s) => s.kind === 'genstart')!.t).toBeGreaterThan(r.timeline.find((s) => s.kind === 'ups')!.t);
    expect(r.step.get('n-mccb')!).toBeGreaterThan(r.step.get('n-mof') ?? 0);
  });
});

describe('보호협조 곡선 축 (2026-12-03: 같은 전류 축 A, 전압 환산, 후비 보호 도달 여부)', async () => {
  const { tccScale, tccRating } = await import('../../../src/components/diagram/TccChart');
  const curve = (id: string, eq: string, role: 'primary' | 'backup' | 'failed', kind: 'mccb' | 'acb' | 'ocr') => ({ id, label: id, kind, role, rating: tccRating(eq) });
  it('차단 실패 시 후비 ACB: 단락(×20)이면 닿고, 과부하(×3)면 닿지 않음 — 사고 지속', () => {
    const cs = [curve('mccb', 'mccb', 'failed', 'mccb'), curve('acb', 'acb', 'backup', 'acb')];
    const sc = tccScale(cs, 20);
    expect(sc.faultA).toBe(225 * 20);
    expect(sc.items.find((c) => c.id === 'acb')!.tripAt).not.toBeNull();
    const ol = tccScale(cs, 3);
    expect(ol.items.find((c) => c.id === 'acb')!.tripAt).toBeNull();
  });
  it('전압이 다른 기기는 사고 지점 전압으로 환산 (22.9kV 기준 154kV GIS 정격 600A → 약 4,035A)', () => {
    const s = tccScale([curve('vcb', 'vcb', 'primary', 'ocr'), curve('gis', 'gis-154', 'backup', 'ocr')], 20);
    expect(s.vref).toBe(22.9);
    expect(s.items[1].inRef).toBeCloseTo((600 * 154) / 22.9, 6);
    // 변전소 피더 차단기는 수용가 VCB 보다 큰 대표 정격
    expect(tccRating('vcb', 'n-feeder-cb').a).toBeGreaterThan(tccRating('vcb').a);
  });
});
