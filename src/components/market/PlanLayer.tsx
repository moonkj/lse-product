import { memo, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useView } from '../../lib/diagram/view';
import { useData } from '../../data/load';
import type { DiagramModel } from '../../lib/diagram/model';
import type { EquipmentType } from '../../lib/schema';
import { COVERAGE_LABELS } from '../../lib/labels';
import { usePlanStore } from '../../lib/market/planStore';
import { planSlots, type Box } from '../../lib/market/planLayout';
import {
  PLAN_LAYERS,
  PLAN_WARN_COVERAGES,
  compareOf,
  coverageRows,
  fmtMilestone,
  fmtNum,
  getPlans,
  headlineOf,
  latestActual,
  milestonePos,
  otherForecasts,
  projectShift,
  timelineRange,
  type PlanFigure,
  type PlanItem,
  type PlanLayer as PlanLayerId,
  type PlanProject,
  type PlansFile,
} from '../../lib/market/plans';
import { koOriginal } from '../../lib/market/source';
import { t, tTable } from '../../lib/i18n';
import { useCustomerView } from '../../lib/audience';
import SourceBadge from './SourceBadge';
import './plan.css';

/** 카드 최대 폭 (계통도 좌표) — 넓은 빈자리에서도 한 줄이 너무 길어지지 않게 */
const CARD_MAX_W = 640;

const LAYER_NAMES: Record<PlanLayerId, string> = tTable({ L1: 'L1 송전', L2: 'L2 변전', L3: 'L3 배전', REN: '신재생·저장' });

/**
 * 계획 파이프라인 레이어 (토론 P0-2) — 도구줄 [계획] 토글이 켜지면 L1~L3·신재생 밴드의 빈자리(타일·연결선·이름표를 피한 곳)에
 * 공식 계획 물량·사업 일정·차수 비교와 연결 기기의 자사 보유 상태를 겹쳐 보인다. DiagramCanvas 의 `.diagram__inner` 안(계통도 좌표)에 마운트.
 * 축소 단계(data-zoom)별로 CSS 가 내용을 줄인다: 상세 = 전부, 중간 = 값·보유 요약, 개요 = 대표 값 큰 글자.
 */
export default function PlanLayer({ model }: { model: DiagramModel }) {
  const on = usePlanStore((s) => s.on);
  // 고객 보기 (2026-12-03): 계획 겹쳐 보기는 자사 보유 상태를 함께 보여 내부용
  const cv = useCustomerView();
  if (!on || cv) return null;
  return (
    <>
      <PlanCards model={model} />
      <PlanDock />
    </>
  );
}

/**
 * 상세 패널 — 계통도 바깥(.diagram__stage 오른쪽 위, 화면 좌표)에 보통 글자 크기로. 2026-11-19 사용자: 계통도 위 카드는 글자가 너무 작고 아래가 잘림.
 * 기본은 지금 화면 가운데 계층을 따라가고(계획이 있는 계층만), 탭을 누르면 그 계층에 고정. ✕ 로 접으면 요약 카드의 '자세히'로 다시 연다.
 */
function PlanDock() {
  const open = usePlanStore((s) => s.dockOpen);
  const pinned = usePlanStore((s) => s.dockLayer);
  const setDock = usePlanStore((s) => s.setDock);
  const viewLayer = useView((s) => s.layer);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.querySelector<HTMLElement>('.diagram__stage')), []);
  const { equipmentTypes } = useData();
  const plans = getPlans();
  const avail = PLAN_LAYERS.filter((l) => plans.items.some((i) => i.layer === l) || plans.projects.some((p) => p.layer === l));
  const follow = (avail as readonly string[]).includes(viewLayer ?? '') ? (viewLayer as PlanLayerId) : null;
  const layer = pinned ?? follow ?? avail[0];
  if (!host || !open || !layer) return null;
  return createPortal(
    <aside className="mplan-dock" data-testid="plan-dock" aria-label={t('계획 기반 설비 소요 상세')}>
      <div className="mplan-dock__bar">
        <div className="mplan-dock__tabs" role="tablist" aria-label={t('계층')}>
          {avail.map((l) => (
            <button
              key={l}
              type="button"
              role="tab"
              aria-selected={l === layer}
              className="mplan-dock__tab"
              data-testid={`plan-dock-tab-${l}`}
              onClick={() => setDock(true, l)}
            >
              {LAYER_NAMES[l]}
            </button>
          ))}
        </div>
        <button type="button" className="mplan-dock__close" aria-label={t('계획 상세 접기')} title={t('접기')} onClick={() => setDock(false, null)}>
          ✕
        </button>
      </div>
      <PlanCard
        layer={layer}
        items={plans.items.filter((i) => i.layer === layer)}
        projects={plans.projects.filter((p) => p.layer === layer)}
        plans={plans}
        types={equipmentTypes}
        dock
      />
    </aside>,
    host,
  );
}

