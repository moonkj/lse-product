/**
 * 단선도 그리기 (계통 구성 2026-11-26 3차 고도화) — 데이터 모델.
 * 단선도(Diagram) = 상자(node) + 선(edge). 상자 종류:
 *  - source  : 전원(한전 수전·발전 인입) — 전압만 가짐
 *  - bus     : 모선 — 가로 막대, 여러 선이 붙음
 *  - equipment: 기기 하나 (VCB·변압기·발전기…). 변압기는 1차/2차 전압·용량(kVA)·%Z
 *  - panel   : 반(배전반·수배전반·분전반·MCC) — 안에 품목(items)을 담는다
 * 선은 위(from, 전원 쪽) → 아래(to, 부하 쪽) 방향. 변압기는 from 쪽에 붙으면 2차, to 쪽에 붙으면 1차.
 */
import { eqLabel } from '../labels';
import { t } from '../i18n';
import { getData } from '../../data/load';
import type { Layer } from '../schema';
import { RATED_EQ, defaultRating } from './ratings';

/** 전압 단계 id — 'dc0.8' 은 800V DC */
export type VoltageId = '345' | '154' | '22.9' | '6.6' | '3.3' | '0.38' | '0.22' | 'dc0.8';
export const VOLTAGES: { id: VoltageId; label: string; kV: number; dc?: boolean }[] = [
  { id: '345', label: '345kV', kV: 345 },
  { id: '154', label: '154kV', kV: 154 },
  { id: '22.9', label: '22.9kV', kV: 22.9 },
  { id: '6.6', label: '6.6kV', kV: 6.6 },
  { id: '3.3', label: '3.3kV', kV: 3.3 },
  { id: '0.38', label: '380V', kV: 0.38 },
  { id: '0.22', label: '220V', kV: 0.22 },
  { id: 'dc0.8', label: '800V DC', kV: 0.8, dc: true },
];
export const voltageOf = (id: VoltageId | undefined | null) => VOLTAGES.find((v) => v.id === id);
export const voltageLabel = (id: VoltageId | undefined | null) => voltageOf(id)?.label ?? t('전압 없음');
/** 같은 계통으로 보는 전압 (380/220V 는 한 계통) */
export function sameSystem(a: VoltageId, b: VoltageId): boolean {
  if (a === b) return true;
  const low = new Set<VoltageId>(['0.38', '0.22']);
  return low.has(a) && low.has(b);
}

export interface PanelItem {
  id: string;
  eq: string;
  product?: string;
  qty?: number;
  /** 회로 이름 (예: 1층 전등, 콘센트 A) */
  name?: string;
  /** 제품 옵션(프레임) id — specs.json variants */
  variant?: string;
  /** 정격전류 (A) */
  amps?: number;
  /** 극수 */
  poles?: 1 | 2 | 3 | 4;
  /** 회로 부하 (kW, 회로 1개 기준) */
  loadKW?: number;
  /** 단상 회로가 붙는 상 */
  phase?: 'R' | 'S' | 'T';
  /** 전선 굵기 (mm², 고르지 않으면 권장 굵기) */
  cable?: number;
  /** 전선 길이 (m) — 전압강하 계산 */
  lengthM?: number;
}

export interface DNode {
  id: string;
  kind: 'source' | 'bus' | 'equipment' | 'panel';
  x: number;
  y: number;
  /** 사용자가 붙인 이름 (없으면 기기 이름) */
  label?: string;
  /** 기기 id (equipment) 또는 반 종류 id (panel = mv-swgr·lv-swgr·panelboard·mcc) */
  eq?: string;
  product?: string;
  qty?: number;
  /** 이 상자의 전압 (변압기는 hv/lv 를 씀) */
  v?: VoltageId;
  hv?: VoltageId;
  lv?: VoltageId;
  kVA?: number;
  pctZ?: number;
  /** 상자 너비(px) — 모선은 길이. 없으면 기본 크기 */
  w?: number;
  /** 상자 높이(px) — 없으면 기본 크기 (모선은 고정) */
  h?: number;
  /** 부하 기기 상자의 부하 (kW, 1대 기준) */
  loadKW?: number;
  /** 반의 수용률 (0.1~1, 없으면 1) — 이 반 회로 부하 합에 곱한다 (상 전류·주차단기·위쪽 합산 모두 같은 값) */
  demand?: number;
  items?: PanelItem[];
}

