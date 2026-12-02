/**
 * 경쟁 대응 — 뉴스 제목·요약이나 경쟁사 제품명에서 경쟁사와 제품군을 찾아 자사 대응 기기·제품으로 잇는다.
 * 규칙 사전 기반(키워드·경쟁사 제품 시리즈명), 서버·AI 없음. 결과는 '참고'이며 실제 대응 가능 여부는 사업부 판단.
 *  · 제품군 키워드(국·영문) → 자사 기기 id (점수)
 *  · 경쟁사 시리즈명(예: Masterpact → ACB, Altivar → 인버터) → 자사 기기 id (점수 높게)
 *  · 프로젝트성 키워드(데이터센터·변전소·태양광·ESS·철도·공장) → 계통 묶음 + 단선도 예시
 *  · 경쟁사 제품이 자사 사업 범위 밖(전동기 등)이면 그 주변 자사 기기(인버터·소프트스타터·MMS)로 '연관 대응'
 */
import { getData } from '../../data/load';
import type { Coverage } from '../schema';
import { tTable } from '../i18n';
import { localized } from '../i18n/overlay';
// 사전 원본 — 공개 파일 counter-index.json(scripts/build-counter-index.mjs)도 이 파일로 만든다
import dict from '../../data/counter-dict.json';

export interface Competitor {
  id: string;
  name: string;
  aliases: string[];
}

export const COMPETITORS: Competitor[] = dict.competitors;

/** [키워드(소문자), 기기 id, 점수] — 제품군 일반어 */
export const TERMS = dict.terms as [string, string, number][];

/** [경쟁사 시리즈명(소문자), 기기 id] — 시리즈명이 나오면 점수 5 */
export const SERIES = dict.series as [string, string][];

/** 프로젝트성 키워드 → 계통 묶음 (단선도 예시 id) */
export interface ProjectKind {
  id: 'datacenter' | 'substation' | 'grid' | 'renewable' | 'factory' | 'railway';
  label: string;
  terms: string[];
  equipment: string[];
  preset?: 'datacenter' | 'substation' | 'grid';
}
export const PROJECT_KINDS = dict.projects as ProjectKind[];

/** 자사 범위 밖 기기를 경쟁사가 낼 때 대신 보여 줄 주변 자사 기기 */
export const ADJACENT: Record<string, string[]> = dict.adjacent;

/** 연관 기기가 범위 밖 기기와 어떻게 함께 쓰이는지 (화면 문구: '전동기를 기동·제어·보호할 때 함께 쓰는 자사 제품') */
export const ADJACENT_ROLE: Record<string, string> = dict.adjacentRole;

/** 함께 구성되는 자사 기기 (ESS 기사 → PCS 도 관련 제품, 2026-12-01 사용자) */
export const COMPANION: Record<string, string[]> = (dict as { companion?: Record<string, string[]> }).companion ?? {};
export const COMPANION_ROLE: Record<string, string> = (dict as { companionRole?: Record<string, string> }).companionRole ?? {};

export interface EquipmentHit {
  eq: string;
  score: number;
  terms: string[];
  /** 프로젝트 묶음에서 가져온 기기 (기사에 제품군이 없을 때 화면이 채움) — 프로젝트 이름 */
  project?: string;
  /** 그중 본문에서만 찾은 말 */
  bodyTerms?: string[];
  /** 경쟁사 제품이 자사 범위 밖이라 연관 기기로 보여 주는 것 */
  adjacentTo?: string;
  /** 걸린 자사 기기와 함께 구성되는 자사 기기 (예: ESS → PCS) — 그 기기 id */
  companionOf?: string;
}

export interface MatchResult {
  competitors: Competitor[];
  hits: EquipmentHit[];
  projects: ProjectKind[];
}

// 'PCs'(개인용 컴퓨터)는 전력변환장치 PCS 가 아님 — 소문자로 바꾸기 전에 구분 (2026-12-01 lse-news 칩 점검)
const norm = (s: string) => ` ${s.replace(/\bPCs\b/g, 'personal computers').toLowerCase().replace(/[‐-―]/g, '-').replace(/\s+/g, ' ')} `;

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 영문 낱말 뒤에 붙어도 같은 말로 보는 꼬리 (charger·charging, switchgears, protection …) */
const LATIN_TAIL = '(?:s|es|ing|er|ers|ed|ion|ions|or|ors)?';

/**
 * 영문 약어(4자 이하)는 정확히 단어 경계로, 그보다 긴 영문 말은 앞은 단어 경계·뒤는 흔한 꼬리까지만
 * (2026-12-01: 'drive'⊂'driven', 'ability'⊂'capability' 오연결). 한글은 그대로 포함 검사.
 */
