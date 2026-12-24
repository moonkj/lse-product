import { t } from '../../lib/i18n';
import { useId, useState } from 'react';
import { useDragMove } from '../../lib/useDragMove';
import { COVERAGES, type Coverage } from '../../lib/schema';
import { COVERAGE_LABELS, isDimmedCoverage } from '../../lib/labels';
import { getDiagramModel } from '../../lib/diagram/model';
import { MOBILE_QUERY, useMediaQuery, type ViewMode } from '../../lib/diagram/url';
import { useCompactState } from '../layout/shellLayout';
import { announce } from '../../lib/announce';
import CoverageBadge from '../common/CoverageBadge';
import { useCustomerView } from '../../lib/audience';
import { customerCoverageCaption, isCustomerNeutral } from '../../lib/audienceLabels';

/** 데스크톱에서 사용자가 직접 접었을 때만 기억 (디자인 토론 P0-2 — 데스크톱 기본 펼침) */
const COLLAPSE_KEY = 'lse-legend-collapsed-v1';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(v: boolean) {
  try {
    if (v) localStorage.setItem(COLLAPSE_KEY, '1');
    else localStorage.removeItem(COLLAPSE_KEY);
  } catch {
    /* 저장 불가(사생활 보호 창 등) — 이번 화면에서만 유지 */
  }
}

/**
 * 계통도 범례 카드 — 캔버스 왼쪽 아래 도킹 (디자인 토론 P0-2).
 * 데스크톱: 커버리지 6종(아이콘·이름·개수) 한 줄을 늘 펼침(접기 없음), "선 종류 ▾"만 접힘(선 4종 + 참조 표시 + 공백 후보/확정 테두리).
 * 모바일·압축 화면: 기본 접힘 "범례" 버튼.
 * 커버리지 항목 = aria-pressed 버튼 → 누르면 그 상태 타일만 또렷하게(나머지는 Gap 보기 흐림과 같은 규칙, CSS :has).
 */
