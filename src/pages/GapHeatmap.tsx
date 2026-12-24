/**
 * 보유율 히트맵 (2026-12-01 UX/UI 토론 — 임원: "한 화면으로 공백이 어디 몰렸는지")
 * 행 = 계층, 열 = 기기 범주. 칸 = 보유(일부 보유는 0.5) / 전체, 색은 빨강(0%) → 노랑 → 초록(100%). 해당 없음 기기와
 *   계열사 공급 기기(선로·케이블 = LS전선)는 뺌 — 자사가 취급하는 제품 위주 (2026-12-02 사용자: 선로가 왜 개발 필요로 나옴).
 * 칸을 누르면 그 칸이 테두리로 표시되고, 바로 아래에 그 칸의 보유 제품 · 보유가 필요한 기기가 나온다 (2026-12-01 사용자).
 * 아래 전체 목록도 그 계층만 보이게 걸러짐. 색만으로 구분하지 않게 칸마다 숫자를 함께 씀.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import CoverageBadge from '../components/common/CoverageBadge';
import { resolveProducts } from '../data/load';
import { COVERAGE_LABELS, coverageReason, coverageReasonLabel } from '../lib/labels';
import GapNoteText from '../components/common/GapNoteText';
import { CATEGORY_LABELS, eqLabel, isMainLayer } from '../lib/labels';
import { rivalsOf } from '../lib/counter/rivals';
import lineupJson from '../data/competitor-lineup.json';
import { t } from '../lib/i18n';
import { stageOf } from '../lib/stages';
import { localized } from '../lib/i18n/overlay';
import { LAYERS, LAYER_LABELS as STD_LAYER_LABELS, type EquipmentCategory, type EquipmentType, type Layer } from '../lib/schema';

const CATS = Object.keys(CATEGORY_LABELS) as EquipmentCategory[];

type Lineup = { basis: string; equipment: Record<string, { competitor: string; series: string }[]> };
/** 경쟁사 근거 문구·시리즈 설명 — 영어면 src/data/en/competitor-lineup.json 덮어쓰기 (rivalsOf 와 같은 순서) */
const lineup = () => localized(lineupJson as Lineup, 'competitor-lineup');
const rivalText = (eqId: string) =>
  rivalsOf(eqId)
    .map((x, i) => `${x.name}(${lineup().equipment[eqId]?.[i]?.series ?? x.series})`)
    .join(' · ');

const DARK = '#1a1a1a';

/**
 * 0~1 → 네이비 명도 5단계 (2026-12-24 리디자인 합의 7: 빨강·초록 대신 한 색의 진하기 — 색약에서도 순서가 읽힘) + 글자색.
 * 옅은 3단계는 검은 글자, 진한 2단계는 흰 글자 (모두 대비 4.5 이상)
 */
const HEAT_RAMP: { at: number; bg: string; fg: string }[] = [
  { at: 1, bg: '#00337f', fg: '#fff' },
  { at: 0.75, bg: '#3d63a8', fg: '#fff' },
  { at: 0.5, bg: '#8fa9d1', fg: DARK },
  { at: 0.2, bg: '#c9d6ea', fg: DARK },
  { at: 0, bg: '#eef2f8', fg: DARK },
];
export function heatColors(r: number): { bg: string; fg: string } {
  const s = HEAT_RAMP.find((x) => r >= x.at - 1e-9) ?? HEAT_RAMP[HEAT_RAMP.length - 1];
  return { bg: s.bg, fg: s.fg };
}
export const heatColor = (r: number): string => heatColors(r).bg;

