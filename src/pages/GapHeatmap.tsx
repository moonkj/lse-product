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
import { COVERAGE_LABELS } from '../lib/labels';
import { CATEGORY_LABELS, eqLabel, isMainLayer } from '../lib/labels';
import { RIVAL_BASIS, rivalsOf } from '../lib/counter/rivals';
import { LAYERS, LAYER_LABELS, type EquipmentCategory, type EquipmentType, type Layer } from '../lib/schema';

const CATS = Object.keys(CATEGORY_LABELS) as EquipmentCategory[];

/** 0~1 → 빨강·노랑·초록 (명도도 함께 바뀌어 색약에서도 구분) */
export function heatColor(r: number): string {
  const h = Math.round(r * 130); // 0 빨강 → 130 초록
  // 양 끝(빨강·초록)은 진하게 → 흰 글자 대비 4.5 이상, 가운데(노랑)는 밝게 → 검은 글자
  const l = Math.round(30 + (1 - Math.abs(r - 0.5) * 2) * 22);
  return `hsl(${h} 65% ${l}%)`;
}

export default function GapHeatmap({ equipment, onPick, active }: { equipment: readonly EquipmentType[]; onPick: (l: Layer) => void; active: Layer | null }) {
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
      c.names.push(`${e.abbr ?? e.name}(${e.coverage === 'owned' ? '보유' : e.coverage === 'partial' ? '일부' : '보완'})`);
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
        <h2 id="gx-heat-h">보유율 히트맵</h2>
        <p className="gx-card__hint">계층 × 기기 범주. 칸 = 보유 / 전체(일부 보유는 절반). 자사가 취급하지 않는 기기(해당 없음, 계열사 공급 선로·케이블)는 뺐습니다. <b className="gx-heat__rival-key">경쟁 n</b> = 경쟁사는 공급하는데 자사는 대응하지 못하는 기기 수. 칸을 누르면 바로 아래에 그 칸의 보유 제품과 보유가 필요한 기기, 경쟁사 제품이 나옵니다.</p>
      </div>
      <div className="gx-heat__wrap">
        <table className="gx-heat">
          <thead>
            <tr>
              <th scope="col">계층</th>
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
                  {isMainLayer(l) && <b>{l}</b>} {LAYER_LABELS[l]}
                </th>
                {cats.map((c) => {
                  const v = grid.get(`${l}|${c}`);
                  if (!v) return <td key={c} className="gx-heat__empty" aria-label="해당 기기 없음" />;
                  const r = v.owned / v.total;
                  const on = picked?.l === l && picked?.c === c;
                  return (
                    <td key={c}>
                      <button
                        type="button"
                        className={`gx-heat__cell${on ? ' is-picked' : ''}${v.rival ? ' has-rival' : ''}`}
                        aria-pressed={on}
                        style={{ background: heatColor(r), color: r > 0.28 && r < 0.82 ? '#1a1a1a' : '#fff', textShadow: r > 0.28 && r < 0.82 ? 'none' : undefined }}
                        title={v.names.join(', ')}
                        onClick={() => {
                          setPicked(on ? null : { l, c });
                          if (!on) onPick(l);
                        }}
                        aria-label={`${Math.round(r * 100)}% ${v.total}종${v.rival ? `, 경쟁사 대비 미대응 ${v.rival}종` : ''} — ${LAYER_LABELS[l]} ${CATEGORY_LABELS[c]}: ${v.names.join(', ')}`}
                        data-testid={`gap-heat-${l}-${c}`}
                      >
                        {Math.round(r * 100)}%<small>{v.total}종</small>
                      </button>
                      {/* 버튼 밖 표식 — 화면 읽기는 버튼 이름에 포함 */}
                      {v.rival > 0 && (
                        <span className="gx-heat__rival" aria-hidden="true" data-testid={`gap-heat-rival-${l}-${c}`}>
                          경쟁 {v.rival}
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
      {picked && pickedCell && <HeatDetail layer={picked.l} cat={picked.c} items={pickedCell.items} ratio={pickedCell.owned / pickedCell.total} onClose={() => setPicked(null)} />}
      <div className="gx-heat__scale" aria-hidden="true">
        <span>0%</span>
        <i style={{ background: `linear-gradient(90deg, ${heatColor(0)}, ${heatColor(0.5)}, ${heatColor(1)})` }} />
        <span>100%</span>
      </div>
    </section>
  );
}

/** 고른 칸의 보유 제품 · 보유가 필요한 기기 */
function HeatDetail({ layer, cat, items, ratio, onClose }: { layer: Layer; cat: EquipmentCategory; items: EquipmentType[]; ratio: number; onClose: () => void }) {
  const owned = items.filter((e) => e.coverage === 'owned' || e.coverage === 'partial');
  const need = items.filter((e) => e.coverage !== 'owned');
  const rivalCount = need.filter((e) => rivalsOf(e.id).length > 0).length;
  return (
    <div className="gx-heat__detail" data-testid="gap-heat-detail" role="region" aria-label={`${LAYER_LABELS[layer]} ${CATEGORY_LABELS[cat]} 상세`}>
      <div className="gx-heat__detail-head">
        <h3>
          <span className="gx-heat__detail-swatch" style={{ background: heatColor(ratio) }} aria-hidden="true" />
          {isMainLayer(layer) ? `${layer} ` : ''}
          {LAYER_LABELS[layer]} · {CATEGORY_LABELS[cat]} <b>{Math.round(ratio * 100)}%</b> <small>({items.length}종)</small>
        </h3>
        <button type="button" className="gx-heat__detail-close" onClick={onClose} data-testid="gap-heat-detail-close">
          닫기
        </button>
      </div>
      <div className="gx-heat__detail-cols">
        <section>
          <h4>보유 제품 <small>{owned.length}종</small></h4>
          {owned.length === 0 ? (
            <p className="gx-heat__none">보유 제품 없음</p>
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
                        {ps.length > 4 ? ` 외 ${ps.length - 4}종` : ''}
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
            보유가 필요한 기기 <small>{need.length}종</small>
            {rivalCount > 0 && <span className="gx-heat__rival gx-heat__rival--inline">경쟁사 대비 미대응 {rivalCount}</span>}
          </h4>
          {need.length === 0 ? (
            <p className="gx-heat__none">모두 보유</p>
          ) : (
            <ul data-testid="gap-heat-need">
              {need.map((e) => (
                <li key={e.id}>
                  <Link to={`/equipment/${e.id}`}>{eqLabel(e)}</Link> <CoverageBadge coverage={e.coverage} />
                  <span className="gx-heat__products">{e.coverage === 'partial' ? '라인업 일부만 보유 — 나머지 보완 필요' : `${COVERAGE_LABELS[e.coverage]} — 자사 제품 확보 필요`}</span>
                  {rivalsOf(e.id).length > 0 && (
                    <span className="gx-heat__rivals" data-testid="gap-heat-rivals">
                      경쟁사 공급: {rivalsOf(e.id).map((x) => `${x.name}(${x.series})`).join(' · ')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {rivalCount > 0 && <p className="gx-heat__basis">경쟁사 제품: {RIVAL_BASIS}</p>}
    </div>
  );
}

