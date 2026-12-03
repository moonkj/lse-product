/**
 * 경쟁 대응 — 자사 대응 불가·제한 제품 상세 (2026-12-02 사용자: "불가능 제품을 좀 더 상세히")
 * 기기마다 대응 수준 · 이유 · 대응 방안 · 같은 계통의 자사 제품 · 개발·조달 시 확인할 사양 · 판정 근거.
 * 기사 속 제품은 펼쳐 두고, 프로젝트 구성 기기는 접어 둔다.
 */
import { NextMilestoneFor } from '../../components/mgmt/MgmtSection';
import { Link } from 'react-router-dom';
import CoverageBadge from '../../components/common/CoverageBadge';
import { GAP_LEVEL_LABEL, type GapDetail } from '../../lib/counter/gap';
import { t } from '../../lib/i18n';

/** origin: 화면 표기(이미 번역됨) · fromProject: 프로젝트 구성 기기(접어 둠) */
export type GapItem = GapDetail & { origin: string; fromProject?: boolean };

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
          {t('자사 대응 불가·제한 제품 상세')} <span className="cnt-group__n">{gaps.length}</span>
        </h2>
      </div>
      <p className="cnt-group__desc">
        {t('기사와 프로젝트에 나온 제품 중 자사 제품으로 바로 대응하기 어려운 것입니다. 이유와 그래도 할 수 있는 대응 방안, 같은 계통에서 함께 제안할 자사 제품을 보여 줍니다.')}
        {counts.none ? ` ${t('대응 불가 {n}', { n: counts.none })}` : ''}
        {counts.out ? ` · ${t('범위 밖 {n}', { n: counts.out })}` : ''}
        {counts.developing ? ` · ${t('개발 중 {n}', { n: counts.developing })}` : ''}
        {counts.alternative ? ` · ${t('다른 경로 공급 {n}', { n: counts.alternative })}` : ''}
        {counts.partial ? ` · ${t('일부 대응 {n}', { n: counts.partial })}` : ''}
      </p>
      <ul className="cnt-gaps">
        {gaps.map((g) => (
          <li key={g.eq}>
            <details id={`${SECTION_ID}-${g.eq}`} className={`pg-card cnt-gap cnt-gap--${g.level}`} open={!g.fromProject} data-testid={`counter-gap-${g.eq}`}>
              <summary className="cnt-gap__sum">
                <span className="cnt-gap__name">{g.name}</span>
                <CoverageBadge coverage={g.coverage} />
                <span className="cnt-gap__level">{GAP_LEVEL_LABEL[g.level]}</span>
                <span className="cnt-gap__origin">{g.origin}</span>
              </summary>
              <dl className="cnt-gap__dl">
                <dt>{t('이유')}</dt>
                <dd data-testid="counter-gap-reason">{g.reason}</dd>
                {g.level === 'developing' && (
                  <>
                    <dt className="internal-only">{t('개발 일정')}</dt>
                    <dd className="internal-only">
                      <NextMilestoneFor equipmentId={g.eq} />
                    </dd>
                  </>
                )}
                <dt>{t('대응 방안')}</dt>
                <dd>
                  <ul className="cnt-gap__opts">
                    {g.options.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                </dd>
                {g.neighbors.length > 0 && (
                  <>
                    <dt>{t('함께 제안할 자사 제품')}</dt>
                    <dd>
                      <p className="cnt-muted">{g.neighborRole ? t('{role} 자사 기기', { role: g.neighborRole }) : t('계통도에서 이 기기와 바로 이어지는 자사 보유 기기')}</p>
                      <ul className="cnt-products">
                        {g.neighbors.map((n) => (
                          <li key={n.eq}>
                            <Link to={`/equipment/${n.eq}`} className="cnt-product" data-testid="counter-gap-neighbor">
                              {n.name}
                              {n.products ? ` · ${t('제품 {n}', { n: n.products })}` : ''}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </>
                )}
                {g.checkSpec && (
                  <>
                    <dt>{t('개발·조달 시 확인할 사양')}</dt>
                    <dd>{g.checkSpec}</dd>
                  </>
                )}
                {g.basis && (
                  <>
                    <dt>{t('판정 근거')}</dt>
                    <dd className="cnt-muted">{g.basis}</dd>
                  </>
                )}
              </dl>
              <p className="cnt-hit__more">
                <Link to={`/equipment/${g.eq}`}>{t('{name} 기기 설명 보기 →', { name: g.name })}</Link>
              </p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
