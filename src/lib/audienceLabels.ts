/**
 * 고객 보기에서 커버리지를 어떻게 보일지 (2026-12-03 전문가 검토 — 영업: '자사 제품 없음'·빨간 테두리가 고객 앞에 그대로 나옴).
 *  - 자사 제품이 없는 기기(미보유·개발 중)는 '별도 공급' — 중립색, 배지 없음
 *  - 패널 구성품(타사 조달)은 'LS 수배전반에 포함'
 *  - 일부 보유는 배지·황색 테두리 없이 중립 (부제는 그대로)
 *  - 보유·계열사·해당 없음은 내부 보기와 같게
 * 화면 글자는 쓸 때 t() 로 감싼다 (모듈 최상위에서 t() 를 부르지 않음).
 */
import type { Coverage } from './schema';
import { t } from './i18n';

/** 고객 보기에서 중립(배지·강조 테두리 없음)으로 보일 커버리지 */
export const CUSTOMER_NEUTRAL: readonly Coverage[] = ['missing', 'developing', 'partial'];

export const isCustomerNeutral = (c: Coverage): boolean => CUSTOMER_NEUTRAL.includes(c);

/** 고객 보기 캡션 — 바꿀 필요 없으면 undefined */
export function customerCoverageCaption(c: Coverage): string | undefined {
  if (c === 'missing' || c === 'developing') return t('별도 공급');
  if (c === 'sourced') return t('LS 수배전반에 포함');
  return undefined;
}
