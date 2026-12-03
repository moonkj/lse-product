/**
 * 과제요약서 → 담당·일정 입력값 (2026-12-04 사용자: "제품 고르고 과제요약서 ppt나 pdf 파일을 넣으면 분석해서 과제 관련 내용 자동으로 넣어 주는 기능",
 * "과제요약서에 예정 일정 등 있으니 그걸로 판단")
 *  - 브라우저 안에서만 분석 (사내 문서를 밖으로 보내지 않음) — 항목 이름(과제명·개발 목표·추진 일정 …)과 날짜 표기를 읽는 규칙 방식
 *  - 예정 일정의 날짜와 오늘을 비교해 마일스톤 상태·진행률을 추정 (지난 단계 = 완료, 오늘이 걸친 단계 = 진행 중·경과 비율, 나머지 = 예정)
 *  - 결과는 바로 넣지 않고 관리자가 확인·선택해서 넣는다
 */
import type { Member, Milestone, Stage } from './model';

export interface ExtractedMilestone {
  label: string;
  start?: string;
  date?: string;
  status: Milestone['status'];
  progress?: number;
  note?: string;
}

export interface ProjectExtract {
  name?: string;
  summary?: string;
  goals?: string;
  customers?: string;
  competitors?: string;
  team?: string;
  owner?: string;
  members: Member[];
  /** 과제 기간 */
  periodStart?: string;
  periodEnd?: string;
  /** 출시·양산 목표 시기 */
  target?: string;
  milestones: ExtractedMilestone[];
  risks: string[];
  stage?: Stage;
  /** 일정으로 계산한 개발 진행도 (0–100) */
  progress?: number;
  /** 읽은 줄 수 (분석 범위 안내) */
  lines: number;
}

type Field = 'name' | 'summary' | 'goals' | 'customers' | 'competitors' | 'team' | 'owner' | 'members' | 'period' | 'target' | 'risks' | 'schedule';

const LABELS: [Field, RegExp][] = [
  ['name', /^(과제\s*명칭?|개발\s*과제\s*명|프로젝트\s*명|project\s*name|제품\s*명)/i],
  ['period', /^(과제\s*기간|개발\s*기간|수행\s*기간|추진\s*기간|사업\s*기간|연구\s*기간)/],
  ['target', /^(출시\s*(목표|예정|시기|일정)?|양산\s*(목표|예정|시기|시점|일정)?|상용화\s*(목표|시기|일정)?|런칭|SOP)/i],
  ['summary', /^(과제\s*개요|개발\s*개요|개요|추진\s*배경|개발\s*배경|개발\s*목적|과제\s*목적|필요성|목적)/],
  ['goals', /^(개발\s*목표|과제\s*목표|최종\s*목표|목표\s*사양|주요\s*사양|핵심\s*사양|목표\s*성능|개발\s*내용|주요\s*내용|기술\s*사양|주요\s*개발\s*내용)/],
  ['customers', /^(대상\s*고객|목표\s*고객|타겟\s*고객|주요\s*고객|적용\s*분야|적용\s*처|목표\s*시장|타겟\s*시장|대상\s*시장|고객사|수요처)/],
  ['competitors', /^(경쟁\s*사|경쟁\s*제품|경쟁\s*동향|경쟁\s*현황|벤치\s*마크|비교\s*제품|선진\s*사)/],
  ['team', /^(주관\s*부서|개발\s*부서|담당\s*부서|수행\s*부서|주관\s*팀|개발\s*팀|담당\s*팀|주관\s*조직|수행\s*조직)/],
  ['owner', /^(과제\s*책임자|과제\s*리더|과제\s*PM|과제장|책임자|PM|PL)(?![a-z])/i],
  ['members', /^(참여\s*인원|참여\s*연구원|참여자|참여\s*인력|과제\s*조직|추진\s*조직|투입\s*인력|추진\s*체계)/],
  ['risks', /^(위험\s*요소|리스크|risk|애로\s*사항|문제점|이슈\s*사항|해결\s*과제)/i],
  ['schedule', /^(추진\s*일정|개발\s*일정|세부\s*일정|일정\s*계획|추진\s*계획|마일스톤|milestones?)/i],
];
const MAX_LINES: Partial<Record<Field, number>> = { summary: 4, goals: 10, customers: 3, competitors: 3, members: 8, risks: 6, team: 1, owner: 1, name: 1 };