// 말마다 정규식을 한 번만 만든다 (긴 파일 분석에서 줄마다 수백 개를 새로 만들어 화면이 멈추던 문제, 2026-12-01)
const reCache = new Map<string, RegExp | null>();
function termRe(term: string): RegExp | null {
  let re = reCache.get(term);
  if (re === undefined) {
    if (/^[a-z0-9-]{1,4}$/.test(term)) re = new RegExp(`(^|[^a-z0-9])${esc(term)}([^a-z0-9]|$)`);
    else if (/^[a-z0-9 \-]+$/.test(term)) re = new RegExp(`(^|[^a-z0-9])${esc(term)}${LATIN_TAIL}(?=[^a-z0-9]|$)`);
    else if (WORD_START.has(term)) re = new RegExp(`(^|[^가-힣])${esc(term)}`);
    else re = null;
    reCache.set(term, re);
  }
  return re;
}
function contains(text: string, term: string): boolean {
  const re = termRe(term);
  return re ? re.test(text) : text.includes(term);
}

/** 앞에 한글이 붙으면 다른 낱말인 짧은 말 (예: '한전' ⊂ '대한전력전자', 2026-12-01) — 사전 wordStart */
const WORD_START = new Set<string>((dict as { wordStart?: string[] }).wordStart ?? []);

/** 제목에 이 말이 있으면 그 기기는 빼는 문맥 (예: '중압' 배전반 → 저압 배전반 아님) — 사전 exclude */
const EXCLUDE: Record<string, string[]> = (dict as { exclude?: Record<string, string[]> }).exclude ?? {};

/** 본문에서만 찾은 말의 비중 (제목 1) — 본문은 길어 곁가지 언급이 많다 */
export const BODY_WEIGHT = 0.4;
/** 본문에서만 찾은 제품군은 본문 원점수가 이만큼은 돼야 남김 (일반어 한 번 스친 것은 버림) */
export const BODY_MIN_RAW = 3;

/** 자사 라인업에 아예 없는 제품 종류 (정류기 등) — 사양 분석에서 '개발 필요'로 판정 (2026-12-01) */
export interface NotInLineup {
  id: string;
  label: string;
  terms: string[];
  /** 이 말이 함께 있으면 자사 공급 범위 (예: 철도 직류 전력설비의 DC 정류기 — 공식 제품 페이지 2026-12-01 확인) */
  unless?: string[];
}
export const NOT_IN_LINEUP: NotInLineup[] = (dict as { notInLineup?: NotInLineup[] }).notInLineup ?? [];
/**
 * 화면 표시용 사전 글자 (영어면 src/data/en/counter-dict.json 덮어쓰기) — 매칭은 원본 dict 로만.
 * 프로젝트 이름·연관/함께 쓰는 역할 문구·라인업 밖 제품 이름·경쟁사 이름.
 */
type DictDisplay = {
  competitors: { id: string; name: string }[];
  projects: { id: string; label: string }[];
  adjacentRole: Record<string, string>;
  companionRole?: Record<string, string>;
  notInLineup?: { id: string; label: string }[];
};
const shown = () => localized(dict as unknown as DictDisplay, 'counter-dict');
export const projectLabel = (p: { id: string; label: string }) => shown().projects.find((x) => x.id === p.id)?.label ?? p.label;
export const notInLineupLabel = (k: { id: string; label: string }) => shown().notInLineup?.find((x) => x.id === k.id)?.label ?? k.label;
export const competitorName = (c: { id: string; name: string }) => shown().competitors.find((x) => x.id === c.id)?.name ?? c.name;
export const adjacentRole = (eq: string): string | undefined => shown().adjacentRole[eq];
export const companionRole = (eq: string): string | undefined => shown().companionRole?.[eq];

export function findNotInLineup(input: string): NotInLineup[] {
  const t = norm(input);
  return NOT_IN_LINEUP.filter((k) => k.terms.some((term) => contains(t, term)) && !(k.unless ?? []).some((w) => contains(t, w)));
}

export function matchText(input: string): MatchResult {
  return matchParts(input, '');
}

/**
 * 기사 제목 + 본문으로 판단. 제목에서 찾은 말은 그대로, 본문에서만 찾은 말은 BODY_WEIGHT 비중.
 * 본문에서만 나온 제품군은 본문 점수가 BODY_MIN_RAW 이상일 때만 (시리즈명 1개 또는 구체 키워드 여러 개).
 * 본문에 여러 번 나오는 제품군은 횟수만큼 조금 더 (최대 +1).
 */
export function matchArticle(title: string, body: string): MatchResult {
  return matchParts(title, body);
}

/** 본문에 term 이 몇 번 나오는지 (최대 5) */
function countIn(text: string, term: string): number {
  if (!contains(text, term)) return 0;
  const short = /^[a-z0-9-]{1,4}$/.test(term);
  const latin = /^[a-z0-9 \-]+$/.test(term);
  const re = new RegExp(short ? `(^|[^a-z0-9])${esc(term)}(?=[^a-z0-9]|$)` : latin ? `(^|[^a-z0-9])${esc(term)}${LATIN_TAIL}(?=[^a-z0-9]|$)` : esc(term), 'g');
  return Math.min(5, text.match(re)?.length ?? 1);
}

