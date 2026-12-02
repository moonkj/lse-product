/**
 * 데이터 영어판 덮어쓰기 — src/data/en/<원본 파일명>.json
 *  덮어쓰기 파일은 원본 구조를 그대로 따르되 바꿀 글자만 넣는다.
 *  - 문자열: 그대로 바꿈
 *  - 객체: 키마다 재귀
 *  - 배열: 같은 자리(순서)끼리 재귀. 단, 원본이 id·code 가 있는 객체 배열이면 덮어쓰기는 { [id 또는 code]: {...} } 객체로 써도 됨
 */
import { currentLang, isEnglishReady } from './index';

type J = unknown;

const isObj = (v: J): v is Record<string, J> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function overlay<T>(src: T, ov: J): T {
  if (ov === undefined || ov === null) return src;
  if (typeof src === 'string') return (typeof ov === 'string' ? ov : src) as T;
  if (Array.isArray(src)) {
    if (Array.isArray(ov)) return src.map((v, i) => overlay(v, ov[i])) as T;
    if (isObj(ov))
      return src.map((v) => {
        const key = isObj(v) ? ((v.id ?? v.code) as string | undefined) : undefined;
        return key !== undefined && key in ov ? overlay(v, ov[key]) : v;
      }) as T;
    return src;
  }
  if (isObj(src) && isObj(ov)) {
    const out: Record<string, J> = { ...src };
    for (const k of Object.keys(ov)) if (k in src) out[k] = overlay(src[k], ov[k]);
    return out as T;
  }
  return src;
}

// 영어 덮어쓰기 파일 — <이름>.json 과 나눠 쓴 <이름>.<조각>.json 을 합침 (없으면 undefined). loadEnglish() 가 채움
let files: Record<string, J> = {};
/** load.ts 전용 */
export function setOverlayFiles(f: Record<string, J>) {
  files = f;
  merged.clear();
  memo.clear();
}

function deepMerge(a: J, b: J): J {
  if (isObj(a) && isObj(b)) {
    const out: Record<string, J> = { ...a };
    for (const k of Object.keys(b)) out[k] = k in a ? deepMerge(a[k], b[k]) : b[k];
    return out;
  }
  return b ?? a;
}

const merged = new Map<string, J>();
/** 'equipment-types' → 덮어쓰기 (equipment-types.json + equipment-types.*.json) */
export function enOverlay(name: string): J {
  if (merged.has(name)) return merged.get(name);
  let out: J = undefined;
  for (const [path, v] of Object.entries(files)) {
    const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/, '');
    if (base === name || base.startsWith(`${name}.`)) out = out === undefined ? v : deepMerge(out, v);
  }
  merged.set(name, out);
  return out;
}

/**
 * getData() 밖에서 직접 불러 쓰는 데이터 JSON(stages·builder-templates·market-* 등)용 —
 * 지금 언어가 영어면 덮어쓰기를 입힌 값(언어마다 한 번만 만듦). 모듈 최상위가 아니라 쓸 때 부른다.
 */
const memo = new Map<string, J>();
export function localized<T>(json: T, name: string): T {
  if (currentLang() !== 'en') return json;
  // 영어 덮어쓰기를 아직 받기 전이면 원본을 주되 기억하지 않음
  if (!isEnglishReady()) return json;
  if (!memo.has(name)) memo.set(name, overlay(json, enOverlay(name)));
  return memo.get(name) as T;
}
