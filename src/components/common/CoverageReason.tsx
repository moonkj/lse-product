import type { EquipmentType } from '../../lib/schema';
import { coverageReason, coverageReasonLabel } from '../../lib/labels';
import { useCustomerView } from '../../lib/audience';
import GapNoteText from './GapNoteText';
import './CoverageReason.css';

/** 일부 보유·미보유 이유 한 줄 (머리말 + 내용) — 상세 패널·기기 페이지 공용. 고객 보기·보유 기기는 그리지 않음 (2026-12-07 사용자) */
export default function CoverageReason({ eq, testId }: { eq: Pick<EquipmentType, 'coverage' | 'gapNote'>; testId: string }) {
  const cv = useCustomerView();
  const reason = coverageReason(eq);
  if (cv || !reason) return null;
  return (
    <p className={`dp-reason dp-reason--${eq.coverage}`} data-testid={testId}>
      <b className="dp-reason__label">{coverageReasonLabel(eq.coverage)}</b>
      <GapNoteText text={reason} />
    </p>
  );
}