const PlanCards = memo(function PlanCards({ model }: { model: DiagramModel }) {
  const { equipmentTypes } = useData();
  const plans = getPlans();
  const slots = useMemo(() => planSlots(model, PLAN_LAYERS), [model]);
  return (
    <div className="mplan-layer" data-testid="plan-layer">
      {PLAN_LAYERS.map((l) => {
        const slot = slots.get(l);
        const items = plans.items.filter((i) => i.layer === l);
        const projects = plans.projects.filter((p) => p.layer === l);
        if (!slot || (items.length === 0 && projects.length === 0)) return null;
        return <PlanCard key={l} layer={l} slot={slot} items={items} projects={projects} plans={plans} types={equipmentTypes} />;
      })}
    </div>
  );
});

function PlanCard({
  layer,
  slot,
  items,
  projects,
  plans,
  types,
  dock,
}: {
  layer: PlanLayerId;
  slot?: Box;
  dock?: boolean;
  items: PlanItem[];
  projects: PlanProject[];
  plans: PlansFile;
  types: EquipmentType[];
}) {
  const editions = new Map(plans.editions.map((e) => [e.id, e]));
  // 이 카드에서 쓰는 비교 쌍 (첫 항목 기준) — 머리말 "10차 → 11차 송변전"
  const pair = plans.compare.find((c) => items.some((i) => i.figures.some((g) => g.edition === c.to)) || projects.some((p) => p.milestones.some((m) => m.edition === c.to)));
  const setDock = usePlanStore((s) => s.setDock);
  const width = slot ? Math.min(slot.w, CARD_MAX_W) : 0;
  const titleId = `mplan-title-${layer}${dock ? '-dock' : ''}`;
  return (
    <section
      className={dock ? 'mplan mplan--dock' : 'mplan mplan--map'}
      data-testid={dock ? `plan-dock-card-${layer}` : `plan-card-${layer}`}
      data-layer={layer}
      aria-labelledby={titleId}
      style={slot && !dock ? { left: slot.x + slot.w - width, top: slot.y, width, maxHeight: slot.h } : undefined}
    >
      <header className="mplan__head">
        <h2 id={titleId} className="mplan__title">
          {t('계획 기반 설비 소요')} <span className="mplan__layer">{LAYER_NAMES[layer]}</span>
        </h2>
        {pair && (
          <span className="mplan__editions">
            {editions.get(pair.from)?.short} → <b>{editions.get(pair.to)?.short}</b>
          </span>
        )}
        {!dock && (
          <button type="button" className="mplan__more" data-testid={`plan-more-${layer}`} onClick={() => setDock(true, layer)}>
            {t('자세히')} →
          </button>
        )}
      </header>
      <ul className="mplan__items">
        {items.map((it) => (
          <PlanItemRow key={it.id} item={it} plans={plans} types={types} />
        ))}
      </ul>
      {projects.length > 0 && pair && <ProjectTimeline projects={projects} from={pair.from} to={pair.to} plans={plans} />}
      <p className="mplan__foot">{plans.note}</p>
    </section>
  );
}

function Value({ g, strong }: { g: PlanFigure; strong?: boolean }) {
  return (
    <span className={`mplan__val${strong ? ' mplan__val--main' : ''}`}>
      {g.kind === 'actual' && g.needsCheck ? t('약 ') : ''}
      {fmtNum(g.value)}
      <small>{g.unit}</small>
      {g.year !== undefined && <span className="mplan__year">({g.year}{g.kind === 'actual' ? t(' 실적') : ''})</span>}
    </span>
  );
}