export default function GapHeatmap({
  equipment,
  onPick,
  active,
  layerName,
}: {
  equipment: readonly EquipmentType[];
  onPick: (l: Layer) => void;
  active: Layer | null;
  /** 시장별 계층 이름 (미국 기준이면 미국 계통도 이름) — 없으면 표준 이름 */
  layerName?: ReadonlyMap<string, string>;
}) {
  const nameOf = (l: Layer) => layerName?.get(l) ?? STD_LAYER_LABELS[l];
  const grid = useMemo(() => {
    const m = new Map<string, { owned: number; total: number; names: string[]; items: EquipmentType[]; rival: number }>();
    for (const e of equipment) {
      // 자사 취급 범위 밖: 해당 없음 · 계열사 공급(선로·케이블) — 공백으로 세지 않음
      if (e.coverage === 'na' || e.coverage === 'affiliate') continue;
      const k = `${e.layer}|${e.category}`;
      const c = m.get(k) ?? { owned: 0, total: 0, names: [], items: [], rival: 0 };
      c.items.push(e);
      // 경쟁사는 공급하는데 자사는 대응 못 하는(일부만 하는) 기기 수 (2026-12-02)
      if (rivalsOf(e.id).length > 0) c.rival += 1;
      c.total += 1;
      c.owned += e.coverage === 'owned' ? 1 : e.coverage === 'partial' ? 0.5 : 0;
      c.names.push(`${e.abbr ?? e.name}(${e.coverage === 'owned' ? t('보유') : e.coverage === 'partial' ? t('일부') : t('보완')})`);
      m.set(k, c);
    }
    return m;
  }, [equipment]);
  const cats = CATS.filter((c) => LAYERS.some((l) => grid.has(`${l}|${c}`)));
  const rows = LAYERS.filter((l) => cats.some((c) => grid.has(`${l}|${c}`)));
  const [picked, setPicked] = useState<{ l: Layer; c: EquipmentCategory } | null>(null);
  const pickedCell = picked ? grid.get(`${picked.l}|${picked.c}`) : undefined;
  return (
    <section className="pg-card gx-card" aria-labelledby="gx-heat-h" data-testid="gap-heatmap">
      <div className="gx-card__head">
        <h2 id="gx-heat-h">{t('보유율 히트맵')}</h2>
        <p className="gx-card__hint">
          {t('계층 × 기기 범주. 칸 = 보유 / 전체(일부 보유는 절반). 자사가 취급하지 않는 기기(해당 없음, 계열사 공급 선로·케이블)는 뺐습니다.')}{' '}
          <b className="gx-heat__rival-key">{t('경쟁 n')}</b>
          {t(' = 경쟁사는 공급하는데 자사는 대응하지 못하는 기기 수. 칸을 누르면 바로 아래에 그 칸의 보유 제품과 보유가 필요한 기기, 경쟁사 제품이 나옵니다.')}
        </p>
      </div>
      <div className="gx-heat__wrap">
        <table className="gx-heat">
          <thead>
            <tr>
              <th scope="col">{t('계층')}</th>
              {cats.map((c) => (
                <th key={c} scope="col">
                  {CATEGORY_LABELS[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l} className={active === l ? 'is-active' : undefined}>
                <th scope="row">
                  {isMainLayer(l) && <b>{l}</b>} <span className="gx-heat__lname">{nameOf(l)}</span>
                </th>
                {cats.map((c) => {
                  const v = grid.get(`${l}|${c}`);
                  if (!v) return <td key={c} className="gx-heat__empty" aria-label={t('해당 기기 없음')} />;
                  const r = v.owned / v.total;
                  const on = picked?.l === l && picked?.c === c;
                  return (
                    <td key={c}>
                      <button
                        type="button"
                        className={`gx-heat__cell${on ? ' is-picked' : ''}${v.rival ? ' has-rival' : ''}`}
                        aria-pressed={on}
                        style={{ background: heatColors(r).bg, color: heatColors(r).fg, textShadow: heatColors(r).fg === DARK ? 'none' : undefined }}
                        title={v.names.join(', ')}
                        onClick={() => {
                          setPicked(on ? null : { l, c });
                          if (!on) onPick(l);
                        }}
                        aria-label={`${Math.round(r * 100)}% ${t('{n}종', { n: v.total })}${v.rival ? t(', 경쟁사 대비 미대응 {n}종', { n: v.rival }) : ''} — ${nameOf(l)} ${CATEGORY_LABELS[c]}: ${v.names.join(', ')}`}
                        data-testid={`gap-heat-${l}-${c}`}
                      >
                        {Math.round(r * 100)}%<small>{t('{n}종', { n: v.total })}</small>
                      </button>
                      {/* 버튼 밖 표식 — 화면 읽기는 버튼 이름에 포함 */}
                      {v.rival > 0 && (
                        <span className="gx-heat__rival" aria-hidden="true" data-testid={`gap-heat-rival-${l}-${c}`}>
                          {t('경쟁 {n}', { n: v.rival })}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {picked && pickedCell && <HeatDetail layer={picked.l} layerLabel={nameOf(picked.l)} cat={picked.c} items={pickedCell.items} ratio={pickedCell.owned / pickedCell.total} onClose={() => setPicked(null)} />}
      <div className="gx-heat__scale" aria-hidden="true">
        <span>0%</span>
        <i style={{ background: `linear-gradient(90deg, ${heatColor(0)}, ${heatColor(0.5)}, ${heatColor(1)})` }} />
        <span>100%</span>
      </div>
    </section>
  );
}

/** 제품 조회 주소 — 그 계층이 속한 단계 필터 (?stage=) */
function productsHref(layer: Layer): string {
  const st = stageOf({ layer });
  return st ? `/products?${new URLSearchParams({ stage: st })}` : '/products';
}

/** 고른 칸의 보유 제품 · 보유가 필요한 기기 */
function HeatDetail({ layer, layerLabel, cat, items, ratio, onClose }: { layer: Layer; layerLabel: string; cat: EquipmentCategory; items: EquipmentType[]; ratio: number; onClose: () => void }) {
  const owned = items.filter((e) => e.coverage === 'owned' || e.coverage === 'partial');
  const need = items.filter((e) => e.coverage !== 'owned');
  const rivalCount = need.filter((e) => rivalsOf(e.id).length > 0).length;
  return (
    <div className="gx-heat__detail" data-testid="gap-heat-detail" role="region" aria-label={t('{layer} {cat} 상세', { layer: layerLabel, cat: CATEGORY_LABELS[cat] })}>
      <div className="gx-heat__detail-head">
        <h3>
          <span className="gx-heat__detail-swatch" style={{ background: heatColor(ratio) }} aria-hidden="true" />
          {isMainLayer(layer) ? `${layer} ` : ''}
          {layerLabel} · {CATEGORY_LABELS[cat]} <b>{Math.round(ratio * 100)}%</b> <small>({t('{n}종', { n: items.length })})</small>
        </h3>
        <button type="button" className="gx-heat__detail-close" onClick={onClose} data-testid="gap-heat-detail-close">
          {t('닫기')}
        </button>
      </div>
      <div className="gx-heat__detail-cols">
        <section>
          <h4>{t('보유 제품')} <small>{t('{n}종', { n: owned.length })}</small></h4>
          {owned.length === 0 ? (
            <p className="gx-heat__none">{t('보유 제품 없음')}</p>
          ) : (
            <ul data-testid="gap-heat-owned">
              {owned.map((e) => {
                const ps = resolveProducts(e);
                return (
                  <li key={e.id}>
                    <Link to={`/equipment/${e.id}`}>{eqLabel(e)}</Link> <CoverageBadge coverage={e.coverage} />
                    {ps.length > 0 && (
                      <span className="gx-heat__products">
                        {ps.slice(0, 4).map((pr) => pr.name).join(' · ')}
                        {ps.length > 4 ? t(' 외 {n}종', { n: ps.length - 4 }) : ''}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section>
          <h4>
            {t('보유가 필요한 기기')} <small>{t('{n}종', { n: need.length })}</small>
            {rivalCount > 0 && <span className="gx-heat__rival gx-heat__rival--inline">{t('경쟁사 대비 미대응 {n}', { n: rivalCount })}</span>}
          </h4>
          {need.length === 0 ? (
            <p className="gx-heat__none">{t('모두 보유')}</p>
          ) : (
            <ul data-testid="gap-heat-need">
              {need.map((e) => (
                <li key={e.id}>
                  <Link to={`/equipment/${e.id}`}>{eqLabel(e)}</Link> <CoverageBadge coverage={e.coverage} />
                  <span className="gx-heat__products">
                    {/* 무엇이 부족한지 (gapNote) 를 함께 — 2026-12-08 사용자: "일부만 보유"라고만 나와 부족한 부분을 알 수 없음 */}
                    {coverageReason(e) ? (
                      <>
                        <b className="gx-heat__reason-label">{coverageReasonLabel(e.coverage)}</b> <GapNoteText text={coverageReason(e)!} />
                      </>
                    ) : e.coverage === 'partial' ? (
                      t('라인업 일부만 보유 — 나머지 보완 필요')
                    ) : (
                      t('{cov} — 자사 제품 확보 필요', { cov: COVERAGE_LABELS[e.coverage] })
                    )}
                  </span>
                  {rivalsOf(e.id).length > 0 && (
                    <span className="gx-heat__rivals" data-testid="gap-heat-rivals">
                      {t('경쟁사 공급: {list}', { list: rivalText(e.id) })}{' '}
                      <Link to={`/counter?${new URLSearchParams({ q: e.name })}`} className="gx-heat__go" data-testid="gap-heat-counter">
                        {t('경쟁 대응에서 보기 →')}
                      </Link>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {/* 다른 메뉴로 이어 보기 (2026-12-03 정보 구조 검토) — 제품 조회는 계층(단계) 필터로 연다(범주 필터는 없음) */}
      <p className="gx-heat__links">
        <Link to={productsHref(layer)} data-testid="gap-heat-products">
          {t('제품 조회에서 보기 →')}
        </Link>
      </p>
      {rivalCount > 0 && <p className="gx-heat__basis">{t('경쟁사 제품: {basis}', { basis: lineup().basis })}</p>}
    </div>
  );
}

