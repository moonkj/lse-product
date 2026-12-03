/**
 * 공유 링크·QR 주소에 지금 언어와 고객 보기를 실음 (2026-12-03 전문가 검토 — 영업: 영어로 보낸 링크가 한국어로 열림, QR 은 늘 첫 화면)
 * 해시 라우터 주소(#/경로?질의)의 질의에 lang=en / cv=1 을 넣는다. 한국어·내부 보기면 아무것도 넣지 않음.
 */
import { currentLang } from './i18n';
import { isCustomerView } from './audience';

export function withShareParams(url: string): string {
  const add: [string, string][] = [];
  if (currentLang() === 'en') add.push(['lang', 'en']);
  if (isCustomerView()) add.push(['cv', '1']);
  if (!add.length) return url;
  const hashAt = url.indexOf('#');
  if (hashAt < 0) {
    const u = new URL(url, typeof window !== 'undefined' ? window.location.href : 'https://example.invalid/');
    for (const [k, v] of add) u.searchParams.set(k, v);
    return u.toString();
  }
  const base = url.slice(0, hashAt);
  const [path, query = ''] = url.slice(hashAt + 1).split('?');
  const p = new URLSearchParams(query);
  for (const [k, v] of add) p.set(k, v);
  return `${base}#${path}?${p.toString()}`;
}

/** 지금 보고 있는 화면 주소 (공유·QR 용) */
export const currentShareUrl = (): string => withShareParams(typeof window !== 'undefined' ? window.location.href : '');