function matchParts(titleIn: string, bodyIn: string): MatchResult {
  const text = norm(titleIn);
  const body = bodyIn.trim() ? norm(bodyIn) : '';
  const competitors = COMPETITORS.filter((c) => c.aliases.some((a) => contains(text, a.trim()) || (body && contains(body, a.trim()))));
  const score = new Map<string, EquipmentHit>();
  const titleScore = new Map<string, number>();
  const bodyRaw = new Map<string, number>();
  const add = (eq: string, s: number, term: string, inBody: boolean) => {
    const h = score.get(eq) ?? { eq, score: 0, terms: [] };
    h.score += s;
    if (!h.terms.includes(term)) h.terms.push(term);
    if (inBody) {
      h.bodyTerms ??= [];
      if (!h.bodyTerms.includes(term)) h.bodyTerms.push(term);
    } else titleScore.set(eq, (titleScore.get(eq) ?? 0) + s);
    score.set(eq, h);
  };
  const scan = (src: string, inBody: boolean) => {
    const w = inBody ? BODY_WEIGHT : 1;
    const seen = (term: string, eq: string) => inBody && contains(text, term) && score.get(eq)?.terms.includes(term);
    for (const [term, eq] of SERIES)
      if (contains(src, term) && !seen(term, eq)) {
        add(eq, 5 * w, term, inBody);
        if (inBody) bodyRaw.set(eq, (bodyRaw.get(eq) ?? 0) + 5);
      }
    for (const [term, eq, s] of TERMS)
      if (contains(src, term) && !seen(term, eq)) {
        const n = inBody ? countIn(src, term) : 1;
        add(eq, s * w + (inBody ? Math.min(1, (n - 1) * 0.25) : 0), term, inBody);
        if (inBody) bodyRaw.set(eq, (bodyRaw.get(eq) ?? 0) + s * Math.min(n, 2));
      }
  };
  scan(text, false);
  if (body) {
    scan(body, true);
    // 본문에서만 나왔고 약하면 버림
    for (const [eq] of score) if (!titleScore.has(eq) && (bodyRaw.get(eq) ?? 0) < BODY_MIN_RAW) score.delete(eq);
  }
  // 문맥 제외: 제목에 그 말이 있으면 그 기기는 뺀다
  for (const [eq, words] of Object.entries(EXCLUDE)) if (score.has(eq) && words.some((w) => contains(text, w))) score.delete(eq);
  // 일반어('breaker', '변압기')는 더 구체적인 같은 계열이 걸렸으면 낮춤
  //   (사전 generic: 일반어 기기 → 더 구체적인 기기들, 일반어 점수 2 이하일 때만)
  const generic: Record<string, string[]> = dict.generic;
  for (const [g, specific] of Object.entries(generic)) {
    const h = score.get(g);
    if (h && h.score <= 2 && specific.some((s) => score.has(s))) score.delete(g);
  }
  // 프로젝트: 제목에 있거나, 본문에 그 프로젝트 말이 2번 이상(서로 다른 말 또는 같은 말 반복)
  const projects = PROJECT_KINDS.filter(
    (p) => p.terms.some((t) => contains(text, t)) || (body && p.terms.reduce((n, t) => n + countIn(body, t), 0) >= 2),
  );
  let hits = [...score.values()];
  // 범위 밖 기기 → 주변 자사 기기 (연관 대응)
  const data = getData();
  for (const h of [...hits]) {
    const cov = data.equipmentTypeById.get(h.eq)?.coverage;
    if (cov === 'na' && ADJACENT[h.eq])
      for (const [k, a] of ADJACENT[h.eq].entries())
        if (!score.has(a) && data.equipmentTypeById.has(a)) {
          const adj = { eq: a, score: h.score - 0.5 - k * 0.1, terms: h.terms, adjacentTo: h.eq };
          score.set(a, adj);
          hits.push(adj);
        }
  }
  // 함께 구성되는 자사 기기 (직접 걸리지 않았을 때만)
  for (const h of [...hits])
    if (!h.adjacentTo && COMPANION[h.eq])
      for (const c of COMPANION[h.eq])
        if (!score.has(c) && data.equipmentTypeById.has(c)) {
          const comp = { eq: c, score: h.score - 0.6, terms: h.terms, companionOf: h.eq };
          score.set(c, comp);
          hits.push(comp);
        }
  hits = hits.filter((h) => data.equipmentTypeById.has(h.eq)).sort((a, b) => b.score - a.score);
  return { competitors, hits, projects };
}

/** 보유 상태별 대응 문구 */
export const RESPONSE_LABEL: Record<Coverage, string> = tTable({
  owned: '자사 제품으로 대응',
  partial: '일부 대응 (라인업 일부)',
  affiliate: '계열사 제품으로 대응',
  sourced: '수배전반에 넣어 공급',
  developing: '자사 개발 중',
  missing: '자사 미보유 — 대응 어려움',
  na: '자사 사업 범위 밖',
});
