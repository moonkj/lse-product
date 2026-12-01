/**
 * 경쟁 대응 — 자사 대응 불가·제한 제품 상세 (2026-12-02 사용자: "불가능 제품을 좀 더 상세히")
 * 기기마다 대응 수준 · 이유 · 대응 방안 · 같은 계통의 자사 제품 · 개발·조달 시 확인할 사양 · 판정 근거.
 * 기사 속 제품은 펼쳐 두고, 프로젝트 구성 기기는 접어 둔다.
 */
import { Link } from 'react-router-dom';
import CoverageBadge from '../../components/common/CoverageBadge';
import { GAP_LEVEL_LABEL, type GapDetail } from '../../lib/counter/gap';

export type GapItem = GapDetail & { origin: string };

const SECTION_ID = 'cnt-gap';

/** 상세 섹션(또는 그 안의 한 기기)으로 스크롤하고 펼친다 */
export function scrollToGap(eq?: string) {
  const el = document.getElementById(eq ? `${SECTION_ID}-${eq}` : SECTION_ID);
  if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const focusEl = (el.querySelector('summary') as HTMLElement | null) ?? el;
  focusEl.focus({ preventScroll: true });
}

export default function GapSection({ gaps }: { gaps: GapItem[] }) {
  const counts = gaps.reduce<Record<string, number>>((m, g) => ((m[g.level] = (m[g.level] ?? 0) + 1), m), {});
  return (
    <section id={SECTION_ID} tabIndex={-1} className="cnt-group cnt-group--gap" aria-labelledby="cnt-gap-h" data-testid="counter-gap">
      <div className="cnt-group__head">
        <h2 id="cnt-gap-h" className="cnt-group__title">
          자사 대응 불가·제한 제품 상세 <span className="cnt-group__n">{gaps.length}</span>
        </h2>
      </div>
      <p className="cnt-group__desc">
        기사와 프로젝트에 나온 제품 중 자사 제품으로 바로 대응하기 어려운 것입니다. 이유와 그래도 할 수 있는 대응 방안, 같은 계통에서 함께 제안할 자사 제품을 보여 줍니다.
        {counts.none ? ` 대응 불가 ${counts.none}` : ''}
        {counts.out ? ` · 범위 밖 ${counts.out}` : ''}
        {counts.developing ? ` · 개발 중 ${counts.developing}` : ''}
        {counts.alternative ? ` · 다른 경로 공급 ${counts.alternative}` : ''}
        {counts.partial ? ` · 일부 대응 ${counts.partial}` : ''}
      </p>
      <ul className="cnt-gaps">
        {gaps.map((g) => (
          <li key={g.eq}>
            <details id={`${SECTION_ID}-${g.eq}`} className={`pg-card cnt-gap cnt-gap--${g.level}`} open={!g.origin.endsWith('프로젝트 구성')} data-testid={`counter-gap-${g.eq}`}>
              <summary className="cnt-gap__sum">
                <span className="cnt-gap__name">{g.name}</span>
                <CoverageBadge coverage={g.coverage} />
                <span className="cnt-gap__level">{GAP_LEVEL_LABEL[g.level]}</span>
                <span className="cnt-gap__origin">{g.origin}</span>
              </summary>
              <dl className="cnt-gap__dl">
                <dt>이유</dt>
                <dd data-testid="counter-gap-reason">{g.reason}</dd>
                <dt>대응 방안</dt>
                <dd>
                  <ul className="cnt-gap__opts">
                    {g.options.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                </dd>
                {g.neighbors.length > 0 && (
                  <>
                    <dt>함께 제안할 자사 제품</dt>
                    <dd>
                      <p className="cnt-muted">{g.neighborRole ? `${g.neighborRole} 자사 기기` : '계통도에서 이 기기와 바로 이어지는 자사 보유 기기'}</p>
                      <ul className="cnt-products">
                        {g.neighbors.map((n) => (
                          <li key={n.eq}>
                            <Link to={`/equipment/${n.eq}`} className="cnt-product" data-testid="counter-gap-neighbor">
                              {n.name}
                              {n.products ? ` · 제품 ${n.products}` : ''}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </>
                )}
                {g.checkSpec && (
                  <>
                    <dt>개발·조달 시 확인할 사양</dt>
                    <dd>{g.checkSpec}</dd>
                  </>
                )}
                {g.basis && (
                  <>
                    <dt>판정 근거</dt>
                    <dd className="cnt-muted">{g.basis}</dd>
                  </>
                )}
              </dl>
              <p className="cnt-hit__more">
                <Link to={`/equipment/${g.eq}`}>{g.name} 기기 설명 보기 →</Link>
              </p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
