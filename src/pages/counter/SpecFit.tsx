/**
 * 경쟁 대응 카드 아래 '정격 충족' 한 줄 (2026-12-03 영업 검토) — 기사·사양 글에 정격(A·kA·kV·kW·P…)이 있으면
 * 그 기기의 자사 제품을 사양 검색(searchBySpec)으로 비교해 "50 kA 충족: TS250, TS400" 처럼 보여 준다.
 * 내부 보기: 충족 제품이 없으면 '사양 확인 필요'도 표시. 고객 보기: 충족 제품이 있을 때만.
 * 사양 데이터(specs.json)는 지연 로딩 — 받기 전·실패면 아무것도 그리지 않음.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../../data/load';
import { useSpecs } from '../../components/compare/useSpecs';
import { searchBySpec, type SpecRequest } from '../../lib/counter/spec';
import type { EquipmentType } from '../../lib/schema';
import { t } from '../../lib/i18n';

/** '50kA' → '50 kA' (극수 '3P' 는 그대로) */
export const specText = (r: SpecRequest) => (r.field === 'poles' ? r.text : r.text.replace(/^([\d.]+)\s*/, '$1 '));

export default function SpecFit({ eq, requests, customer }: { eq: EquipmentType; requests: SpecRequest[]; customer: boolean }) {
  const specs = useSpecs('counter-fit');
  const data = useData();
  const res = useMemo(
    () => (specs.status === 'ready' ? searchBySpec('', specs.map, data, { equipment: [eq], requests, found: {}, notInLineup: [] }) : undefined),
    [specs, data, eq, requests],
  );
  if (!res || res.results.length === 0) return null;
  // 이 기기 사양 데이터에 있는 항목만 (예: 변압기 카드에 kA 는 묻지 않음)
  const asked = requests.filter((r) => res.results.some((p) => p.options.some((o) => o.checks.some((c) => c.field === r.field && c.verdict !== 'unknown'))));
  if (asked.length === 0) return null;
  const ok = res.results.filter((p) => p.options.some((o) => o.checks.filter((c) => asked.some((r) => r.field === c.field)).every((c) => c.verdict === 'ok')));
  const label = asked.map(specText).join(' · ');
  if (ok.length === 0) {
    if (customer) return null;
    return (
      <p className="cnt-fit cnt-fit--none" data-testid="counter-spec-fit">
        {t('{spec}: 카탈로그 대표 정격으로는 충족 제품 없음 — 사양 확인 필요', { spec: label })}
      </p>
    );
  }
  return (
    <p className="cnt-fit" data-testid="counter-spec-fit">
      <b>{t('{spec} 충족:', { spec: label })}</b>{' '}
      {ok.slice(0, 4).map((p, i) => (
        <span key={p.product.id}>
          {i > 0 ? ', ' : ''}
          <Link to={`/product/${encodeURIComponent(p.product.id)}`}>{p.product.name}</Link>
        </span>
      ))}
      {ok.length > 4 ? ` ${t('외 {n}개', { n: ok.length - 4 })}` : ''}
    </p>
  );
}
