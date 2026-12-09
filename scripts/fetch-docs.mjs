#!/usr/bin/env node
/**
 * 제품별 공개 자료(카탈로그·데이터시트·매뉴얼) 링크 수집 → src/data/docs.json
 * 근거: docs/research/download-api.md (T2 조사), scripts/probe-downloads.mjs (프로토타입)
 *
 * 실행 예:
 *   node scripts/fetch-docs.mjs --only=P01062,P01072      특정 제품만
 *   node scripts/fetch-docs.mjs --limit=10                 products.json 앞에서 10개
 *   node scripts/fetch-docs.mjs --resume                   중단된 실행 이어서 (이미 받은 제품 건너뜀)
 *   node scripts/fetch-docs.mjs --keep-missing             이번에 사이트가 안 돌려준 기존 자료도 유지 (월간 자동 갱신)
 *     → 손으로 넣은 자료(영문·미주판, 통합 카탈로그 등)가 사이트의 제품 연결이 빠져도 사라지지 않게 한다.
 *       같은 유형·같은 제목의 새 링크가 오면 그건 새 판이므로 옛 링크는 버린다. 사이트가 아직 목록에 올리지만
 *       유형별 3칸에서 밀려난 자료(구형 모델·오래된 판)도 되살리지 않는다. 유지한 목록: .cache/monthly/docs-kept.json
 *  - scripts/docs-superseded.json 의 옛 판 주소는 사이트가 돌려줘도 받지 않음 (손으로 새 판으로 바꾼 자료)
 *
 * 출력 docs.json = { generatedAt, products: { [productId]: { source: 'www'|'ssq', deepLink, docs: DocRef[] } } }
 *  - 기존 docs.json 의 다른 제품 항목은 유지하고, 이번에 받은 제품만 교체(병합)
 *  - 저장 전 src/lib/schema.ts DocsFileSchema 로 검증, 실패 시 쓰지 않음. 임시 파일 → rename (원자적)
 *  - 중간 결과: .cache/fetch-docs.partial.json (제품 1개 끝날 때마다 갱신, 성공 종료 시 삭제)
 *
 * 수집 규칙 (리더 결정 — 반드시 준수)
 *  - 요청 간 최소 1.1초, UA 'LSE-ProductMap/0.1' (연락처·이메일 넣지 않음), 요청 타임아웃 20초
 *  - 공개 문서만: ssq displayTarget === 0
 *  - 개인정보 저장 금지: 응답의 writerId·lastModifierId 등은 읽지도 저장하지도 않음 (type/title/url/lang/updatedAt 만 추림)
 *  - 통계 API 호출 금지: www t=hits, ssq addDownloadCount·addClickCount 를 절대 호출하지 않음
 *  - 파일 직링크는 catalog·datasheet·manual 만, 유형별 최신 최대 3건. CAD·인증서 등은 저장하지 않고 deepLink 로 대체
 *    → www file_list 호출은 제품당 최대 9회
 *  - www API 는 Referer: https://www.ls-electric.com/ko/download/ 필수 (없으면 빈 응답)
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PRODUCTS_FILE = resolve(ROOT, 'src/data/products.json');
const OUT_FILE = resolve(ROOT, 'src/data/docs.json');
const PARTIAL_FILE = resolve(ROOT, '.cache/fetch-docs.partial.json');

const WWW = 'https://www.ls-electric.com';
const WWW_REFERER = `${WWW}/ko/download/`;
const SSQ = 'https://ssq.ls-electric.com';
const SSQ_CDN = 'https://ssqfd-abhdhraad3gkgbcg.a03.azurefd.net'; // ssq 앱이 대용량 blob URL 을 이 origin 으로 바꿔 씀
const USER_AGENT = 'LSE-ProductMap/0.1';
const DELAY_MS = 1100;
const TIMEOUT_MS = 20_000;
const PER_TYPE = 3;
const KEEP_TYPES = ['catalog', 'datasheet', 'manual'];

// ---------- 인자 ----------
const args = process.argv.slice(2);
const argValue = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const ONLY = argValue('only')?.split(',').map((s) => s.trim()).filter(Boolean);
const LIMIT = argValue('limit') ? Number(argValue('limit')) : undefined;
const RESUME = args.includes('--resume');
const KEEP_MISSING = args.includes('--keep-missing');
const KEPT_FILE = resolve(ROOT, '.cache/monthly/docs-kept.json');
if (LIMIT !== undefined && !(LIMIT > 0)) throw new Error('--limit=N 은 1 이상의 정수');

// ---------- HTTP (전역 1.1초 간격) ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...m) => console.error('[fetch-docs]', ...m);
let lastRequestAt = 0;
let requestCount = 0;

async function get(url, { referer, json = true } = {}) {
  // 안전장치: 통계 API 는 어떤 경우에도 호출하지 않음
  if (/[?&]t=hits\b|addDownloadCount|addClickCount/i.test(url)) throw new Error(`금지된 통계 API: ${url}`);
  const wait = lastRequestAt + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
  requestCount++;
  const headers = { 'User-Agent': USER_AGENT };
  if (referer) headers.Referer = referer;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const text = await res.text();
  if (!json) return text;
  if (!text) throw new Error(`빈 응답 (Referer 누락?) ${url}`);
  return JSON.parse(text);
}

// ---------- 매핑 ----------
const WWW_TYPE = { 1: 'catalog', 2: 'manual', 9: 'datasheet' }; // dc_id (다운로드 페이지 #hd_category)
const WWW_DC_IDS = Object.keys(WWW_TYPE).join(',');
const WWW_LANG = { 한국어: 'ko', 영어: 'en', 중국어: 'zh', 일본어: 'ja', 독일어: 'de', 스페인어: 'es', 프랑스어: 'fr',
  러시아어: 'ru', 아랍어: 'ar', 이란어: 'fa', 이탈리아어: 'it', 폴란드어: 'pl', 터키어: 'tr', 베트남어: 'vi' };
const SSQ_TYPE = { CATALOG: 'catalog', DATASHEET: 'datasheet', MANUAL: 'manual' };
const SSQ_DOC_TYPES = Object.keys(SSQ_TYPE).join(',');

const toDate = (s) => (s ? String(s).slice(0, 10).replaceAll('/', '-') : undefined);
/** DocRef 에 허용된 필드만 추림 (undefined 필드 제거) */
const docRef = ({ type, title, url, lang, updatedAt }) =>
  Object.fromEntries(Object.entries({ type, title, url, lang, updatedAt }).filter(([, v]) => v !== undefined && v !== null && v !== ''));

