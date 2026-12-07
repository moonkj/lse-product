/** 계통 종류: 미국(UL) — src/data/diagram-us.json · 미국 시장 제품 기준 표시·보유 (2026-12-07) */
import { describe, expect, it } from 'vitest';
import { getData, resolveProducts } from '../../../src/data/load';
import { GRID_LABELS, gridOfNode, parseGrid } from '../../../src/lib/diagram/grid';
import { getDiagramModel } from '../../../src/lib/diagram/model';
import { dataForGrid, isUsMarketProduct, usEquipment } from '../../../src/lib/diagram/market';
import { diagramHref } from '../../../src/lib/pages/catalog';
import { Collector } from '../../../src/lib/integrity';
import { diagramRules } from '../../../src/lib/integrity/diagram';

const data = getData();

describe('미국(UL) 계통', () => {
  it('주소 ?grid=us, 이름, us- 노드 판별, 링크', () => {
    expect(parseGrid('us')).toBe('us');
    expect(GRID_LABELS.us).toBe('미국(UL)');
    expect(gridOfNode('us-acb')).toBe('us');
    expect(diagramHref('us-acb')).toBe('/?grid=us&node=us-acb');
  });

  it('계통도: 노드 id 는 모두 us-, 13.8kV 수전 → 480Y/277V → 208Y/120V, UL 주요 기기', () => {
    const d = data.diagramUs;
    expect(d.nodes.every((n) => n.id.startsWith('us-'))).toBe(true);
    const eqs = new Set(d.nodes.map((n) => n.equipmentTypeId).filter(Boolean));
    for (const id of ['mv-swgr', 'vcb', 'oil-tr', 'cast-tr', 'lv-swgr', 'acb', 'mccb', 'lv-ats', 'emergency-gen', 'mcc', 'panelboard', 'lv-drive', 'soft-starter', 'pv', 'pcs', 'ess', 'ev-charger'])
      expect(eqs.has(id), id).toBe(true);
    expect(d.layers.find((l) => l.id === 'L4')!.voltage).toContain('13.8kV');
    expect(d.nodes.some((n) => n.ref && n.label?.includes('208Y/120V'))).toBe(true);
  });

  it('전력회사 쪽 L1~L3: 발전·송전 → 송변전 → 배전, 미국 시장 제품(GIS·변압기·발전기용 VCB) 표시', () => {
    const d = data.diagramUs;
    expect(d.layers.map((l) => l.id).slice(0, 3)).toEqual(['L1', 'L2', 'L3']);
    const eqs = new Set(d.nodes.map((n) => n.equipmentTypeId).filter(Boolean));
    for (const id of ['generator', 'gcb', 'step-up-tr', 'ehv-gis', 'gis-154', 'main-tr', 'dist-line', 'recloser', 'pad-tr', 'pole-tr']) expect(eqs.has(id), id).toBe(true);
    const adj = usEquipment(data);
    for (const id of ['gcb', 'ehv-gis', 'gis-154', 'main-tr', 'pad-tr']) expect(adj.get(id)!.us, id).toBeGreaterThan(0);
    expect(adj.get('recloser')!.eq.coverage).toBe('missing');
    // 배전선로(리클로저) → 수용가 인입(부하개폐기)
    expect(d.edges.some((e) => e.from === 'us-recloser' && e.to === 'us-lbs')).toBe(true);
  });

  it('미국에서만 다르게 보는 기기: 765kV 메모 기기는 보유, 분전반용 차단기는 UL489 제품으로 보유', () => {
    const adj = usEquipment(data);
    for (const id of ['step-up-tr', 'ehv-gis']) {
      expect(data.equipmentTypeById.get(id)!.coverage, id).toBe('partial');
      expect(adj.get(id)!.eq.coverage, id).toBe('owned');
      expect(adj.get(id)!.eq.gapNote ?? '', id).not.toContain('765kV 미대응,');
    }
    const br = adj.get('branch-mccb')!;
    expect(br.eq.coverage).toBe('owned');
    expect(br.eq.productIds).toEqual(expect.arrayContaining(['P01022', 'P02209', 'P03087']));
    expect(br.eq.productIds).not.toContain('P02208'); // BK63H = UL1077 보조보호기
    expect(resolveProducts(br.eq, data).every(isUsMarketProduct)).toBe(true);
  });

  it('보조 계통도 검사 오류 0', () => {
    const c = new Collector();
    diagramRules(c, data.diagramUs, data.equipmentTypes, { auxiliary: true });
    expect(c.result().errors).toEqual([]);
  });

  it('미국 시장 제품만 보이고, 미국 제품이 없는 보유 기기는 미보유', () => {
    const adj = usEquipment(data);
    // 배선용차단기: Susol UL MCCB 등 미국 제품만
    const mccb = adj.get('mccb')!;
    expect(mccb.us).toBeGreaterThan(0);
    expect(resolveProducts(mccb.eq, data).every(isUsMarketProduct)).toBe(true);
    expect(mccb.eq.coverage).toBe('owned');
    // 전동기 제어반(MCC): 국내 보유지만 미국 시장 제품 없음 → 미보유
    const mcc = adj.get('mcc')!;
    expect(data.equipmentTypeById.get('mcc')!.coverage).toBe('owned');
    expect(mcc.us).toBe(0);
    expect(mcc.eq.coverage).toBe('missing');
    expect(mcc.eq.gapNote).toContain('미대응');
    // 원본 데이터는 그대로
    expect(resolveProducts(data.equipmentTypeById.get('mccb')!, data).length).toBeGreaterThan(mccb.us);
  });

  it('모델·보유 집계는 미국 기준, 다른 계통은 그대로', () => {
    const us = getDiagramModel(data, 'us');
    const std = getDiagramModel(data, 'std');
    const mccNode = us.nodes.find((n) => n.eq.id === 'mcc')!;
    expect(mccNode.coverage).toBe('missing');
    expect(std.nodes.find((n) => n.eq.id === 'mcc')!.coverage).toBe('owned');
    expect(dataForGrid(data, 'std')).toBe(data);
    expect(dataForGrid(data, 'us')).toBe(dataForGrid(data, 'us'));
  });

  it('누락 제품 추가: 열동형 과부하 계전기(US-1677)·SCADA(US-1727)', () => {
    expect(resolveProducts(data.equipmentTypeById.get('ms')!, data).map((p) => p.id)).toContain('US-1677');
    expect(resolveProducts(data.equipmentTypeById.get('scada')!, data).map((p) => p.id)).toContain('US-1727');
  });
});