export interface DEdge {
  id: string;
  from: string;
  to: string;
  /** 모선 쪽 끝의 붙는 자리 (모선 왼쪽에서 px) — 한 번 정하면 다른 상자를 움직여도 그대로 (2026-12-01) */
  fx?: number;
  tx?: number;
  /** 피더 전선 굵기 (mm²) — 단락전류·전압강하 */
  cable?: number;
  /** 피더 길이 (m) */
  lengthM?: number;
  /** 위쪽 반에서 이 선으로 보내는 회로(품목 id) — 보호협조 확인 */
  feeder?: string;
}

export interface Diagram {
  id: string;
  name: string;
  /** 전압강하 기준 (%) — 없으면 5 */
  vdLimit?: number;
  nodes: DNode[];
  edges: DEdge[];
  updatedAt: string;
}

export const GRID = 20;
export const snap = (n: number) => Math.round(n / GRID) * GRID;
export const NODE_W = 210;
export const NODE_H = 140;
export const PANEL_W = 250;
export const PANEL_H = 156;
export const BUS_H = 16;
export const BUS_W = 420;
export const SOURCE_W = 200;
export const SOURCE_H = 68;
export const CANVAS_W = 3200;
export const CANVAS_H = 2600;

/** 상자 크기 한도 (사용자가 끌어서 조정) */
export const SIZE_MIN = { w: 100, h: 48 };
export const SIZE_MAX = { w: 720, h: 560 };

export function defaultSize(kind: DNode['kind']): { w: number; h: number } {
  if (kind === 'bus') return { w: BUS_W, h: BUS_H };
  if (kind === 'panel') return { w: PANEL_W, h: PANEL_H };
  if (kind === 'source') return { w: SOURCE_W, h: SOURCE_H };
  return { w: NODE_W, h: NODE_H };
}

export function nodeSize(n: DNode): { w: number; h: number } {
  const def = defaultSize(n.kind);
  if (n.kind === 'bus') return { w: n.w ?? def.w, h: BUS_H };
  return { w: n.w ?? def.w, h: n.h ?? def.h };
}

/** 변압기 기기 — 기본 1차/2차 전압 */
export const TRANSFORMERS: Record<string, { hv: VoltageId; lv: VoltageId; kVA: number }> = {
  'cast-tr': { hv: '22.9', lv: '0.38', kVA: 1000 },
  'oil-tr': { hv: '22.9', lv: '0.38', kVA: 1000 },
  'pole-tr': { hv: '22.9', lv: '0.22', kVA: 100 },
  'main-tr': { hv: '154', lv: '22.9', kVA: 60000 },
  'step-up-tr': { hv: '22.9', lv: '345', kVA: 500000 },
  sst: { hv: '22.9', lv: 'dc0.8', kVA: 1000 },
};
export const isTransformer = (eq?: string) => !!eq && eq in TRANSFORMERS;

/** 선에 붙지 않는 기기 (계전기·계측기·감시 시스템) — 전압·연결 확인을 하지 않음 */
const OFF_LINE = new Set(['protection-relay', 'relay-tx', 'power-meter', 'meter', 'dmc', 'smart-device', 'sas', 'hmi', 'plc', 'servo', 'gearbox', 'care']);
/** 끝단 기기 — 부하와 모선에 곁가지로 붙는 보호·보상 기기. 아래에 다른 상자를 이을 수 없다 (2026-12-01 연결 전수 검토) */
export const TERMINAL_EQ = new Set(['motor', 'lighting-outlet', 'ev-charger', 'it-rack', 'la', 'la-ehv', 'spd', 'capacitor', 'aps']);
/** 전원 기기 — 수전처럼 선의 시작(전원 쪽)이 된다 */
export const POWER_ORIGIN_EQ = new Set(['generator', 'emergency-gen', 'pv']);
export const isOffLine = (eq?: string) => !!eq && (OFF_LINE.has(eq) || getData().equipmentTypeById.get(eq)?.layer === 'MON');

