/**
 * 단선도 검토 (2026-12-01 사용자: "계통 구성을 한 후 검토할 수 있는 기능 필요")
 * 검사 결과(validateDiagram)를 항목별 체크리스트·종합 판정·계통 요약·자사 제품 구성으로 묶는다. 화면과 인쇄 검토서가 함께 쓴다.
 */
import { getData } from '../../data/load';
import { currentLang, t } from '../i18n';
import type { DIssue } from './validate';
import { isTransformer, nodeTitle, type Diagram } from './model';

export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface ReviewCheck {
  id: string;
  title: string;
  /** 무엇을 봤는지 */
  what: string;
  status: CheckStatus;
  issues: DIssue[];
}

export interface Review {
  verdict: CheckStatus;
  verdictText: string;
  errors: number;
  warns: number;
  checks: ReviewCheck[];
  system: { sources: number; transformers: number; totalKVA: number; buses: number; panels: number; equipment: number; lines: number; loadKW: number };
  products: { filled: number; slots: number; notOwned: { eq: string; name: string; count: number }[] };
  notes: DIssue[];
}

/** 검사 규칙 → 검토 항목 */
const GROUPS: { id: string; title: string; what: string; rules: string[] }[] = [
  { id: 'connect', title: '연결', what: '모든 상자가 선으로 이어졌는지, 선 방향(전원 → 부하)', rules: ['DRW-01', 'DRW-23'] },
  { id: 'voltage', title: '전압·변압기', what: '전압이 다른 구간 사이에 변압기가 있는지, 제품 정격전압', rules: ['DRW-02', 'DRW-03'] },
  { id: 'topology', title: '계통 구성', what: '이중 연결, 끝단 기기(부하·피뢰기) 아래 연결, 발전기·비상전원 절체', rules: ['DRW-24', 'DRW-25', 'DRW-26', 'DRW-05'] },
  { id: 'panel', title: '반 구성', what: '반마다 주차단기, VCB 보호계전기, 반에 맞는 기기', rules: ['DRW-06', 'DRW-07', 'DRW-08'] },
  { id: 'rating', title: '정격·차단용량', what: '변압기 2차 전류 대비 차단기 정격, 예상 단락전류 대비 차단용량, 프레임 범위', rules: ['DRW-09', 'DRW-11', 'DRW-12', 'DRW-13', 'DRW-16'] },
  { id: 'coord', title: '보호협조·전선 보호', what: '분기 < 주차단기, 위·아래 차단기 정격 순서, 전선 굵기와 차단기', rules: ['DRW-10', 'DRW-17', 'DRW-19', 'DRW-20'] },
  { id: 'load', title: '부하·전압강하', what: '변압기 부하율, 합산 부하 대비 주차단기, 상 불평형, 전압강하', rules: ['DRW-14', 'DRW-15', 'DRW-18', 'DRW-21', 'DRW-22'] },
];

export function buildReview(d: Diagram, issues: DIssue[]): Review {
  const real = issues.filter((i) => i.severity !== 'info');
  const checks: ReviewCheck[] = GROUPS.map((g) => {
    const list = real.filter((i) => g.rules.includes(i.rule));
    const status: CheckStatus = list.some((i) => i.severity === 'error') ? 'fail' : list.length ? 'warn' : 'pass';
    return { id: g.id, title: t(g.title), what: t(g.what), status, issues: list };
  });
  // 어느 묶음에도 없는 규칙은 '기타'로
  const known = new Set(GROUPS.flatMap((g) => g.rules));
  const other = real.filter((i) => !known.has(i.rule));
  if (other.length) checks.push({ id: 'other', title: t('기타'), what: t('그 밖의 확인할 점'), status: other.some((i) => i.severity === 'error') ? 'fail' : 'warn', issues: other });

  const errors = real.filter((i) => i.severity === 'error').length;
  const warns = real.length - errors;
  const empty = d.nodes.length === 0;
  const verdict: CheckStatus = empty || errors ? 'fail' : warns ? 'warn' : 'pass';
  const verdictText = empty
    ? t('빈 단선도입니다. 상자를 놓고 이은 뒤 검토하세요.')
    : errors
      ? t('고칠 점 {n}개 — 이대로는 계통을 구성할 수 없습니다{more}.', { n: errors, more: warns ? t(' (확인할 점 {n}개 더)', { n: warns }) : '' })
      : warns
        ? t('확인할 점 {n}개 — 구성은 가능하지만 정격·보호·부하를 확인하세요.', { n: warns })
        : t('기본 규칙 검토 통과 — 연결·전압·구성·정격·보호협조·부하에서 걸리는 점이 없습니다.');

  const data = getData();
  const trs = d.nodes.filter((n) => n.kind === 'equipment' && isTransformer(n.eq));
  const loadKW =
    d.nodes.reduce((s, n) => s + (n.loadKW ?? 0) * (n.qty ?? 1), 0) +
    d.nodes.flatMap((n) => n.items ?? []).reduce((s, it) => s + (it.loadKW ?? 0) * (it.qty ?? 1), 0);
  const system = {
    sources: d.nodes.filter((n) => n.kind === 'source').length,
    transformers: trs.length,
    totalKVA: trs.reduce((s, n) => s + (n.kVA ?? 0), 0),
    buses: d.nodes.filter((n) => n.kind === 'bus').length,
    panels: d.nodes.filter((n) => n.kind === 'panel').length,
    equipment: d.nodes.filter((n) => n.kind === 'equipment').length,
    lines: d.edges.length,
    loadKW: Math.round(loadKW * 10) / 10,
  };

  // 자사 제품: 기기 상자·반 안 품목마다 제품이 채워졌는지, 자사 미보유 기기
  let slots = 0;
  let filled = 0;
  const miss = new Map<string, number>();
  const visit = (eq: string | undefined, product: string | undefined, qty = 1) => {
    if (!eq) return;
    const e = data.equipmentTypeById.get(eq);
    if (!e) return;
    slots += 1;
    if (product) filled += 1;
    if (e.coverage !== 'owned' && e.coverage !== 'partial' && e.coverage !== 'na') miss.set(eq, (miss.get(eq) ?? 0) + qty);
  };
  for (const n of d.nodes) {
    if (n.kind === 'equipment') visit(n.eq, n.product, n.qty ?? 1);
    for (const it of n.items ?? []) visit(it.eq, it.product, it.qty ?? 1);
  }
  const notOwned = [...miss.entries()].map(([eq, count]) => ({ eq, name: data.equipmentTypeById.get(eq)?.name ?? eq, count })).sort((a, b) => b.count - a.count);

  return { verdict, verdictText, errors, warns, checks, system, products: { filled, slots, notOwned }, notes: issues.filter((i) => i.severity === 'info') };
}

