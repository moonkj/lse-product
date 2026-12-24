import GapNoteText from '../components/common/GapNoteText';
import DevSchedule from '../components/mgmt/DevSchedule';
import { NextMilestoneFor } from '../components/mgmt/MgmtSection';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import growthJson from '../data/market-growth.json';
import { LAYERS, LAYER_LABELS, type Coverage, type EquipmentType, type Layer, type DiagramNode } from '../lib/schema';
import { useData } from '../data/load';
import { announce } from '../lib/announce';
import CoverageBadge from '../components/common/CoverageBadge';
import { ButtonLink } from '../components/common/Button';
import { FilterChip } from '../components/common/Badge';
import PageHeader from '../components/common/PageHeader';
import { COVERAGE_LABELS, COVERAGE_SHORT_LABELS, abbrShown, isMainLayer, pageTitle, todayIso } from '../lib/labels';
import { buildGapCsv, countCoverage, diagramHref, downloadText, gapMemo, nodeForEquipment, ownedRate } from '../lib/pages/catalog';
import { GROWTH_LABELS, GROWTH_SYMBOLS, MarketGrowthSchema, growthByEquipment } from '../lib/market/annual';
import { t } from '../lib/i18n';
import { localized } from '../lib/i18n/overlay';
import './pages.css';
import './GapPage.css';
import GapHeatmap from './GapHeatmap';
import { dataForGrid } from '../lib/diagram/market';

/**
 * 라인업 현황 (/gap) — 2026-11-23 전면 재설계 (사용자: "어떤 구조인지 알아볼 수 없음, 너무 어렵게 표현됨").
 * 화면이 세 질문에 위에서부터 답한다:
 *  ① 얼마나 갖췄나 — 요약 카드 4개 (보유율 · 보완 필요 · 다른 방식으로 공급 · 개발 중)
 *  ② 어느 단계가 비었나 — 계층별 가로 막대 (누르면 아래 목록이 그 계층만)
 *  ③ 무엇을 먼저 볼까 — 보완 대상 기기를 '우선 검토(시장 증가 + 자사 없음) / 검토 / 다른 방식으로 공급 / 개발 중'으로 묶은 목록
 * 예전 "보유 현황표(계층×기능)"는 삭제(2026-11-23 사용자), "보완 매트릭스(성장×보유)"는 ③의 묶음·'시장 증가' 표시로 녹였다.
 */


type Filter = 'all' | 'missing' | 'partial' | 'affiliate' | 'sourced' | 'developing';
const LIST_COVERAGES: readonly Coverage[] = ['missing', 'partial', 'affiliate', 'sourced', 'developing'];
const FILTERS: Filter[] = ['all', 'missing', 'partial', 'affiliate', 'sourced', 'developing'];
/** 거르기 칩 이름 — 표(tTable)를 읽는 시점의 언어로 나오게 함수로 */
const filterLabel = (f: Filter): string =>
  f === 'all' ? t('전체') : f === 'missing' || f === 'sourced' ? COVERAGE_SHORT_LABELS[f] : COVERAGE_LABELS[f];

/** 막대 조각 순서·색 — 보유(초록) → 개발 중 → 다른 방식으로 공급 → 일부 → 미보유(빨강) */
const SEGMENTS: { key: string; label: string; covs: Coverage[] }[] = [
  { key: 'owned', label: '보유', covs: ['owned'] },
  { key: 'developing', label: '개발 중', covs: ['developing'] },
  { key: 'other', label: '계열사·패널 구성품', covs: ['affiliate', 'sourced'] },
  { key: 'partial', label: '일부 보유', covs: ['partial'] },
  { key: 'missing', label: '해당 없음/미보유', covs: ['missing'] },
];

interface Group {
  id: 'priority' | 'review' | 'other' | 'developing';
  title: string;
  desc: string;
  items: EquipmentType[];
}