/** 유형별 최대 PER_TYPE 건, url 중복 제거 */
/** 제목에 '단종' 이 들어간 옛 모델 문서 (화면의 isLegacyDoc 과 같은 기준) */
function isLegacyTitle(title) {
  return /단종|discontinued/i.test(String(title ?? ''));
}

function capPerType(docs) {
  const count = {};
  const seen = new Set();
  const out = [];
  // 지금 모델 자료부터 칸을 채우고, 남는 칸에만 단종 모델 자료
  const ordered = [...docs.filter((d) => !isLegacyTitle(d.title)), ...docs.filter((d) => isLegacyTitle(d.title))];
  for (const d of ordered) {
    if (!KEEP_TYPES.includes(d.type) || seen.has(d.url)) continue;
    if ((count[d.type] ?? 0) >= PER_TYPE) continue;
    count[d.type] = (count[d.type] ?? 0) + 1;
    seen.add(d.url);
    out.push(d);
  }
  return out;
}

// ---------- 제품 페이지: c_code, ssq 링크 ----------
function decodeEntities(s) {
  return s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}
/** 카테고리형 제품(분류 페이지 자체가 제품 소개, id = 분류 코드 — 2026-11-27) */
const isCategoryProduct = (pid) => /^[A-Z]{3}\d{3,}$/.test(pid);
async function getProductEntity(pid) {
  // Solution Square 제품(SSQ-<분류번호>[-모델]) — 자료는 그 분류에서
  const ssq = /^SSQ-(\d+)/.exec(pid);
  if (ssq) return { c_code: '', p_name: undefined, p_ssq_yn: 'Y', p_ssq_link: `/product/category/${ssq[1]}` };
  if (isCategoryProduct(pid)) {
    // 분류 페이지 #hd_entity 의 c_ssq_yn·c_ssq_link (자동화 분류는 자료가 Solution Square 에 있음)
    const html = await get(`${WWW}/ko/product/category/${pid}`, { json: false });
    const m = html.match(/id="hd_entity" value="([^"]*)"/);
    const e = m ? JSON.parse(decodeEntities(m[1])) : {};
    return { c_code: pid, p_name: e.c_name, p_ssq_yn: e.c_ssq_yn, p_ssq_link: e.c_ssq_link };
  }
  const html = await get(`${WWW}/ko/product/view/${pid}`, { json: false });
  const m = html.match(/id="hd_entity" value="([^"]*)"/);
  if (!m) throw new Error(`#hd_entity 없음`);
  const e = JSON.parse(decodeEntities(m[1]));
  // 필요한 필드만 사용 (같은 페이지의 #hd_qna 등 개인정보는 읽지 않음)
  return { c_code: e.c_code, p_name: e.p_name, p_ssq_yn: e.p_ssq_yn, p_ssq_link: e.p_ssq_link };
}
function ssqCategoryOf(entity) {
  const yn = entity.p_ssq_yn;
  const enabled = yn === true || yn === 1 || /^(y|yes|true|1)$/i.test(String(yn ?? ''));
  if (!enabled) return null;
  return /\/product\/category\/(\d+)/.exec(entity.p_ssq_link || '')?.[1] ?? null;
}

