/**
 * 과제 진행 정보(담당·일정) 표시 여부 (2026-12-08) — 고객 보기이거나 관리자 '기능 설정'에서 끄면 숨김.
 * 로그인이 켜져 있으면 1레벨(일반 사용자)에게도 숨김 (2026-12-08 사용자: "1레벨 - 일반 사용자(과제진행사항 안보임)").
 */
import { useCustomerView } from '../audience';
import { useLevel } from '../auth';
import { useFeature } from '../features';

export function useMgmtHidden(): boolean {
  const customer = useCustomerView();
  const on = useFeature('mgmtInfo');
  const level = useLevel();
  return customer || !on || (level !== null && level < 2);
}
