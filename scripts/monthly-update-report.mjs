#!/usr/bin/env node
/**
 * 월간 자동 갱신의 안전 검사 + 한국어 요약 (2026-12-08)
 * 실행: node scripts/monthly-update-report.mjs [--base=HEAD] [--out=.cache/monthly/summary.md]
 *
 * 기준(--base, 기본 HEAD 커밋)의 src/data 와 지금 작업 폴더를 비교한다.
 *  - 요약: 추가·변경·삭제 제품, 자료(카탈로그·데이터시트·매뉴얼) 추가·삭제, 사진 추가·삭제·검토 필요,
 *          사양(specs.json) 재검토 대상(출처 카탈로그가 자료 목록에서 빠짐/새 판), 새 제품 중 사양 없는 것,
 *          fetch-products --merge 가 제외한 항목·메뉴에서 사라진 항목(.cache/monthly/*.json)
 *  - 검사(하나라도 걸리면 종료 코드 1 → 워크플로가 PR 을 만들지 않고 실패):
 *      제품 수 5% 넘게 감소 · 기존 제품 5% 넘게 삭제 · 사진 항목 max(3, 2%) 넘게 사라짐 ·
 *      자료 있는 제품 5% 넘게 감소 · 자료 링크 총수 10% 넘게 감소 · docs.json 제품 항목 5% 넘게 사라짐
 * 의존성 없음 (git 만 필요).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? d;
const BASE = arg('base', 'HEAD');
const OUT = resolve(ROOT, arg('out', '.cache/monthly/summary.md'));

const now = (f) => JSON.parse(readFileSync(resolve(ROOT, f), 'utf8'));
const base = (f) => {
  try {
    return JSON.parse(execFileSync('git', ['show', `${BASE}:${f}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
  } catch {
    return null;
  }
};
const cache = (f) => (existsSync(resolve(ROOT, '.cache/monthly', f)) ? JSON.parse(readFileSync(resolve(ROOT, '.cache/monthly', f), 'utf8')) : null);

const P0 = base('src/data/products.json') ?? [];
const P1 = now('src/data/products.json');
const D0 = base('src/data/docs.json')?.products ?? {};
const D1 = now('src/data/docs.json').products;
const I0 = base('src/data/product-images.json') ?? {};
const I1 = now('src/data/product-images.json');
const S1 = now('src/data/specs.json').products ?? {};
const merge = cache('products-merge.json');
const photos = cache('photos.json');
const keptDocs = cache('docs-kept.json') ?? {};

const byId0 = new Map(P0.map((p) => [p.id, p]));
const byId1 = new Map(P1.map((p) => [p.id, p]));
const added = P1.filter((p) => !byId0.has(p.id));
const removed = P0.filter((p) => !byId1.has(p.id));
const changed = P1.filter((p) => byId0.has(p.id)).flatMap((p) => {
  const o = byId0.get(p.id);
  const diffs = [];
  if (o.name !== p.name) diffs.push(`이름 ${o.name} → ${p.name}`);
  if (o.categoryCode !== p.categoryCode) diffs.push(`분류 ${o.categoryCode} → ${p.categoryCode}`);
  if (!!o.discontinued !== !!p.discontinued) diffs.push(p.discontinued ? '단종 표시' : '단종 해제');
  return diffs.length ? [{ p, diffs }] : [];
});

const docKey = (d) => `${d.type}|${d.url}`;
const docChanges = [];
for (const id of new Set([...Object.keys(D0), ...Object.keys(D1)])) {
  const a = new Map((D0[id]?.docs ?? []).map((d) => [docKey(d), d]));
  const b = new Map((D1[id]?.docs ?? []).map((d) => [docKey(d), d]));
  const plus = [...b.keys()].filter((k) => !a.has(k)).map((k) => b.get(k));
  const minus = [...a.keys()].filter((k) => !b.has(k)).map((k) => a.get(k));
  if (plus.length || minus.length) docChanges.push({ id, plus, minus });
}
const docTotal = (D) => Object.values(D).reduce((n, v) => n + (v.docs?.length ?? 0), 0);
const withDocs = (D) => Object.values(D).filter((v) => v.docs?.length).length;

const photoAdded = Object.keys(I1).filter((k) => !I0[k]);
const photoLost = Object.keys(I0).filter((k) => !I1[k]);
const photoChanged = Object.keys(I1).filter((k) => I0[k] && I0[k].sourceUrl !== I1[k].sourceUrl);

// 사양: 출처 카탈로그가 그 제품 자료 목록에 더 이상 없으면 재검토 (새 판으로 바뀐 경우 포함)
const specReview = Object.entries(S1).flatMap(([id, s]) => {
  const urls = new Set((D1[id]?.docs ?? []).map((d) => d.url));
  if (!s.source?.url || urls.has(s.source.url) || !D1[id]) return [];
  const sameKind = (D1[id].docs ?? []).filter((d) => d.type === 'catalog').map((d) => d.title);
  return [{ id, name: byId1.get(id)?.name ?? id, old: s.source.title, now: sameKind.slice(0, 2).join(', ') || '(카탈로그 없음)' }];
});
const newNoSpec = added.filter((p) => !S1[p.id] && (D1[p.id]?.docs ?? []).some((d) => d.type === 'catalog'));

// ---------------- 안전 검사
const fails = [];
const pct = (a, b) => (b ? ((b - a) / b) * 100 : 0);
if (pct(P1.length, P0.length) > 5) fails.push(`제품 수 ${P0.length} → ${P1.length} (${pct(P1.length, P0.length).toFixed(1)}% 감소)`);
if (P0.length && (removed.length / P0.length) * 100 > 5) fails.push(`기존 제품 ${removed.length}개 삭제 (5% 초과)`);
if (photoLost.length > Math.max(3, Object.keys(I0).length * 0.02)) fails.push(`사진 항목 ${photoLost.length}개 사라짐`);
if (pct(withDocs(D1), withDocs(D0)) > 5) fails.push(`자료 있는 제품 ${withDocs(D0)} → ${withDocs(D1)} (5% 초과 감소)`);
if (pct(docTotal(D1), docTotal(D0)) > 10) fails.push(`자료 링크 ${docTotal(D0)} → ${docTotal(D1)} (10% 초과 감소)`);
const docEntriesLost = Object.keys(D0).filter((k) => !D1[k]).length;
if (Object.keys(D0).length && (docEntriesLost / Object.keys(D0).length) * 100 > 5) fails.push(`docs.json 제품 항목 ${docEntriesLost}개 사라짐`);

// ---------------- 요약
const L = [];
const name = (id) => byId1.get(id)?.name ?? byId0.get(id)?.name ?? id;
L.push(`## 월간 자동 갱신 요약 (${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)}, 기준 ${BASE})`, '');
if (fails.length) L.push('### ⛔ 안전 검사 실패 — 반영하지 않음', ...fails.map((f) => `- ${f}`), '');
L.push('| 항목 | 이전 | 지금 |', '|---|---|---|',
  `| 제품 | ${P0.length} | ${P1.length} |`,
  `| 사진 있는 제품 | ${Object.keys(I0).length} | ${Object.keys(I1).length} |`,
  `| 자료 있는 제품 | ${withDocs(D0)} | ${withDocs(D1)} |`,
  `| 자료 링크 | ${docTotal(D0)} | ${docTotal(D1)} |`, '');
L.push(`### 추가된 제품 ${added.length}`);
for (const p of added) L.push(`- ${p.id} ${p.name} — ${p.categoryPath.join(' › ')}${I1[p.id] ? '' : ' (사진 없음)'} · 영문 이름은 src/data/en/products.json 에 따로 넣어야 함`);
L.push('', `### 삭제된 제품 ${removed.length}`, ...removed.map((p) => `- ${p.id} ${p.name}`));
L.push('', `### 바뀐 제품 ${changed.length}`, ...changed.map(({ p, diffs }) => `- ${p.id} ${p.name}: ${diffs.join(' · ')}`));
if (merge) {
  L.push('', `### 메뉴 확인 (공식 메뉴 제품 ${merge.menuProducts})`);
  if (merge.menuMissing.length) L.push(`- 메뉴에서 사라짐(지우지 않음, 단종 여부 확인): ${merge.menuMissing.map((p) => `${p.id} ${p.name}`).join(', ')}`);
  if (merge.skipped.length) L.push(`- 제외(scripts/product-exclusions.json·단종·일람표): ${merge.skipped.map((p) => `${p.id} ${p.name}`).join(', ')}`);
  if (merge.addedCategories.length) L.push(`- 새 분류: ${merge.addedCategories.map((c) => `${c.code} ${c.name}`).join(', ')} — 계통도 기기(equipment-types.json lseCategoryCodes) 연결 확인`);
}
L.push('', `### 자료 변경 ${docChanges.length}개 제품`);
for (const c of docChanges.slice(0, 80)) {
  const s = [...c.plus.map((d) => `+${d.type} ${d.title}`), ...c.minus.map((d) => `−${d.type} ${d.title}`)];
  L.push(`- ${c.id} ${name(c.id)}: ${s.join(' · ')}`);
}
if (docChanges.length > 80) L.push(`- … 외 ${docChanges.length - 80}개`);
const keptIds = Object.keys(keptDocs);
if (keptIds.length) {
  L.push('', `### 사이트 연결이 빠졌지만 유지한 자료 ${Object.values(keptDocs).flat().length}건 (${keptIds.length}개 제품)`,
    '공식 자료실이 이 제품에 더 이상 연결해 주지 않는 링크입니다(손으로 넣은 영문·미주판·통합 카탈로그 등). 지우지 않고 두었으니, 정말 폐기된 자료면 docs.json 에서 직접 빼 주세요.');
  for (const id of keptIds.slice(0, 60)) L.push(`- ${id} ${name(id)}: ${keptDocs[id].map((d) => `${d.type} ${d.title}`).join(' · ')}`);
  if (keptIds.length > 60) L.push(`- … 외 ${keptIds.length - 60}개 제품`);
}
L.push('', `### 사진 추가 ${photoAdded.length} · 교체 ${photoChanged.length} · 사라짐 ${photoLost.length}`);
for (const a of photos?.added ?? []) L.push(`- ${a.id} ${a.name} ← ${a.how}${a.review ? ' **← 눈으로 확인**' : ''}`);
for (const f of photos?.failed ?? []) L.push(`- ${f.id} ${f.name}: 사진을 못 찾음 → scripts/product-image-sources.json 에 '확인 필요'로 기록`);
for (const id of photoLost) L.push(`- 사라짐: ${id} ${name(id)}`);
L.push('', `### 사양 재검토 ${specReview.length} (자동으로 값을 바꾸지 않음)`);
for (const s of specReview) L.push(`- ${s.id} ${s.name}: 출처 '${s.old}' 가 자료 목록에 없음 → 지금 카탈로그 ${s.now}`);
if (newNoSpec.length) L.push(`- 새 제품 중 카탈로그가 있어 사양 추출 대상: ${newNoSpec.map((p) => `${p.id} ${p.name}`).join(', ')}`);
L.push('', '확인 순서: 사진(특히 "눈으로 확인") → 추가 제품의 계통도 연결·영문 이름 → 사양 재검토 → 병합. 병합해도 배포는 사용자가 "커밋 배포"로 따로 승인.');

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, L.join('\n') + '\n');
console.log(L.join('\n'));
if (fails.length) {
  console.error(`\n[monthly] 안전 검사 실패 ${fails.length}건 — 반영하지 않습니다`);
  process.exit(1);
}