// ---------- www 자료실 ----------
async function fromWww(pid, cCode) {
  const rows = [];
  for (let page = 1; page <= 10; page++) {
    const q = new URLSearchParams({ t: 'list', page, rowsPerPage: 50, k_word: '', dc_id: WWW_DC_IDS, c_code: cCode, p_code: isCategoryProduct(pid) ? '' : pid,
      cur_lang: '', certi_type: '', certi_sr: '' });
    const r = await get(`${WWW}/ko/api/download.ashx?${q}`, { referer: WWW_REFERER });
    const data = r.data ?? [];
    rows.push(...data);
    const total = data[0]?.total ?? 0;
    if (data.length === 0 || rows.length >= total) break;
  }
  // 상위 카테고리 공통 문서(d_p_code="")는 제외, 이 제품에 직접 연결된 문서만
  const own = rows
    // 카테고리형 제품은 그 분류에 직접 걸린 문서(d_c_code = 분류 코드, 제품 코드 없음)
    .filter((d) => (isCategoryProduct(pid) ? d.d_c_code === pid && !d.d_p_code : d.d_p_code === pid) && WWW_TYPE[d.d_dc_id])
    // 단종 모델 문서는 뒤로 — 같은 날 올린 문서가 많으면 목록 순서대로 구형 매뉴얼이 PER_TYPE 칸을 다 차지해
    // 지금 모델 자료가 빠졌음 (2026-12-08 사용자: ALTS 는 2006·2016 단종 제품 매뉴얼만 등록됨)
    .sort((a, b) => Number(isLegacyTitle(a.d_title)) - Number(isLegacyTitle(b.d_title))
      || String(b.d_moddate || b.d_regdate).localeCompare(String(a.d_moddate || a.d_regdate)));

  // 유형별 최신 PER_TYPE 문서만 file_list 조회 (최대 9회)
  const picked = [];
  const perType = {};
  for (const d of own) {
    const type = WWW_TYPE[d.d_dc_id];
    if ((perType[type] ?? 0) >= PER_TYPE) continue;
    perType[type] = (perType[type] ?? 0) + 1;
    picked.push(d);
  }
  const docs = [];
  for (const d of picked) {
    const f = await get(`${WWW}/ko/api/download.ashx?t=file_list&d_id=${encodeURIComponent(d.d_id)}`, { referer: WWW_REFERER });
    const files = Object.values(f.data ?? {});
    const title = String(d.d_title ?? '').trim();
    for (const file of files) {
      if (!file.df_path) continue;
      const name = safeDecode(file.df_name);
      const path = String(file.df_path).replace(/[^/]+$/, (fn) => encodeURIComponent(safeDecode(fn)));
      docs.push(docRef({
        type: WWW_TYPE[d.d_dc_id],
        title: files.length > 1 ? `${title} (${name})` : title,
        url: WWW + path,
        lang: WWW_LANG[d.d_file_lang] ?? undefined,
        updatedAt: toDate(d.d_moddate || d.d_regdate),
      }));
    }
  }
  log(`  www: 목록 ${rows.length}건 → 제품 직접 연결(카탈로그·데이터시트·매뉴얼) ${own.length}건 → file_list ${picked.length}회`);
  return { source: 'www', deepLink: `${WWW}/ko/download?c_code=${encodeURIComponent(cCode)}${isCategoryProduct(pid) ? '' : `&p_code=${encodeURIComponent(pid)}`}`, docs: capPerType(docs),
    listed: { titles: own.map((d) => String(d.d_title ?? '').trim()), urls: [] } };
}
function safeDecode(s) {
  try {
    return decodeURIComponent(String(s));
  } catch {
    return String(s);
  }
}