export default function DiagramLegend({ mode }: { mode: ViewMode }) {
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const { compact } = useCompactState();
  const collapsedByDefault = isMobile || compact;
  const model = getDiagramModel();
  const counts = model.coverageCounts;
  // 고객 보기 (2026-12-03): 미보유·개발 중·일부 보유 항목과 개수를 빼고, 패널 구성품은 'LS 수배전반에 포함'
  const cv = useCustomerView();
  const gap = mode === 'gap' && !cv;
  const shown = cv ? COVERAGES.filter((c) => !isCustomerNeutral(c)) : COVERAGES;
  const label = (c: Coverage) => (cv ? (customerCoverageCaption(c) ?? COVERAGE_LABELS[c]) : COVERAGE_LABELS[c]);
  const linesId = useId();
  // 끌어서 옮기기 (2026-12-08 사용자) — 마우스는 끌기, 휴대폰은 '범례' 버튼으로 접혀 옮기지 않음
  const move = useDragMove<HTMLDivElement>('lse-legend-pos');

  // null = 사용자 조작 없음 → 화면 크기 기본값을 따름. 데스크톱 접힘만 저장값을 씀
  // 데스크톱은 접기 버튼이 없어 늘 펼침(예전에 접어 둔 저장값도 무시). 모바일·압축 화면은 기본 접힘
  const [userOpen, setUserOpen] = useState<boolean | null>(() => (readCollapsed() ? false : null));
  const collapsed = collapsedByDefault ? (userOpen === null ? true : !userOpen) : false;
  const [linesOpen, setLinesOpen] = useState(false);
  const [focus, setFocus] = useState<Coverage | null>(null);

  const setOpen = (open: boolean) => {
    setUserOpen(open);
    if (!collapsedByDefault) writeCollapsed(!open);
  };

  const toggleFocus = (c: Coverage) => {
    const next = focus === c ? null : c;
    setFocus(next);
    announce(next ? t('{label} 기기 강조', { label: cv ? (customerCoverageCaption(c) ?? COVERAGE_LABELS[c]) : COVERAGE_LABELS[c] }) : t('강조 해제'));
  };

  if (collapsed) {
    return (
      <div className="dlegend dlegend--collapsed" data-testid="legend-card" data-diagram-obscures="">
        <button
          type="button"
          className="dlegend__open"
          data-testid="legend-toggle"
          aria-expanded="false"
          onClick={() => setOpen(true)}
        >
          {t('범례')} <span aria-hidden="true">▴</span>
        </button>
      </div>
    );
  }

  return (
    <div
      ref={move.ref}
      style={move.style}
      {...move.handlers}
      className="dlegend dlegend--movable"
      data-testid="legend-card"
      data-focus={focus ?? undefined}
      data-diagram-obscures=""
      role="group"
      aria-label={t('범례')}
    >
      <div className="dlegend__row">
        <button
          type="button"
          className="dlegend__grip"
          data-drag-handle=""
          data-testid="legend-grip"
          title={t('끌어서 옮기기 · 두 번 누르면 처음 자리로')}
          aria-label={t('범례 처음 자리로')}
          onClick={(e) => e.detail === 0 && move.reset()}
        >
          <span aria-hidden="true">⠿</span>
        </button>
        <ul className="dlegend__list" aria-label={t('보유 상태 범례')} data-testid="legend">
          {shown.map((c) => {
            const faded = gap && isDimmedCoverage(c);
            // 개수 0 인 칸은 흐리게 (2026-12-24 전문가 토론: 8칸은 두되 읽을 칸만 또렷하게)
            const zero = !cv && counts[c] === 0;
            return (
              <li
                key={c}
                className={`dlegend__item${faded ? ' dlegend__item--faded' : ''}${zero ? ' dlegend__item--zero' : ''}`}
                data-testid={`legend-item-${c}`}
              >
                <button
                  type="button"
                  className="dlegend__btn"
                  aria-pressed={focus === c}
                  title={focus === c ? t('강조 해제') : t('{label} 기기만 강조', { label: label(c) })}
                  onClick={() => toggleFocus(c)}
                >
                  <CoverageBadge coverage={c} variant="icon" />
                  <span className="dlegend__label">{label(c)}</span>
                  {!cv && (
                    <>
                      <span className="visually-hidden">&nbsp;</span>
                      <span className="dlegend__count">{counts[c]}</span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <span className="dlegend__divider" aria-hidden="true" />
        <button
          type="button"
          className="dlegend__lines-btn"
          data-testid="legend-lines-toggle"
          aria-expanded={linesOpen}
          aria-controls={linesId}
          onClick={() => setLinesOpen((v) => !v)}
        >
          {t('선 종류')} <span aria-hidden="true">{linesOpen ? '▴' : '▾'}</span>
        </button>
        {/* 데스크톱은 늘 펼침 — 끝의 뜻 없는 '▾'(접기) 제거 (E5 P0). 기본 접힘 화면(모바일·압축)만 글자 '접기' 버튼 */}
        {collapsedByDefault && (
          <button
            type="button"
            className="dlegend__close"
            data-testid="legend-collapse"
            aria-expanded="true"
            aria-label={t('범례 접기')}
            onClick={() => setOpen(false)}
          >
            {t('접기')}
          </button>
        )}
      </div>
      {linesOpen && (
        <div className="dlegend__more" id={linesId}>
          <ul className="dlegend__lines" aria-label={t('선 범례')}>
            <li>
              <span className="dlegend__sw dlegend__sw--power" aria-hidden="true" />
              {t('전력선')}
            </li>
            <li>
              <span className="dlegend__sw dlegend__sw--signal" aria-hidden="true" />
              {t('신호선 (점선)')}
            </li>
            <li>
              <span className="dlegend__sw dlegend__sw--bus" aria-hidden="true" />
              {t('모선')}
            </li>
            <li>
              <span className="dlegend__sw dlegend__sw--power" aria-hidden="true" />
              <span className="dlegend__chip" aria-hidden="true">
                {t('택1')}
              </span>
              {t('택1 연결 (어느 하나)')}
            </li>
            <li>
              <span className="dlegend__ref" aria-hidden="true">
                ↗
              </span>
              {t('중복 표시 — 같은 기기를 다른 자리에 한 번 더 그린 것 (개수에서 뺌)')}
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
