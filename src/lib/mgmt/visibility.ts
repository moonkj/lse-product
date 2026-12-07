/**
 * 과제 진행 정보(담당·일정) 표시 여부 (2026-12-08) — 고객 보기이거나 관리자 '기능 설정'에서 끄면 숨김.
 */
import { useCustomerView } from '../audience';
import { useFeature } from '../features';

export function useMgmtHidden(): boolean {
  const customer = useCustomerView();
  const on = useFeature('mgmtInfo');
  return customer || !on;
}
