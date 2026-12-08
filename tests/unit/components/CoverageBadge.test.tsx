/**
 * 컴포넌트 테스트 (CT-01) — CoverageBadge (6상태, v0.6 R3): 색약 대응 = 색(클래스) + 아이콘 + 텍스트 라벨 3중 표시
 * docs/test-plan.md §3b
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import CoverageBadge, { COVERAGE_ICONS } from '../../../src/components/common/CoverageBadge';
import { COVERAGES, COVERAGE_LABELS } from '../../../src/lib/schema';

afterEach(cleanup);

describe('CT-01 CoverageBadge', () => {
  // 2026-12-08 사용자: 미보유도 해당 없음(발전기)처럼 회색 – → 아이콘은 그 둘만 같고 라벨은 7개 모두 다름
  it('7개 상태 라벨은 모두 다르고, 아이콘은 미보유·해당 없음만 같은 – (나머지는 모양으로 구분)', () => {
    expect(COVERAGES).toHaveLength(7);
    expect(COVERAGES).toContain('developing');
    expect(COVERAGES).toContain('sourced');
    expect(COVERAGES.every((c) => !!COVERAGE_ICONS[c]?.trim()), '아이콘 없는 상태').toBe(true);
    expect(new Set(COVERAGES.map((c) => COVERAGE_ICONS[c])).size).toBe(6);
    expect(COVERAGE_ICONS.missing).toBe(COVERAGE_ICONS.na);
    expect(new Set(COVERAGES.map((c) => COVERAGE_LABELS[c])).size).toBe(7);
  });

  it('sourced 라벨은 "패널 구성품" 을 포함 (사용자 승인 용어)', () => {
    render(<CoverageBadge coverage="sourced" testId="badge" />);
    expect(screen.getByTestId('badge')).toHaveTextContent('패널 구성품');
  });

  it.each(COVERAGES)('%s: 색 클래스 + 아이콘 + 라벨 텍스트를 함께 렌더', (c) => {
    render(<CoverageBadge coverage={c} testId="badge" />);
    const badge = screen.getByTestId('badge');
    expect(badge).toHaveAttribute('data-coverage', c);
    expect(badge).toHaveClass(`cov-badge--${c}`); // 색은 상태별 클래스로 지정
    const icon = screen.getByTestId(`coverage-icon-${c}`);
    expect(icon).toHaveTextContent(COVERAGE_ICONS[c]);
    expect(icon).toHaveAttribute('aria-hidden', 'true'); // 아이콘은 장식, 의미는 라벨이 전달
    expect(badge).toHaveTextContent(COVERAGE_LABELS[c]);
  });

  it.each(COVERAGES)('%s: showLabel=false 여도 스크린리더용 라벨은 남는다', (c) => {
    render(<CoverageBadge coverage={c} showLabel={false} testId="badge" />);
    const hidden = screen.getByText(COVERAGE_LABELS[c]);
    expect(hidden).toHaveClass('visually-hidden');
    expect(screen.getByTestId(`coverage-icon-${c}`)).toBeInTheDocument();
  });
});
