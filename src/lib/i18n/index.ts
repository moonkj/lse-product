/**
 * 한국어 / 영어 (2026-12-02 사용자: "전체 영문 버전도 구현, 한/EN 선택 버튼")
 *
 * 규칙
 *  - 원문은 한국어. 화면 글자는 t('한국어 원문') 로 감싼다 → 영어일 때 사전(en/*.json)에서 찾고, 없으면 한국어 그대로.
 *  - 값이 들어가는 문장은 자리표시 {이름}: t('제품 {n}개', { n: 3 }) — 사전 키도 자리표시 그대로.
 *  - 영어 단수·복수: 값에 {n|type|types} → n 이 1 이면 type, 아니면 types (예: "{n} {n|product|products}").
 *  - 같은 한국어가 화면마다 뜻이 다르면 문맥 꼬리표 '원문@@문맥' (한국어로는 꼬리표를 떼고 보여 줌).
 *  - 한국어 상수표(COVERAGE_LABELS 등)는 그대로 두고 tTable 로 감싸 읽을 때 번역.
 *  - 데이터(기기·제품·분류 등)는 load.ts 가 src/data/en/*.json 덮어쓰기로 영어판을 만든다.
 *  - 언어를 바꾸면 App 이 화면 전체를 다시 그린다(key=lang) → 렌더 밖에서 부른 t() 도 새 언어.
 *  - 영어 사전·데이터는 영어를 고를 때만 내려받는다(./load.ts loadEnglish) — 한국어 사용자의 첫 화면 용량을 늘리지 않게 (2026-12-02 페르소나 검토).
 *  - 언어는 이 브라우저에 기억 (localStorage 'lse-lang'), 주소 ?lang=en 으로도 열 수 있음(한 번 읽으면 저장하고 주소에서 뺌).
 */
import { create } from 'zustand';

export type Lang = 'ko' | 'en';
const KEY = 'lse-lang';

/** 영어 사전에 없는 한국어 (개발 중 확인용: window.__i18nMissing) */
const missing = new Set<string>();

function initialLang(): Lang {
  try {
    const q = new URLSearchParams(window.location.search).get('lang') ?? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('lang');
    if (q === 'en' || q === 'ko') {
      window.localStorage.setItem(KEY, q);
      return q;
    }
    const saved = window.localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'ko') return saved;
  } catch {
    /* 저장소 못 씀 → 기본 한국어 */
  }
  return 'ko';
}

/** 주소의 ?lang= 은 처음 한 번만 — 언어를 바꾸면 지워서, 새로 고침 때 예전 값으로 돌아가지 않게 */
function stripLangParam() {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    if (url.searchParams.has('lang')) {
      url.searchParams.delete('lang');
      changed = true;
    }
    const [path, query] = url.hash.split('?');
    if (query) {
      const p = new URLSearchParams(query);
      if (p.has('lang')) {
        p.delete('lang');
        url.hash = p.toString() ? `${path}?${p}` : path;
        changed = true;
      }
    }
    if (changed) window.history.replaceState(window.history.state, '', url.toString());
  } catch {
    /* 무시 */
  }
}

interface LangState {
  lang: Lang;
  /** 영어는 사전·데이터를 먼저 받은 뒤 바꿈 */
  setLang: (l: Lang) => Promise<void>;
}

export const useLang = create<LangState>((set) => ({
  lang: typeof window === 'undefined' ? 'ko' : initialLang(),
  setLang: async (lang) => {
    if (lang === 'en') await (await import('./load')).loadEnglish();
    // 바꾸기 전에 새 언어 데이터·계통도 모델을 미리 만들어 둠 — 다시 그릴 때 그 시간이 겹치지 않게 (성능 2026-12-03)
    try {
      const [{ getData }, { getDiagramModel }] = await Promise.all([import('../../data/load'), import('../diagram/model')]);
      getDiagramModel(getData(lang));
    } catch {
      /* 실패해도 바꾸는 건 그대로 — 그릴 때 다시 만들고 오류는 화면 오류 경계가 안내 */
    }
    try {
      window.localStorage.setItem(KEY, lang);
    } catch {
      /* 무시 */
    }
    if (typeof window !== 'undefined') stripLangParam();
    if (typeof document !== 'undefined') document.documentElement.lang = lang;
    set({ lang });
  },
}));

/** 지금 언어 (렌더 밖에서도) */
export const currentLang = (): Lang => useLang.getState().lang;

// 영어 사전 — loadEnglish() 가 채움 (묶음 사전 이름순 + _overrides.json 마지막)
const EN: Record<string, string> = {};
let enReady = false;
/** load.ts 전용: 받은 사전을 채움 */
export function setEnglishDict(dict: Record<string, string>) {
  Object.assign(EN, dict);
  enReady = true;
}
export const isEnglishReady = () => enReady;

const fill = (s: string, vars?: Record<string, string | number>) => {
  if (!vars) return s;
  // 단수·복수 {n|type|types}
  const plural = s.replace(/\{(\w+)\|([^|{}]*)\|([^|{}]*)\}/g, (m, k: string, one: string, other: string) => (k in vars ? (Number(vars[k]) === 1 ? one : other) : m));
  return plural.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
};

/**
 * 한국어 원문 → 지금 언어 문장.
 * 같은 한국어가 화면마다 뜻이 다르면 문맥 꼬리표 '원문@@문맥' 을 쓴다 (예: t('확인@@verified')) —
 * 한국어로는 꼬리표를 떼고 보여 주고, 영어는 그 꼬리표 키로 찾는다(없으면 꼬리표 없는 키).
 */
export function t(ko: string, vars?: Record<string, string | number>): string {
  const at = ko.indexOf('@@');
  const base = at >= 0 ? ko.slice(0, at) : ko;
  if (currentLang() === 'en') {
    const en = EN[ko] ?? (at >= 0 ? EN[base] : undefined);
    if (en !== undefined) return fill(en, vars);
    if (import.meta.env.DEV && /[가-힣]/.test(base)) missing.add(ko);
  }
  return fill(base, vars);
}

/** 컴포넌트에서: 언어가 바뀌면 다시 그리도록 구독하고 t 를 돌려줌 */
export function useT() {
  useLang((s) => s.lang);
  return t;
}

if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __i18nMissing: Set<string> }).__i18nMissing = missing;

/** 테스트·점검용 (loadEnglish 뒤에 채워짐) */
export const EN_DICT = EN;

/** 한국어 글자가 들어 있으면 'ko' — 영어 화면 속 원문(문서 제목·기사)에 lang 속성으로 붙임 (WCAG 3.1.2) */
export const langOf = (s: string | undefined): 'ko' | undefined => (s && /[가-힣]/.test(s) ? 'ko' : undefined);

/**
 * 한국어 상수표를 그대로 두고 읽을 때 번역 — COVERAGE_LABELS 같은 표에 씀.
 * 키로 읽어야 함(표[키], Object.values/entries 포함 — 그때 언어로 t()). 복제(structuredClone)·모듈 최상위 스냅숏은 쓰지 말 것.
 */
export function tTable<T extends Record<string, string>>(table: T): T {
  return new Proxy(table, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      return typeof v === 'string' ? t(v) : v;
    },
  });
}

/** 언어별 캐시 키 — 영어를 골랐어도 영어 사전·데이터를 받기 전이면 'ko' (그 사이 만든 값이 영어 캐시로 굳지 않게) */
export const cacheLang = (): Lang => (currentLang() === 'en' && enReady ? 'en' : 'ko');