export default function GapPage() {
  const data = useData();
  // 시장 선택 (2026-12-07): 국내 = 전체 기기 원래 보유 / 미국(UL) = 미국 시장 제품 기준 (미국 계통도와 같은 판정, market.ts)
  const [params, setParams] = useSearchParams();
  const us = params.get('market') === 'us';
  const setMarket = (m: 'ko' | 'us') => {
    const next = new URLSearchParams(params);
    if (m === 'us') next.set('market', 'us');
    else next.delete('market');
    setParams(next, { replace: true });
    announce(m === 'us' ? t('미국(UL) 시장 기준') : t('국내 기준'));
  };
  const equipment = useMemo(() => (us ? dataForGrid(data, 'us').equipmentTypes : data.equipmentTypes), [data, us]);
  // 미국 기준이면 '계통도에서 보기'는 미국 계통도 노드로 (없으면 국내 노드)
  const usNodeByEq = useMemo(() => {
    const m = new Map<string, DiagramNode>();
    for (const n of data.diagramUs?.nodes ?? []) if (n.equipmentTypeId && !n.ref && !m.has(n.equipmentTypeId)) m.set(n.equipmentTypeId, n);
    return m;
  }, [data]);
  const growth = useMemo(() => growthByEquipment(MarketGrowthSchema.parse(localized(growthJson, 'market-growth'))), []);
  const layerVoltage = useMemo(() => new Map((us ? data.diagramUs : data.diagram).layers.map((l) => [l.id, l.voltage])), [data, us]);
  // 미국 기준이면 계층 이름도 미국 계통도와 같게 (2026-12-08 — 수전 변전 → 수전·중압 배전 등)
  const layerName = useMemo(() => new Map<string, string>(us && data.diagramUs ? data.diagramUs.layers.map((l) => [l.id, l.label]) : []), [data, us]);
  const totals = useMemo(() => countCoverage(equipment), [equipment]);
  const rate = ownedRate(totals);
  const [filter, setFilter] = useState<Filter>('all');
  const [layer, setLayer] = useState<Layer | null>(null);
  const listRef = useRef<HTMLElement>(null);

  useEffect(() => {
    document.title = pageTitle(t('라인업 현황'));
  }, []);

  // 시장 성장 근거는 국내 정부 계획 → 미국 기준에서는 쓰지 않음
  const isUp = (e: EquipmentType) => {
    if (us) return false;
    const d = growth.get(e.id)?.direction;
    return d === 'up' || d === 'up2';
  };

  // ② 계층별 현황 (해당 없음은 분모에서 뺌)
  const layers = useMemo(
    () =>
      LAYERS.map((l) => {
        const items = equipment.filter((e) => e.layer === l);
        const c = countCoverage(items);
        const total = items.length - c.na;
        return { id: l, total, owned: c.owned, gaps: c.missing + c.partial, counts: c };
      }).filter((r) => r.total > 0),
    [equipment],
  );

  // ③ 목록 — 계층·상태 필터
  const scoped = equipment.filter((e) => LIST_COVERAGES.includes(e.coverage) && (!layer || e.layer === layer));
  const visible = filter === 'all' ? scoped : scoped.filter((e) => e.coverage === filter);
  const order = (a: EquipmentType, b: EquipmentType) => LAYERS.indexOf(a.layer) - LAYERS.indexOf(b.layer);
  const groups: Group[] = [
    {
      id: 'priority',
      title: t('우선 검토'),
      desc: t('정부 계획상 시장이 커지는데 자사에서 취급·개발하지 않거나 일부만 있는 기기'),
      items: visible.filter((e) => (e.coverage === 'missing' || e.coverage === 'partial') && isUp(e)).sort(order),
    },
    {
      id: 'review',
      title: t('검토'),
      desc: us ? t('미국 시장 제품을 취급·개발하지 않거나 일부만 있는 기기') : t('자사에서 취급·개발하지 않거나 일부만 있는 기기 (시장 성장 근거는 아직 없음)'),
      items: visible.filter((e) => (e.coverage === 'missing' || e.coverage === 'partial') && !isUp(e)).sort(order),
    },
    {
      id: 'other',
      title: t('다른 방식으로 공급'),
      desc: t('계열사 제품이나 수배전반 구성품(타사 조달)으로 공급하는 기기'),
      items: visible.filter((e) => e.coverage === 'affiliate' || e.coverage === 'sourced').sort(order),
    },
    {
      id: 'developing',
      title: t('개발 중'),
      desc: t('자사에서 개발하고 있는 기기'),
      items: visible.filter((e) => e.coverage === 'developing').sort(order),
    },
  ];

  // 필터 결과를 화면낭독기에 알림 (첫 화면 제외)
  const key = `${filter}|${layer ?? ''}|${us ? 'us' : ''}`;
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    const f = filter === 'all' ? '' : ` · ${filterLabel(filter)}`;
    const l = layer ? ` · ${layer}` : '';
    announce(t('보완 필요 목록{filters} — {n}종', { filters: `${f}${l}`, n: visible.length }));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickLayer = (l: Layer) => {
    setLayer((cur) => (cur === l ? null : l));
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }));
  };
  const pickFilter = (f: Filter) => {
    setFilter(f);
    if (f !== 'all') requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const exportCsv = () => {
    const csv = buildGapCsv(visible, (c) => COVERAGE_LABELS[c], (l) => LAYER_LABELS[l]);
    downloadText(`lse-lineup-${us ? 'us-' : ''}${todayIso().replace(/-/g, '')}.csv`, csv);
  };

  const gapCount = totals.missing + totals.partial;
  const otherCount = totals.affiliate + totals.sourced;

  return (
    <div className="pg pg--wide gx-page" data-testid="gap-page">
      <PageHeader
        crumbs={[]}
        title={t('라인업 현황')}
        lead={t('LS ELECTRIC 제품으로 전력계통 기기를 얼마나 갖췄는지, 무엇을 보완해야 하는지 봅니다.')}
        actions={
          <div className="gx-market" role="group" aria-label={t('시장 기준')} data-testid="gap-market">
            <span className="gx-market__label">{t('시장 기준')}</span>
            <FilterChip pressed={!us} testId="gap-market-ko" onClick={() => setMarket('ko')}>
              {t('국내')}
            </FilterChip>
            <FilterChip pressed={us} testId="gap-market-us" onClick={() => setMarket('us')}>
              {t('미국(UL)')}
            </FilterChip>
          </div>
        }
      />

      {/* ① 한눈에 */}
      <section className="gx-kpis" aria-label={t('한눈에 보기')}>
        <div className="gx-kpi gx-kpi--owned">
          <p className="gx-kpi__label">{t('보유율')}</p>
          <p className="gx-kpi__num">
            {rate.pct}
            <small>%</small>
          </p>
          <p className="gx-kpi__sub">
            {t('{total}종 중 {owned}종 보유', { total: rate.total, owned: rate.owned })}
          </p>
          <span className="gx-kpi__bar" aria-hidden="true">
            <span style={{ width: `${rate.pct}%` }} />
          </span>
          <p className="gx-kpi__basis" data-testid="gap-basis">
            {us ? t('미국(UL) 시장 제품 기준 · 전체 기기') : t('전체 기기 기준 (데이터센터 포함)')}
            {totals.na > 0 && <span data-testid="gap-na-excluded"> · {t('해당 없음 {n}종 제외', { n: totals.na })}</span>}
          </p>
        </div>
        <button type="button" className="gx-kpi gx-kpi--gap" onClick={() => pickFilter('all')} data-testid="gap-kpi-gaps">
          <span className="gx-kpi__label">{t('보완 필요')}</span>
          <span className="gx-kpi__num">
            {gapCount}
            <small>{t('종')}</small>
          </span>
          <span className="gx-kpi__sub">
            {t('미보유 {a} · 일부 보유 {b}', { a: totals.missing, b: totals.partial })}
          </span>
        </button>
        <div className="gx-kpi gx-kpi--other">
          <p className="gx-kpi__label">{t('다른 방식으로 공급')}</p>
          <p className="gx-kpi__num">
            {otherCount}
            <small>{t('종')}</small>
          </p>
          <p className="gx-kpi__sub">
            {t('계열사 {a} · 패널 구성품 {b}', { a: totals.affiliate, b: totals.sourced })}
          </p>
        </div>
        <div className="gx-kpi gx-kpi--dev">
          <p className="gx-kpi__label">{t('개발 중')}</p>
          <p className="gx-kpi__num">
            {totals.developing}
            <small>{t('종')}</small>
          </p>
          <p className="gx-kpi__sub">{t('자사 개발 진행')}</p>
        </div>
      </section>

      {/* ② 계층별 */}
      <section className="pg-card gx-card" aria-labelledby="gx-layers-h" data-testid="gap-matrix">
        <div className="gx-card__head">
          <h2 id="gx-layers-h">{t('계층별 보유 현황')}</h2>
          <p className="gx-card__hint">{t('막대를 누르면 아래 목록이 그 계층만 보입니다.')}</p>
        </div>
        <ul className="gx-legend" aria-label={t('막대 색 설명')}>
          {SEGMENTS.map((s) => (
            <li key={s.key}>
              <span className={`gx-sw gx-seg--${s.key}`} aria-hidden="true" /> {t(s.label)}
            </li>
          ))}
        </ul>
        <ul className="gx-layers">
          {layers.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="gx-layer"
                aria-pressed={layer === r.id}
                onClick={() => pickLayer(r.id)}
                data-testid={`gap-layer-${r.id}`}
              >
                <span className="gx-layer__name">
                  {isMainLayer(r.id) && <b>{r.id}</b>} {layerName.get(r.id) ?? LAYER_LABELS[r.id]}
                  {isMainLayer(r.id) && layerVoltage.get(r.id) && <small> {layerVoltage.get(r.id)}</small>}
                </span>
                <span className="gx-bar" aria-hidden="true">
                  {SEGMENTS.map((s) => {
                    const n = s.covs.reduce((a, c) => a + r.counts[c], 0);
                    return n > 0 ? <span key={s.key} className={`gx-seg gx-seg--${s.key}`} style={{ flexGrow: n }} title={`${t(s.label)} ${n}`} /> : null;
                  })}
                </span>
                <span className="gx-layer__num">
                  {t('보유')} <b>{r.owned}</b>/{r.total}
                </span>
                <span className={`gx-layer__gap${r.gaps > 0 ? ' has-gap' : ''}`}>{r.gaps > 0 ? t('보완 필요 {n}', { n: r.gaps }) : t('보완 없음')}</span>
                <span className="visually-hidden">
                  {' '}
                  — {SEGMENTS.map((s) => `${t(s.label)} ${s.covs.reduce((a, c) => a + r.counts[c], 0)}`).join(', ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* ③ 무엇을 볼까 */}
      <section className="pg-card gx-card" aria-labelledby="gx-list-h" ref={listRef}>
        <div className="gx-card__head">
          <h2 id="gx-list-h">
            {t('보완 대상 기기')} <span className="gx-count">{t('{n}종', { n: visible.length })}</span>
          </h2>
          <button type="button" className="gx-csv" onClick={exportCsv}>
            {t('CSV 내보내기')}
          </button>
        </div>
        <div className="gx-filters" role="group" aria-label={t('상태로 거르기')}>
          {FILTERS.map((f) => {
            const n = f === 'all' ? scoped.length : scoped.filter((e) => e.coverage === f).length;
            if (f !== 'all' && n === 0) return null;
            return (
              <FilterChip key={f} pressed={filter === f} testId={`gap-filter-${f}`} onClick={() => pickFilter(f)}>
                {filterLabel(f)} {n}
              </FilterChip>
            );
          })}
          {layer && (
            <button type="button" className="gx-layer-chip" onClick={() => setLayer(null)} data-testid="gap-layer-clear">
              {t('{layer} {name}만', { layer, name: LAYER_LABELS[layer] })} <span aria-hidden="true">✕</span>
              <span className="visually-hidden"> {t('계층 거르기 해제')}</span>
            </button>
          )}
        </div>

        <div className="gx-groups" data-testid="gap-list">
          {groups
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <section key={g.id} className={`gx-group gx-group--${g.id}`} aria-labelledby={`gx-g-${g.id}`}>
                <h3 id={`gx-g-${g.id}`} className="gx-group__title">
                  {g.title} <span className="gx-count">{g.items.length}</span>
                </h3>
                <p className="gx-group__desc">{g.desc}</p>
                <ul className="gx-items">
                  {g.items.map((e) => {
                    const node = (us && usNodeByEq.get(e.id)) || nodeForEquipment(e.id);
                    const gr = us ? undefined : growth.get(e.id);
                    const memo = gapMemo(e);
                    return (
                      <li key={e.id} className="gx-item" data-testid={`gap-item-${e.id}`} data-coverage={e.coverage}>
                        <CoverageBadge coverage={e.coverage} variant="chip" label={COVERAGE_SHORT_LABELS[e.coverage]} />
                        <div className="gx-item__body">
                          <p className="gx-item__name">
                            <Link to={`/equipment/${e.id}`}>{e.name}</Link>
                            {abbrShown(e) && <span className="gx-item__abbr"> {e.abbr}</span>}
                            <span className="gx-item__layer">{isMainLayer(e.layer) ? e.layer : LAYER_LABELS[e.layer]}</span>
                            {gr && (gr.direction === 'up' || gr.direction === 'up2') && (
                              <span className="gx-item__growth" title={gr.reason}>
                                {t('시장')} {GROWTH_SYMBOLS[gr.direction]} {GROWTH_LABELS[gr.direction]}
                              </span>
                            )}
                          </p>
                          {memo && <p className="gx-item__memo"><GapNoteText text={memo} /></p>}
                          {/* 개발 중: 다음 마일스톤 (사내 정보가 열려 있을 때만) */}
                          {e.coverage === 'developing' && <NextMilestoneFor equipmentId={e.id} />}
                        </div>
                        {node && (
                          <ButtonLink variant="ghost" size="sm" to={diagramHref(node.id)}>
                            {t('계통도에서 보기')}
                          </ButtonLink>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {/* 개발 일정 한눈에 (사내 정보, 2026-12-03) */}
                {g.id === 'developing' && <DevSchedule />}
              </section>
            ))}
          {visible.length === 0 && <p className="gx-empty">{t('조건에 맞는 기기가 없습니다.')}</p>}
        </div>
      </section>

      {/* ④ 보유율 히트맵 (2026-12-01) — 2026-12-24 전문가 토론 5:0: 할 일(보완 대상) 목록을 먼저, 히트맵은 그 아래 */}
      {/* 히트맵 칸을 누르면 상세는 히트맵 바로 아래 — 전체 목록은 그 계층으로만 거르고 스크롤하지 않음 */}
      <GapHeatmap equipment={equipment} onPick={(l) => setLayer(l)} active={layer} layerName={layerName} />
    </div>
  );
}