function PlanItemRow({ item, plans, types }: { item: PlanItem; plans: PlansFile; types: EquipmentType[] }) {
  const editions = new Map(plans.editions.map((e) => [e.id, e]));
  const head = headlineOf(item, plans.compare);
  const cmp = compareOf(item, plans.compare);
  const actual = latestActual(item);
  const extra = otherForecasts(item, head);
  const cov = coverageRows(item.equipment, types);
  const warn = cov.filter((c) => PLAN_WARN_COVERAGES.includes(c.coverage));
  const rest = cov.length - warn.length;
  const tip = `${head.method} · ${head.source.title}${koOriginal()}`;
  return (
    <li className="mplan__item" data-testid={`plan-item-${item.id}`} data-warn={warn.length > 0 ? 'true' : undefined}>
      <div className="mplan__line">
        <span className="mplan__label">
          {item.label}
          {warn.length > 0 && <span className="mplan__warncount"> · {t('미보유·일부 {n}', { n: warn.length })}</span>}
        </span>
        <span className="mplan__main" title={tip}>
          {head.edition && <span className="mplan__ed">{editions.get(head.edition)?.short}</span>}
          <Value g={head} strong />
          <SourceBadge source={head.source} needsCheck={head.needsCheck} />
        </span>
      </div>
      <div className="mplan__sub">
        {cmp?.from && (
          <span className="mplan__cmp" title={`${cmp.from.method} · ${cmp.from.source.title}`}>
            {editions.get(cmp.from.edition!)?.short} <Value g={cmp.from} />
            {cmp.comparable && cmp.delta !== undefined ? (
              <b className={`mplan__delta mplan__delta--${cmp.delta > 0 ? 'up' : cmp.delta < 0 ? 'down' : 'same'}`}>
                {cmp.delta > 0 ? '▲' : cmp.delta < 0 ? '▼' : '='} {fmtNum(Math.abs(cmp.delta))}
              </b>
            ) : (
              <i className="mplan__nocmp">{t('단위 달라 비교 불가')}</i>
            )}
            <SourceBadge source={cmp.from.source} needsCheck={cmp.from.needsCheck} />
          </span>
        )}
        {actual && (
          <span className="mplan__cmp" title={`${actual.method} · ${actual.source.title}`}>
            <Value g={actual} />
            <SourceBadge source={actual.source} needsCheck={actual.needsCheck} />
          </span>
        )}
        {extra.map((g, i) => (
          <span key={i} className="mplan__cmp" title={`${g.method} · ${g.source.title}`}>
            {t('전망')} <Value g={g} />
            <SourceBadge source={g.source} needsCheck={g.needsCheck} />
          </span>
        ))}
      </div>
      {item.note && <div className="mplan__note">{item.note}</div>}
      {cov.length > 0 && (
        <div className="mplan__cov" aria-label={t('연결 기기 자사 보유 상태')}>
          {warn.map((c) => (
            <span key={c.id} className={`mplan__chip mplan__chip--${c.coverage}`} data-coverage={c.coverage}>
              {COVERAGE_LABELS[c.coverage]} · {c.name}
            </span>
          ))}
          {rest > 0 && <span className="mplan__chip mplan__chip--rest">{t('그 밖 {n}종 보유·계열사', { n: rest })}</span>}
        </div>
      )}
    </li>
  );
}

function ProjectTimeline({ projects, from, to, plans }: { projects: PlanProject[]; from: PlansFile['compare'][number]['from']; to: PlansFile['compare'][number]['to']; plans: PlansFile }) {
  const editions = new Map(plans.editions.map((e) => [e.id, e]));
  const range = timelineRange(projects);
  const ticks = [range[0], Math.round((range[0] + range[1]) / 2), range[1] - 1];
  return (
    <div className="mplan__tl" data-testid="plan-timeline">
      <div className="mplan__tl-head">
        <span>{t('사업 준공 일정')}</span>
        <span className="mplan__tl-legend">
          <i className="mplan__mk mplan__mk--prev" /> {editions.get(from)?.short} <i className="mplan__mk mplan__mk--next" /> {editions.get(to)?.short}
        </span>
      </div>
      <ul>
        {projects.map((p) => {
          const shift = projectShift(p, from, to);
          const marks = p.milestones.filter((m) => m.edition === from || m.edition === to);
          const pos = marks.map((m) => milestonePos(m, range));
          const lo = Math.min(...pos);
          const hi = Math.max(...pos);
          const check = p.milestones.some((m) => m.needsCheck);
          const src = p.milestones.find((m) => m.edition === to)?.source ?? p.milestones[0].source;
          const label = marks.map((m) => `${editions.get(m.edition)?.short} ${fmtMilestone(m)}${m.label ? ` ${m.label}` : ''}`).join(', ');
          return (
            <li key={p.id} className="mplan__tl-row" data-testid={`plan-project-${p.id}`}>
              <span className="mplan__tl-name">{p.name}</span>
              <span className="mplan__tl-track" role="img" aria-label={`${p.name}: ${label}`}>
                <span className="mplan__tl-bar" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
                {marks.map((m, i) => (
                  <i
                    key={i}
                    className={`mplan__mk mplan__mk--${m.edition === from ? 'prev' : 'next'}`}
                    style={{ left: `${pos[i] * 100}%` }}
                    title={`${editions.get(m.edition)?.short} ${fmtMilestone(m)}${m.label ? ` ${m.label}` : ''} — ${m.method}`}
                  />
                ))}
              </span>
              <span className="mplan__tl-shift">
                {shift && shift.months !== 0 ? (
                  <b className={shift.months > 0 ? 'mplan__delta--down' : 'mplan__delta--up'}>
                    {shift.months > 0 ? '+' : '−'}
                    {shift.yearOnly ? t('{n}년', { n: Math.abs(shift.months / 12) }) : t('{n}개월', { n: Math.abs(shift.months) })}
                  </b>
                ) : shift ? (
                  t('변동 없음')
                ) : null}
                {marks.length > 2 && <span className="mplan__tl-phase">{t('단계 준공')}</span>}
              </span>
              <SourceBadge source={src} needsCheck={check} />
            </li>
          );
        })}
      </ul>
      <div className="mplan__tl-axis" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} style={{ left: `${((t + 0.5 - range[0]) / (range[1] - range[0])) * 100}%` }}>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}
