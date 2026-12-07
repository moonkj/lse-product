/**
 * 경쟁 대응 — 자사가 대응하지 못하거나 일부만 대응하는 기기의 상세 (2026-12-02 사용자:
 * "기사 분석해서 자사 대응 가능 및 불가능 제품 표기를 하고 있는데 불가능 제품을 좀 더 상세히")
 *  · 왜 대응이 안 되는지 (보유 판정과 근거·확인일)
 *  · 그래도 할 수 있는 대응 방안 (계열사·수배전반에 넣어 공급·조달·개발 검토)
 *  · 같은 계통에서 이어지는 자사 보유 기기 (계통도 연결선 기준) — 같은 현장에 함께 제안
 *  · 개발·조달할 때 확인할 사양 (기기 설명의 '선정 포인트')
 */
import { getData, getSourceData, type AppData } from '../../data/load';
import type { Coverage } from '../schema';
import { t, tTable } from '../i18n';
import { ADJACENT, adjacentRole } from './match';

/** 대응 수준 — 일부 대응 / 다른 경로로 공급 / 개발 중 / 대응 불가 / 사업 범위 밖 */
export type GapLevel = 'partial' | 'alternative' | 'developing' | 'none' | 'out';

export const GAP_LEVEL_LABEL: Record<GapLevel, string> = tTable({
  partial: '일부만 대응',
  alternative: '자사 단품 없음 — 다른 경로로 공급',
  developing: '자사 개발 중 — 아직 판매 전',
  none: '대응 불가 — 조달 또는 개발 필요',
  out: '자사 사업 범위 밖',
});

const LEVEL_OF: Partial<Record<Coverage, GapLevel>> = {
  partial: 'partial',
  affiliate: 'alternative',
  sourced: 'alternative',
  developing: 'developing',
  missing: 'none',
  na: 'out',
};

/** 대응이 어려운 순서 (불가 → 범위 밖 → 개발 중 → 다른 경로 → 일부) */
export const GAP_ORDER: GapLevel[] = ['none', 'out', 'developing', 'alternative', 'partial'];

export interface GapNeighbor {
  eq: string;
  name: string;
  products: number;
}

export interface GapDetail {
  eq: string;
  name: string;
  coverage: Coverage;
  level: GapLevel;
  /** 대응이 안 되는(제한되는) 이유 */
  reason: string;
  /** 그래도 할 수 있는 대응 방안 */
  options: string[];
  /** 같은 계통에서 이어지는 자사 보유 기기 */
  neighbors: GapNeighbor[];
  /** 이웃 기기가 어떻게 함께 쓰이는지 (사업 범위 밖 기기만, 사전 adjacentRole) */
  neighborRole?: string;
  /** 개발·조달할 때 확인할 사양 */
  checkSpec?: string;
  /** 판정 근거 한 줄 (확인한 곳·날짜) */
  basis?: string;
}