// ---------- Solution Square ----------
function ssqFileUrl(file) {
  if (file.blobUrlForLargeFile) {
    const u = new URL(file.blobUrlForLargeFile);
    return u.hostname === 'sftpssqblobcdn.blob.core.windows.net' ? SSQ_CDN + u.pathname : file.blobUrlForLargeFile;
  }
  const safe = String(file.fileName).replace(/[{}[\]/?,;:|)*`!^+<>@#$%&\\=('"]/g, '_');
  return `${SSQ}/uploads/${file.fileKey}/${encodeURIComponent(safe)}`;
}
/** 제품명 정규화 (공백·대소문자 무시 비교용) */
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');

async function fromSsq(categoryId, productName) {
  const pageSize = 50;
  const all = [];
  for (let pageNo = 1; pageNo <= 10; pageNo++) {
    const q = new URLSearchParams({ langs: 'ko-KR', ctgryIds: categoryId, docTypes: SSQ_DOC_TYPES, order: 'UPDATE', pageNo, pageSize });
    const r = await get(`${SSQ}/api/guest/zdata/ssqdoc/dlCenter?${q}`);
    const list = r.list ?? [];
    all.push(...list);
    if (list.length < pageSize) break;
  }
  // 공개 문서만 (10=로그인, 15=파트너, 20=임직원 → 제외). 필요한 필드만 추리고 작성자 등 나머지는 버림
  const pub = all
    .filter((d) => d.displayTarget === 0 && SSQ_TYPE[d.docType])
    .map((d) => ({ type: SSQ_TYPE[d.docType], title: String(d.docTitle ?? '').trim(), updateTime: d.updateTime, files: d.files ?? [] }));
  // 카테고리에는 공통 문서(툴·필터 등)도 섞여 있으므로 제목에 제품명이 들어간 문서를 먼저, 그다음 최신순
  const key = norm(productName);
  const hit = (d) => (key && norm(d.title).includes(key) ? 1 : 0);
  pub.sort((a, b) => hit(b) - hit(a) || String(b.updateTime).localeCompare(String(a.updateTime)));

  const docs = [];
  for (const d of pub) {
    // 여러 언어 파일이 있으면 한국어 파일만 (없으면 전부)
    const ko = d.files.filter((f) => String(f.fileLang).toUpperCase() === 'KO');
    const files = ko.length > 0 ? ko : d.files;
    for (const f of files) {
      docs.push(docRef({
        type: d.type,
        title: files.length > 1 ? `${d.title} (${f.fileName})` : d.title,
        url: ssqFileUrl(f),
        lang: f.fileLang ? String(f.fileLang).toLowerCase() : undefined,
        updatedAt: toDate(d.updateTime),
      }));
    }
  }
  log(`  ssq: 카테고리 ${categoryId} 목록 ${all.length}건 중 공개 ${pub.length}건 (제품명 일치 ${pub.filter(hit).length}건)`);
  return { source: 'ssq', deepLink: `${SSQ}/kr/ko/product/category/${categoryId}`, docs: capPerType(docs),
    listed: { titles: pub.map((d) => d.title), urls: docs.map((d) => d.url) } };
}

// ---------- 파일 I/O ----------
async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}
async function writeJsonAtomic(file, data) {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n');
  await rename(tmp, file);
}

// ---------- main ----------
async function main() {
  const { DocsFileSchema, ProductDocsSchema } = await import('../src/lib/schema.ts');
  const { z } = await import('zod');

  const allProducts = await readJson(PRODUCTS_FILE, null);
  if (!Array.isArray(allProducts)) throw new Error('src/data/products.json 을 읽을 수 없습니다');
  let targets = allProducts;
  if (ONLY) {
    const unknown = ONLY.filter((id) => !allProducts.some((p) => p.id === id));
    if (unknown.length) log(`products.json 에 없는 id 무시: ${unknown.join(', ')}`);
    targets = ONLY.map((id) => allProducts.find((p) => p.id === id)).filter(Boolean);
  }
  if (LIMIT) targets = targets.slice(0, LIMIT);

  const partial = RESUME ? await readJson(PARTIAL_FILE, { products: {} }) : { products: {} };
  // 사이트 목록(listed)도 중간 파일에 함께 저장 — --resume 으로 이어 돌려도 --keep-missing 이 밀려난 자료를 되살리지 않게 (코드 리뷰 2026-12-09)
  partial.listed ??= {};
  if (!RESUME) await rm(PARTIAL_FILE, { force: true });
  const failed = {};
  const stats = [];
  /** 제품별로 사이트가 목록에 올린 자료(유형별 3칸에 못 들어간 것 포함) — --keep-missing 판단용, 중간 파일에만 저장(docs.json 에는 안 씀) */
  const listedById = partial.listed;
  const started = Date.now();

  for (const [i, p] of targets.entries()) {
    if (partial.products[p.id]) {
      log(`(${i + 1}/${targets.length}) ${p.id} 이미 받음 — 건너뜀 (--resume)`);
      continue;
    }
    const before = requestCount;
    try {
      const entity = await getProductEntity(p.id);
      const cCode = entity.c_code || p.categoryCode;
      const ssqCat = ssqCategoryOf(entity);
      log(`(${i + 1}/${targets.length}) ${p.id} ${String(entity.p_name ?? p.name).trim()} c_code=${cCode} ssq=${ssqCat ?? '-'}`);
      const result = ssqCat ? await fromSsq(ssqCat, String(entity.p_name ?? p.name).trim()) : await fromWww(p.id, cCode);
      listedById[p.id] = result.listed;
      const check = ProductDocsSchema.safeParse(result);
      if (!check.success) throw new Error(`스키마 불일치:\n${z.prettifyError(check.error)}`);
      partial.products[p.id] = check.data;
      await writeJsonAtomic(PARTIAL_FILE, partial);
      const byType = {};
      for (const d of check.data.docs) byType[d.type] = (byType[d.type] ?? 0) + 1;
      stats.push({ id: p.id, source: result.source, docs: check.data.docs.length, byType, requests: requestCount - before });
    } catch (e) {
      failed[p.id] = e.message;
      log(`  실패 — ${e.message}`);
      stats.push({ id: p.id, error: e.message, requests: requestCount - before });
    }
  }

  // 기존 docs.json 과 병합 → 검증 → 원자적 저장
  const existing = await readJson(OUT_FILE, { generatedAt: '', products: {} });
  // 손으로 새 판으로 바꿔 둔 자료의 옛 판은 사이트가 돌려줘도 받지 않음 (scripts/docs-superseded.json)
  const superseded = ((await readJson(resolve(ROOT, 'scripts/docs-superseded.json'), { superseded: [] })).superseded ?? [])
    .map((x) => String(x?.urlIncludes ?? '').trim())
    .filter(Boolean); // 빈 조각은 모든 주소에 걸리므로 버림
  const isSuperseded = (d) => superseded.some((frag) => d.url.includes(frag));
  for (const [id, fresh] of Object.entries(partial.products)) {
    const docs = fresh.docs.filter((d) => !isSuperseded(d));
    if (docs.length !== fresh.docs.length) {
      log(`  ${id}: 옛 판 자료 ${fresh.docs.length - docs.length}건 제외 (docs-superseded.json)`);
      partial.products[id] = { ...fresh, docs };
    }
  }
  const kept = {};
  if (KEEP_MISSING) {
    for (const [id, fresh] of Object.entries(partial.products)) {
      const old = existing.products?.[id]?.docs ?? [];
      const urls = new Set(fresh.docs.map((d) => d.url));
      const titles = new Set(fresh.docs.map((d) => `${d.type}|${d.title}`));
      // 사이트가 아직 목록에 올리지만 유형별 3칸(지금 모델 우선·최신순)에 밀려난 자료는 되살리지 않음
      const listed = listedById[id];
      // 예전 중간 파일로 이어 돌려 목록 정보가 없으면, 밀려난 자료인지 알 수 없으므로 단종 모델 자료는 남기지 않음
      if (!listed) log(`  ${id}: 사이트 목록 정보 없음(예전 중간 파일) — 단종 모델 자료는 유지하지 않음`);
      const isListed = (d) =>
        listed ? listed.urls.includes(d.url) || listed.titles.some((t) => t && (d.title === t || d.title.startsWith(`${t} (`))) : isLegacyTitle(d.title);
      // 옛 판 목록(docs-superseded.json)에 든 주소는 기존 자료에 남아 있어도 유지하지 않음
      const keep = old.filter((d) => !urls.has(d.url) && !titles.has(`${d.type}|${d.title}`) && !isListed(d) && !isSuperseded(d));
      if (keep.length) {
        // 유형별 3칸 제한을 다시 적용 — 새로 받은 자료가 먼저, 남는 칸에만 유지 자료(지금 모델 우선)
        // (카탈로그·데이터시트·매뉴얼 밖의 유형을 손으로 넣어 둔 자료는 칸 제한 없이 그대로 둠)
        const docs = [...capPerType([...fresh.docs, ...keep]), ...keep.filter((d) => !KEEP_TYPES.includes(d.type))];
        const keptNow = keep.filter((d) => docs.includes(d));
        partial.products[id] = { ...fresh, docs };
        if (keptNow.length) kept[id] = keptNow.map(({ type, title, url }) => ({ type, title, url }));
      }
    }
    await mkdir(dirname(KEPT_FILE), { recursive: true });
    await writeJsonAtomic(KEPT_FILE, kept);
    log(`--keep-missing: 사이트 연결이 빠졌지만 유지한 자료 ${Object.values(kept).flat().length}건 (${Object.keys(kept).length}개 제품)`);
  }
  const merged = {
    generatedAt: new Date().toISOString(),
    products: Object.fromEntries(
      Object.entries({ ...(existing.products ?? {}), ...partial.products }).sort(([a], [b]) => a.localeCompare(b)),
    ),
  };
  const r = DocsFileSchema.safeParse(merged);
  if (!r.success) throw new Error(`docs.json 스키마 검증 실패 — 파일을 쓰지 않았습니다:\n${z.prettifyError(r.error)}`);
  await writeJsonAtomic(OUT_FILE, r.data);
  if (Object.keys(failed).length === 0) await rm(PARTIAL_FILE, { force: true });

  log('──── 결과 ────');
  for (const s of stats) {
    log(s.error ? `${s.id}: 실패 (${s.requests}요청) ${s.error}` : `${s.id} [${s.source}] ${s.docs}건 ${JSON.stringify(s.byType)} — ${s.requests}요청`);
  }
  log(`총 요청 ${requestCount}회, ${Math.round((Date.now() - started) / 1000)}초. docs.json 제품 ${Object.keys(r.data.products).length}개` +
    (Object.keys(failed).length ? ` · 실패 ${Object.keys(failed).length}개 (재실행: --resume)` : ''));
  if (Object.keys(failed).length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