/** 기기 기본 전압 — 계층 기준, 몇몇 기기는 따로 */
const EQ_VOLTAGE: Record<string, VoltageId | null> = {
  generator: '22.9',
  'emergency-gen': '0.38',
  'transmission-line': '345',
  'ehv-gis': '345',
  'la-ehv': '345',
  'ct-pt-ehv': '345',
  hvdc: '345',
  facts: '345',
  'dc-devices': 'dc0.8',
  sscb: 'dc0.8',
  'dc-dc': 'dc0.8',
  ess: 'dc0.8',
  pcs: 'dc0.8',
  pv: 'dc0.8',
  'it-rack': '0.38',
  'lighting-outlet': '0.22',
  panelboard: '0.38',
  microgrid: null,
  'modular-substation': null,
  railway: null,
};
const LAYER_VOLTAGE: Partial<Record<Layer, VoltageId>> = { L1: '345', L2: '154', L3: '22.9', L4: '22.9', L6: '0.38', L7: '0.38' };

export function defaultVoltage(eq: string): VoltageId | undefined {
  if (eq in EQ_VOLTAGE) return EQ_VOLTAGE[eq] ?? undefined;
  if (isOffLine(eq)) return undefined;
  const layer = getData().equipmentTypeById.get(eq)?.layer;
  return layer ? LAYER_VOLTAGE[layer] : undefined;
}

/** 반 종류 — 안에 넣을 수 있는 기기·주차단기·기본 구성 */
export interface PanelType {
  id: string;
  label: string;
  v: VoltageId;
  main: string[];
  accepts: string[];
  defaults: { eq: string; qty?: number }[];
  hint: string;
}
export const PANEL_TYPES: PanelType[] = [
  {
    id: 'mv-swgr',
    get label() { return t('특고압 수배전반'); },
    v: '22.9',
    main: ['vcb'],
    accepts: ['lbs', 'alts', 'la', 'mof', 'vcb', 'protection-relay', 'ct-pt', 'pf', 'vc-vi', 'meter', 'aps'],
    defaults: [{ eq: 'lbs' }, { eq: 'la' }, { eq: 'mof' }, { eq: 'vcb' }, { eq: 'protection-relay' }, { eq: 'ct-pt' }],
    get hint() { return t('22.9kV 수전 — 인입 개폐기·피뢰기·MOF·VCB·보호계전기'); },
  },
  {
    id: 'lv-swgr',
    get label() { return t('저압 배전반'); },
    v: '0.38',
    main: ['acb'],
    accepts: ['acb', 'mccb', 'busway', 'power-meter', 'spd', 'lv-ats', 'sag-protector', 'capacitor'],
    defaults: [{ eq: 'acb' }, { eq: 'mccb', qty: 4 }, { eq: 'power-meter' }, { eq: 'spd' }],
    get hint() { return t('변압기 2차 380V — 주차단기(ACB)·분기 MCCB·계측기·SPD'); },
  },
  {
    id: 'panelboard',
    get label() { return t('분전반'); },
    v: '0.38',
    main: ['branch-mccb', 'mccb'],
    accepts: ['branch-mccb', 'mccb', 'elcb', 'mcb-rcbo', 'spd', 'smart-device'],
    defaults: [{ eq: 'branch-mccb' }, { eq: 'elcb', qty: 6 }, { eq: 'mcb-rcbo', qty: 6 }],
    get hint() { return t('층·구역 380/220V — 분전반 주차단기·누전차단기·MCB'); },
  },
  {
    id: 'mcc',
    get label() { return t('전동기 제어반 (MCC)'); },
    v: '0.38',
    main: ['mccb', 'acb'],
    accepts: ['mccb', 'acb', 'mms', 'ms', 'empr', 'lv-drive', 'soft-starter', 'power-meter'],
    defaults: [{ eq: 'mccb' }, { eq: 'mms', qty: 4 }, { eq: 'ms', qty: 4 }, { eq: 'empr', qty: 4 }],
    get hint() { return t('전동기 피더 — 주 MCCB·MMS·전자개폐기·EMPR·인버터'); },
  },
];
export const panelTypeById = (id?: string) => PANEL_TYPES.find((p) => p.id === id);