// 줄 앞 글머리표·번호 떼기
const BULLET = /^\s*(?:[■□▪▫●○◎◆◇▶▷►•·∙\-–—*※✓✔]+|\(?\d{1,2}[.)]|[①-⑳]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ][.)]?|[가-하][.)])\s*/;
const clean = (s: string) => s.replace(BULLET, '').replace(/\s+/g, ' ').trim();

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
const valid = (y: number, m: number) => y >= 2000 && y <= 2099 && m >= 1 && m <= 12;

interface DateHit {
  i: number;
  end: number;
  v: string;
}
/** 줄 안의 날짜 표기 → YYYY-MM (2026.03 · 2026-03 · 2026년 3월 · '26.3 · 2026 2Q · 2026년 3분기 · 2026 하반기, 범위 뒤쪽 '~06' 도) */
export function findDates(line: string): DateHit[] {
  const hits: DateHit[] = [];
  const push = (i: number, len: number, y: number, m: number) => {
    if (valid(y, m) && !hits.some((h) => i < h.end && i + len > h.i)) hits.push({ i, end: i + len, v: ym(y, m) });
  };
  for (const m of line.matchAll(/(20\d{2})\s*년?\s*([1-4])\s*(?:Q|분기)/gi)) push(m.index!, m[0].length, +m[1], +m[2] * 3);
  for (const m of line.matchAll(/(20\d{2})\s*년?\s*(상|하)\s*반기/g)) push(m.index!, m[0].length, +m[1], m[2] === '상' ? 6 : 12);
  for (const m of line.matchAll(/(20\d{2})\s*(?:[.\-/]|년\s*)\s*(\d{1,2})(?:\s*월)?(?:\s*[.\-/]\s*\d{1,2}\.?(?:\s*일)?)?(?!\d)/g)) push(m.index!, m[0].length, +m[1], +m[2]);
  for (const m of line.matchAll(/[’']\s*(\d{2})\s*[.\-/]\s*(\d{1,2})(?!\d)/g)) push(m.index!, m[0].length, 2000 + +m[1], +m[2]);
  for (const m of line.matchAll(/[’'](\d{2})\s*([1-4])\s*Q/gi)) push(m.index!, m[0].length, 2000 + +m[1], +m[2] * 3);
  for (const m of line.matchAll(/(?<!\d)(\d{2})\s*년\s*(\d{1,2})\s*월/g)) push(m.index!, m[0].length, 2000 + +m[1], +m[2]);
  hits.sort((a, b) => a.i - b.i);
  // 범위의 뒤쪽이 달만 있는 경우: 2026.03 ~ 06(월)
  if (hits.length === 1) {
    const h = hits[0];
    const rest = line.slice(h.end);
    const m = /^\s*[~∼\-–]\s*(\d{1,2})\s*월?(?![\d.])/.exec(rest);
    if (m) {
      const [y, mo] = h.v.split('-').map(Number);
      const m2 = +m[1];
      if (m2 >= 1 && m2 <= 12) hits.push({ i: h.end, end: h.end + m[0].length, v: ym(m2 < mo ? y + 1 : y, m2) });
    }
  }
  return hits;
}

const SKIP_LABEL = /(작성|보고|개정|발행|승인|검토)\s*(일|일자|자)?$|^(rev|date|page|작성자|보고자|일자|날짜|기간)$/i;

function stripDates(line: string, hits: DateHit[]): string[] {
  let s = line;
  for (const h of [...hits].reverse()) s = s.slice(0, h.i) + ' | ' + s.slice(h.end);
  return s
    .split(/\s*[|]\s*|\s+[~∼]\s+|\s*[~∼]\s*/)
    .map((p) => clean(p.replace(/^[:：\-–(),\s]+|[:：\-–(),\s]+$/g, '')))
    .filter((p) => p.length >= 2 && /[가-힣a-z]/i.test(p));
}

const monthIndex = (v: string) => {
  const [y, m] = v.split('-').map(Number);
  return y * 12 + m - 1;
};

/** 예정 일정과 오늘로 상태·진행률 추정 */
function estimate(start: string | undefined, date: string | undefined, now: Date): Pick<ExtractedMilestone, 'status' | 'progress'> {
  const cur = now.getFullYear() * 12 + now.getMonth();
  const end = date ? monthIndex(date) : undefined;
  const beg = start ? monthIndex(start) : undefined;
  if (end !== undefined && end < cur) return { status: 'done' };
  if (beg !== undefined && end !== undefined && beg <= cur && cur <= end) {
    const p = Math.round(((cur - beg + 0.5) / (end - beg + 1)) * 10) * 10;
    return { status: 'doing', progress: Math.min(90, Math.max(10, p)) };
  }
  if (end !== undefined && end === cur) return { status: 'doing', progress: 50 };
  return { status: 'planned' };
}

const ownerName = (v: string) => {
  const m = /([가-힣]{2,4})\s*(책임|선임|수석|매니저|팀장|파트장|그룹장|프로|님|M\b|부장|차장|과장|대리|사원|연구원)?/.exec(v);
  return m ? `${m[1]}${m[2] ? ` ${m[2]}` : ''}` : v.slice(0, 30);
};

function parseMembers(lines: string[]): Member[] {
  const out: Member[] = [];
  for (const l of lines) {
    // '설계: 홍길동, 김철수' / '홍길동(설계)' / '설계 홍길동 책임'
    const roleList = /^([가-힣A-Za-z·/ ]{1,12})\s*[:：]\s*(.+)$/.exec(l);
    if (roleList) {
      for (const n of roleList[2].split(/[,，、/]/)) {
        const name = ownerName(n.trim());
        if (name.length >= 2) out.push({ name, role: roleList[1].trim() });
      }
      continue;
    }
    for (const m of l.matchAll(/([가-힣]{2,4})\s*\(([^)]{1,15})\)/g)) out.push({ name: m[1], role: m[2].trim() });
  }
  const seen = new Set<string>();
  return out.filter((m) => !seen.has(m.name) && seen.add(m.name)).slice(0, 15);
}

export function extractProject(text: string, now = new Date()): ProjectExtract {
  const raw = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const out: ProjectExtract = { members: [], milestones: [], risks: [], lines: raw.length };
  const blocks: Partial<Record<Field, string[]>> = {};

  const labelOf = (l: string): { f: Field; rest: string } | null => {
    const c = clean(l);
    for (const [f, re] of LABELS) {
      const m = re.exec(c);
      if (!m) continue;
      const after = c.slice(m[0].length);
      // 항목 이름 뒤에 구분(: | -) 이나 빈칸, 또는 줄 끝 — '개요서' 같은 단어 일부는 제외
      if (after && !/^\s*[:：|\-–)]|^\s/.test(after)) continue;
      return { f, rest: after.replace(/^\s*[:：|\-–)]?\s*/, '').trim() };
    }
    return null;
  };

  let cur: Field | null = null;
  let taken = 0;
  // 개요·고객·위험 같은 글 덩어리에 들어간 줄은 날짜가 있어도 마일스톤으로 보지 않음
  const prose = new Set<number>();
  for (const [idx, l] of raw.entries()) {
    const lab = labelOf(l);
    if (lab) {
      cur = lab.f;
      taken = 0;
      if (lab.rest) {
        (blocks[cur] ??= []).push(lab.rest);
        taken = 1;
      }
      continue;
    }
    if (!cur) continue;
    const max = MAX_LINES[cur] ?? 30;
    if (cur === 'schedule' || cur === 'period' || cur === 'target') {
      // 일정 쪽은 날짜가 있는 줄만 (아래 마일스톤 찾기에서 다시 봄)
      if (findDates(l).length === 0 && cur !== 'schedule') cur = null;
      continue;
    }
    if (taken >= max) {
      cur = null;
      continue;
    }
    (blocks[cur] ??= []).push(clean(l));
    if (cur !== 'goals') prose.add(idx);
    taken++;
  }

  const join = (f: Field, sep = '\n') => blocks[f]?.filter(Boolean).join(sep).trim() || undefined;
  out.name = blocks.name?.[0];
  out.summary = join('summary', ' ');
  out.goals = blocks.goals?.length ? blocks.goals.map((g) => (/^[-•]/.test(g) ? g : `- ${g}`)).join('\n') : undefined;
  out.customers = join('customers', ', ');
  out.competitors = join('competitors', ', ');
  out.team = blocks.team?.[0]?.replace(/\s*[|/].*$/, '');
  out.owner = blocks.owner?.[0] ? ownerName(blocks.owner[0]) : undefined;
  out.members = parseMembers(blocks.members ?? []);
  out.risks = (blocks.risks ?? []).filter((r) => r.length >= 4).slice(0, 6);

  // 날짜: 과제 기간 · 출시 목표 · 마일스톤
  const seen = new Set<string>();
  for (const [idx, l] of raw.entries()) {
    const hits = findDates(l);
    if (!hits.length || prose.has(idx)) continue;
    const lab = labelOf(l);
    if (lab?.f === 'period') {
      out.periodStart ??= hits[0].v;
      out.periodEnd ??= hits[hits.length - 1].v;
      continue;
    }
    if (lab?.f === 'target') {
      out.target ??= hits[hits.length - 1].v;
      continue;
    }
    if (lab && lab.f !== 'schedule' && lab.f !== 'goals') continue;
    const parts = stripDates(lab?.f === 'schedule' ? lab.rest : l, hits);
    const label = parts[0];
    if (!label || label.length > 40 || SKIP_LABEL.test(label) || labelOf(label)?.f === 'period') continue;
    if (seen.has(label)) continue;
    seen.add(label);
    const start = hits.length >= 2 ? hits[0].v : undefined;
    const date = hits[hits.length - 1].v;
    out.milestones.push({ label, start, date, ...estimate(start, date, now), ...(parts.length > 1 ? { note: parts.slice(1).join(' · ').slice(0, 80) } : {}) });
  }
  // 시작 시기가 없는 단계는 앞 단계 목표 다음 달부터로 보고 진행 중 여부를 다시 판단
  out.milestones.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  out.milestones = out.milestones.slice(0, 15).map((m, i, arr) => {
    if (m.start || i === 0 || !arr[i - 1].date || !m.date) return m;
    const [y, mo] = arr[i - 1].date!.split('-').map(Number);
    const start = mo === 12 ? ym(y + 1, 1) : ym(y, mo + 1);
    return start <= m.date ? { ...m, ...estimate(start, m.date, now) } : m;
  });
  return finalize(out, now);
}

function finalize(out: ProjectExtract, now: Date): ProjectExtract {
  if (!out.target) {
    const launch = out.milestones.filter((m) => /출시|양산|런칭|상용화|SOP|판매/i.test(m.label)).pop();
    out.target = launch?.date ?? out.periodEnd;
  }

  if (out.milestones.length) {
    const sum = out.milestones.reduce((s, m) => s + (m.status === 'done' ? 100 : (m.progress ?? 0)), 0);
    out.progress = Math.round(sum / out.milestones.length);
    const allDone = out.milestones.every((m) => m.status === 'done');
    const cur = now.getFullYear() * 12 + now.getMonth();
    out.stage = allDone
      ? out.target && monthIndex(out.target) >= cur
        ? 'launch-target'
        : 'mature'
      : out.milestones.some((m) => m.status !== 'planned')
        ? 'development'
        : 'concept';
  }
  return out;
}

/**
 * 여러 파일(과제요약서·사양서·일정표·회의록 …)을 각각 분석한 결과 합치기 (2026-12-04 사용자: 과제요약서로 한정하지 않아도 됨, 관련 파일 넣어 작성)
 * 글 항목은 먼저 넣은 파일에서 찾은 값, 없으면 다음 파일 · 참여자·이슈는 겹치지 않게 모두 · 마일스톤은 이름이 같으면 하나로(날짜는 나중 파일이 채움)
 */
export function mergeExtracts(list: ProjectExtract[], now = new Date()): ProjectExtract {
  const out: ProjectExtract = { members: [], milestones: [], risks: [], lines: 0 };
  const firstOf = <K extends keyof ProjectExtract>(k: K) => list.find((x) => x[k] !== undefined && x[k] !== '')?.[k];
  for (const k of ['name', 'summary', 'goals', 'customers', 'competitors', 'team', 'owner', 'periodStart', 'periodEnd', 'target'] as const)
    (out as unknown as Record<string, unknown>)[k] = firstOf(k);
  const people = new Set<string>();
  const risks = new Set<string>();
  const ms = new Map<string, ExtractedMilestone>();
  for (const x of list) {
    out.lines += x.lines;
    for (const m of x.members) if (!people.has(m.name)) (people.add(m.name), out.members.push(m));
    for (const r of x.risks) if (!risks.has(r)) (risks.add(r), out.risks.push(r));
    for (const m of x.milestones) {
      const key = m.label.replace(/\s+/g, '');
      const prev = ms.get(key);
      ms.set(key, prev ? { ...prev, start: prev.start ?? m.start, date: prev.date ?? m.date, note: prev.note ?? m.note } : m);
    }
  }
  out.milestones = [...ms.values()]
    .map((m) => ({ ...m, ...estimate(m.start, m.date, now) }))
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
    .slice(0, 20);
  out.target = firstOf('target');
  return finalize(out, now);
}