/** 받침 있으면 '이', 없으면 '가' */
const iga = (w: string) => {
  const c = w.charCodeAt(w.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? '이' : '가';
};

const SUPPLY_TEXT: Record<string, string> = {
  'not-offered': '공식 자료에서 자사 제품을 찾지 못했습니다.',
  unknown: '자사 공식 제품 메뉴에 없습니다.',
};

/** 계통도(일반·데이터센터·미국) 연결선으로 이어진 기기 id */
function linkedEquipment(eq: string, data: AppData): string[] {
  const out: string[] = [];
  for (const d of [data.diagram, data.diagramDc, data.diagramUs].filter(Boolean)) {
    const eqOf = new Map(d.nodes.map((n) => [n.id, (n as { equipmentTypeId?: string }).equipmentTypeId]));
    for (const e of d.edges) {
      const a = eqOf.get(e.from);
      const b = eqOf.get(e.to);
      if (a === eq && b && b !== eq) out.push(b);
      if (b === eq && a && a !== eq) out.push(a);
    }
  }
  return out;
}

function neighborsOf(eq: string, data: AppData): GapNeighbor[] {
  const ids = [...(ADJACENT[eq] ?? []), ...linkedEquipment(eq, data)];
  const seen = new Set<string>();
  const out: GapNeighbor[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const e = data.equipmentTypeById.get(id);
    if (!e || (e.coverage !== 'owned' && e.coverage !== 'partial')) continue;
    out.push({ eq: id, name: e.name, products: (e.productIds ?? []).length });
  }
  return out.slice(0, 6);
}

/** 한 기기의 대응 불가·제한 상세. 자사 보유(owned) 기기면 undefined */
export function gapDetail(eq: string, data: AppData = getData()): GapDetail | undefined {
  const e = data.equipmentTypeById.get(eq);
  if (!e) return undefined;
  const level = LEVEL_OF[e.coverage];
  if (!level) return undefined;
  // 개요 항목은 한국어 원문 이름으로 찾고(영어판은 이름도 영어), 글자는 지금 언어 데이터의 같은 자리에서
  const srcPoints = (getSourceData().equipmentTypeById.get(eq) ?? e).overview?.points ?? [];
  const point = (label: string) => {
    const i = srcPoints.findIndex((p) => p.label === label);
    return i >= 0 ? e.overview?.points[i]?.text : undefined;
  };
  const ga = e.gapAssessment;
  const neighbors = neighborsOf(eq, data);
  const products = (e.productIds ?? []).length;
  let reason: string;
  const options: string[] = [];
  switch (e.coverage) {
    case 'partial':
      reason = e.gapNote ?? t('자사 라인업이 이 제품군의 일부 정격·용도만 다룹니다.');
      options.push(
        products
          ? t("사양이 보유 범위 안이면 자사 제품 {n}개로 대응 — 아래 '사양으로 자사 대응 제품 찾기'에서 확인", { n: products })
          : t("사양이 보유 범위 안이면 자사 제품으로 대응 — 아래 '사양으로 자사 대응 제품 찾기'에서 확인"),
      );
      options.push(t('보유 범위를 벗어나면 조달 또는 개발을 사업부와 검토'));
      break;
    case 'affiliate':
      reason = e.affiliateName
        ? t('자사는 만들지 않고 계열사 {name}{p} 공급하는 제품입니다.', { name: e.affiliateName, p: iga(e.affiliateName) })
        : t('자사는 만들지 않고 계열사가 공급하는 제품입니다.');
      options.push(e.affiliateName ? t('계열사({name})와 공동 제안', { name: e.affiliateName }) : t('계열사와 공동 제안'));
      if (neighbors.length) options.push(t('이어지는 자사 기기는 자사 제품으로 함께 제안'));
      break;
    case 'sourced':
      reason = point('패널 구성') ?? t('자사 수배전반을 구성할 때 타사 조달품을 넣어 공급합니다.');
      options.push(t('자사 수배전반에 넣어 함께 공급 (단품 판매는 아님)'));
      options.push(t('단품만 경쟁하는 입찰이면 대응이 어려움 — 수배전반 일괄 발주로 유도'));
      break;
    case 'developing':
      reason = e.gapNote ?? t('개발 중인 제품으로, 아직 판매 라인업에 없습니다.');
      options.push(t('출시 일정과 시제품 사양을 사업부에 확인'));
      options.push(t('출시 전에는 기존 자사 제품 조합으로 대신할 수 있는지 검토'));
      break;
    case 'missing':
      reason = e.gapNote ?? t(SUPPLY_TEXT[ga?.supplyMode ?? 'unknown'] ?? SUPPLY_TEXT.unknown);
      options.push(t('협력사 제품을 조달해 자사 수배전반·시스템과 함께 일괄 제안'));
      options.push(t('같은 수요가 반복되면 사업부에 신규 개발 검토 요청'));
      break;
    default: // na
      reason = t('자사가 다루지 않는 제품군입니다 (경쟁 대상 아님).');
      options.push(neighbors.length ? t('함께 쓰는 자사 제품으로 같은 현장에 제안') : t('같은 현장의 다른 자사 제품으로 접근'));
  }
  if (neighbors.length && e.coverage !== 'na' && e.coverage !== 'affiliate') options.push(t('같은 계통에 이어지는 자사 기기는 자사 제품으로 함께 제안'));
  let basis: string | undefined;
  if (ga) {
    const note = ga.evidence?.[0]?.note;
    const who = [ga.verifiedBy, ga.verifiedAt].filter(Boolean).join(' ');
    basis = [note, who && t('{who} 확인', { who }), ga.confidence !== 'confirmed' ? t('추정') : undefined].filter(Boolean).join(' · ');
  }
  return {
    eq,
    name: e.name,
    coverage: e.coverage,
    level,
    reason,
    options,
    neighbors,
    neighborRole: e.coverage === 'na' ? adjacentRole(eq) : undefined,
    checkSpec: e.coverage === 'na' || e.coverage === 'affiliate' ? undefined : point('선정 포인트'),
    basis: basis || undefined,
  };
}

/** 여러 기기 중 대응 불가·제한인 것만, 어려운 순서로 (같은 기기는 한 번) */
export function gapList(eqs: string[], data: AppData = getData()): GapDetail[] {
  const out: GapDetail[] = [];
  const seen = new Set<string>();
  for (const id of eqs) {
    if (seen.has(id)) continue;
    seen.add(id);
    const g = gapDetail(id, data);
    if (g) out.push(g);
  }
  return out.sort((a, b) => GAP_ORDER.indexOf(a.level) - GAP_ORDER.indexOf(b.level));
}