let seq = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

/** 새 상자 만들기 */
export function makeNode(kind: DNode['kind'], x: number, y: number, eq?: string): DNode {
  const base = { id: newId(kind[0]), kind, x: snap(x), y: snap(y) };
  if (kind === 'source') return { ...base, v: '22.9', label: t('한전 수전') };
  if (kind === 'bus') return { ...base, v: '0.38', w: BUS_W };
  if (kind === 'panel') {
    const pt = panelTypeById(eq) ?? PANEL_TYPES[1];
    let branch = 0;
    let mainSeen = false;
    const items = pt.defaults.map((d): PanelItem => {
      const isMain = !mainSeen && pt.main.includes(d.eq);
      if (isMain) mainSeen = true;
      return { id: newId('i'), eq: d.eq, ...(d.qty && d.qty > 1 ? { qty: d.qty } : {}), ...defaultRating(pt.id, d.eq, isMain), ...(isMain || !RATED_EQ.has(d.eq) ? {} : { name: t('회로 {n}', { n: ++branch }) }) };
    });
    return { ...base, eq: pt.id, v: pt.v, items };
  }
  const tr = eq ? TRANSFORMERS[eq] : undefined;
  if (tr) return { ...base, eq, hv: tr.hv, lv: tr.lv, kVA: tr.kVA, pctZ: 6 };
  return { ...base, eq, v: eq ? defaultVoltage(eq) : undefined };
}

export function emptyDiagram(name = t('새 단선도')): Diagram {
  return { id: newId('d'), name, nodes: [], edges: [], updatedAt: new Date().toISOString() };
}

export function eqName(id?: string): string {
  if (!id) return '';
  const pt = panelTypeById(id);
  if (pt) return pt.label;
  const e = getData().equipmentTypeById.get(id);
  return e ? eqLabel(e) : id;
}

/**
 * 상자 이름 표시 — 저장된 기본 이름(만들 때 언어로 저장된 '한전 수전' 등)은 지금 언어로.
 * 사용자가 직접 쓴 이름은 사전에 없으므로 그대로 (2026-12-02 영문판: 한국어로 만든 단선도의 '한전 수전'이 영어 화면에 남음)
 */
export const labelText = (label: string): string => t(label);

export function nodeTitle(n: DNode): string {
  if (n.label) return labelText(n.label);
  if (n.kind === 'bus') return t('{v} 모선', { v: voltageLabel(n.v) });
  if (n.kind === 'source') return t('전원');
  if (n.kind === 'panel') return panelTypeById(n.eq)?.label ?? t('반');
  const e = n.eq ? getData().equipmentTypeById.get(n.eq) : undefined;
  return e?.name ?? t('기기');
}

/** 선의 '보내는 반' — 선이 반에서 나오면 그 반, 모선에서 나오면 그 모선을 먹이는 반 */
export function feederSource(d: Diagram, e: DEdge): DNode | undefined {
  const from = d.nodes.find((n) => n.id === e.from);
  if (from?.kind === 'panel') return from;
  if (from?.kind === 'bus') {
    const inc = d.edges.find((x) => x.to === from.id && d.nodes.find((n) => n.id === x.from)?.kind === 'panel');
    return inc ? d.nodes.find((n) => n.id === inc.from) : undefined;
  }
  return undefined;
}

/** 선 양 끝에서 본 상자 전압 — 변압기는 선이 붙은 쪽(1차/2차) */
export function sideVoltage(n: DNode, side: 'out' | 'in'): VoltageId | undefined {
  if (n.kind === 'equipment' && isTransformer(n.eq)) return side === 'out' ? n.lv : n.hv;
  if (n.kind === 'equipment' && isOffLine(n.eq)) return undefined;
  return n.v;
}