/** 검토서(인쇄용) HTML — 단선도 그림 + 판정·체크리스트·요약 */
export function reviewHtml(d: Diagram, r: Review, svg: string, date: string): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const mark = { pass: `✔ ${t('통과')}`, warn: `⚠ ${t('확인@@review')}`, fail: `⛔ ${t('고칠 점')}` } as const;
  const loc = currentLang() === 'en' ? 'en-US' : 'ko-KR';
  const byNode = (i: DIssue) => (i.node ? d.nodes.find((n) => n.id === i.node) : undefined);
  const rows = r.checks
    .map(
      (c) =>
        `<tr class="${c.status}"><th>${esc(c.title)}</th><td class="st">${mark[c.status]}</td><td>${esc(c.what)}${
          c.issues.length ? `<ul>${c.issues.map((i) => `<li>${esc(i.message)}${byNode(i) ? ` <small>(${esc(nodeTitle(byNode(i)!))})</small>` : ''}</li>`).join('')}</ul>` : ''
        }</td></tr>`,
    )
    .join('');
  const s = r.system;
  return `<!doctype html><html lang="${currentLang()}"><head><meta charset="utf-8"><title>${esc(t('단선도 검토서 — {name}', { name: d.name }))}</title><style>
@page{size:A4 portrait;margin:12mm}body{font:12px/1.5 system-ui,'Malgun Gothic',sans-serif;color:#111;margin:0}
h1{font-size:18px;margin:0 0 4px}.meta{color:#555;margin:0 0 10px}.verdict{padding:8px 10px;border-radius:6px;font-weight:700;margin:0 0 10px}
.verdict.pass{background:#e8f5ec;border:1px solid #1a7f37}.verdict.warn{background:#fff6e0;border:1px solid #b7791f}.verdict.fail{background:#fdecec;border:1px solid #c0392b}
svg{display:block;width:100%;height:auto;max-height:120mm;margin:0 0 10px;border:1px solid #ddd}
table{width:100%;border-collapse:collapse;margin:0 0 10px}th,td{border:1px solid #ccc;padding:5px 7px;text-align:left;vertical-align:top}
th{width:22%;background:#f6f7f9}td.st{width:14%;white-space:nowrap}tr.fail td.st{color:#c0392b;font-weight:700}tr.warn td.st{color:#b7791f;font-weight:700}tr.pass td.st{color:#1a7f37}
ul{margin:4px 0 0;padding-left:16px}small{color:#666}.foot{color:#666;font-size:10.5px}
</style></head><body>
<h1>${esc(t('단선도 검토서 — {name}', { name: d.name }))}</h1>
<p class="meta">${date} · ${esc(t('LS ELECTRIC 전력계통 제품맵 · 기본 규칙 검토 (설계 검토·적합성 판정 아님)'))}</p>
<p class="verdict ${r.verdict}">${esc(r.verdictText)}</p>
${svg}
<table><tbody>${rows}</tbody></table>
<table><tbody>
<tr><th>${esc(t('계통 요약'))}</th><td colspan="2">${esc(
    t('전원 {src} · 변압기 {tr}대(합계 {kva}kVA) · 모선 {bus} · 반 {pnl} · 기기 {eq} · 선 {ln} · 입력한 부하 합계 {kw}kW', {
      src: s.sources,
      tr: s.transformers,
      kva: s.totalKVA.toLocaleString(loc),
      bus: s.buses,
      pnl: s.panels,
      eq: s.equipment,
      ln: s.lines,
      kw: s.loadKW.toLocaleString(loc),
    }),
  )}</td></tr>
<tr><th>${esc(t('자사 제품 구성'))}</th><td colspan="2">${esc(t('제품을 고른 칸 {a}/{b}', { a: r.products.filled, b: r.products.slots }))}${
    r.products.notOwned.length
      ? ` · ${esc(t('자사 미보유(타사 조달·개발 필요)'))}: ${r.products.notOwned.map((x) => `${esc(x.name)}${x.count > 1 ? ` ×${x.count}` : ''}`).join(', ')}`
      : ` · ${esc(t('자사 미보유 기기 없음'))}`
  }</td></tr>
</tbody></table>
<p class="foot">${esc(t('실제 정격·차단용량·보호협조는 KEC 등 설계 기준과 제품 카탈로그로 확인하세요.'))}</p>
</body></html>`;
}
