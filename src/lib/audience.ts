/**
 * 고객 보기 모드 (2026-12-03 전문가 5명 검토 — 영업: 라인업 공백·'개발 필요'·입찰 배지·경쟁 비교·내부 담당자/일정이
 * 기본 화면·발표 모드·인쇄물·CSV 에 그대로 나와 고객 앞에서 쓰기 위험 → 한 번에 숨기는 스위치).
 *
 *  - 켜는 법: 헤더 '고객 보기' 스위치, 주소 ?cv=1 (공유 링크·QR 에 함께 실림)
 *  - 켜지면 <html data-audience="customer"> — 화면은 CSS([data-audience='customer'])로, 코드는 isCustomerView() 로 숨김
 *  - 이 탭 동안 기억 (sessionStorage) — 내부 사용자가 실수로 계속 고객 보기로 남지 않게 브라우저를 닫으면 풀림
 *  (주소 이름 'view' 는 계통도 보기 방식(?view=map|stage)이 이미 써서 cv 를 씀)
 */
import { create } from 'zustand';

const KEY = 'lse-customer-view';

function initial(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const qs = new URLSearchParams(window.location.search);
    const hs = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    const q = qs.get('cv') ?? hs.get('cv');
    if (q === '1' || q === '0') {
      sessionStorage.setItem(KEY, q);
      return q === '1';
    }
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function apply(on: boolean) {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.dataset.audience = 'customer';
  else delete document.documentElement.dataset.audience;
}

interface AudienceState {
  customer: boolean;
  setCustomer: (on: boolean) => void;
}

export const useAudience = create<AudienceState>((set) => {
  const on = initial();
  apply(on);
  return {
    customer: on,
    setCustomer: (v) => {
      try {
        sessionStorage.setItem(KEY, v ? '1' : '0');
      } catch {
        /* 무시 */
      }
      apply(v);
      set({ customer: v });
    },
  };
});

/** 렌더 밖에서도 */
export const isCustomerView = (): boolean => useAudience.getState().customer;
/** 컴포넌트에서 (바뀌면 다시 그림) */
export const useCustomerView = (): boolean => useAudience((s) => s.customer);
