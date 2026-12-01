/**
 * 보유율 히트맵 (2026-12-01 UX/UI 토론 — 임원: "한 화면으로 공백이 어디 몰렸는지")
 * 행 = 계층, 열 = 기기 범주. 칸 = 보유(일부 보유는 0.5) / 전체, 색은 빨강(0%) → 노랑 → 초록(100%). 해당 없음 기기는 뺌.
 * 칸을 누르면 그 계층만 아래 목록에 보임. 색만으로 구분하지 않게 칸마다 숫자를 함께 씀.
 */
import { useMemo } from 'react';
import { CATEGORY_LABELS, isMainLayer } from '../lib/labels';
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
    const m = new Map<string, { owned: number; total: number; names: string[] }>();
    for (const e of equipment) {
      if (e.coverage === 'na') continue;
      const k = `${e.layer}|${e.category}`;
      const c = m.get(k) ?? { owned: 0, total: 0, names: [] };
      c.total += 1;
      c.owned += e.coverage === 'owned' ? 1 : e.coverage === 'partial' ? 0.5 : 0;
      c.names.push(`${e.abbr ?? e.name}(${e.coverage === 'owned' ? '보유' : e.coverage === 'partial' ? '일부' : '보완'})`);
      m.set(k, c);
    }
    return m;
  }, [equipment]);
  const cats = CATS.filter((c) => LAYERS.some((l) => grid.has(`${l}|${c}`)));
  const rows = LAYERS.filter((l) => cats.some((c) => grid.has(`${l}|${c}`)));
  return (
    <section className="pg-card gx-card" aria-labelledby="gx-heat-h" data-testid="gap-heatmap">
      <div className="gx-card__head">
        <h2 id="gx-heat-h">보유율 히트맵</h2>
        <p className="gx-card__hint">계층 × 기기 범주. 칸 = 보유 / 전체(일부 보유는 절반). 칸을 누르면 아래 목록이 그 계층만 보입니다.</p>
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
                  return (
                    <td key={c}>
                      <button
                        type="button"
                        className="gx-heat__cell"
                        style={{ background: heatColor(r), color: r > 0.28 && r < 0.82 ? '#1a1a1a' : '#fff', textShadow: r > 0.28 && r < 0.82 ? 'none' : undefined }}
                        title={v.names.join(', ')}
                        onClick={() => onPick(l)}
                        aria-label={`${Math.round(r * 100)}% ${v.total}종 — ${LAYER_LABELS[l]} ${CATEGORY_LABELS[c]}: ${v.names.join(', ')}`}
                        data-testid={`gap-heat-${l}-${c}`}
                      >
                        {Math.round(r * 100)}%<small>{v.total}종</small>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="gx-heat__scale" aria-hidden="true">
        <span>0%</span>
        <i style={{ background: `linear-gradient(90deg, ${heatColor(0)}, ${heatColor(0.5)}, ${heatColor(1)})` }} />
        <span>100%</span>
      </div>
    </section>
  );
}
