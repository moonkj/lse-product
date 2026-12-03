/**
 * 사양 파일 → 글자 (경쟁 대응 '사양으로 찾기', 2026-12-01 사용자: "사양이나 파일을 넣으면 분석해서 보여줘야 함")
 * 브라우저 안에서만 읽는다 (서버로 보내지 않음).
 *  - .txt .csv .tsv .md   : 그대로
 *  - .xlsx                 : zip(브라우저 내장 DecompressionStream) → 공유 문자열 + 시트 XML → 한 행 = 한 줄
 *  - .docx                 : zip → word/document.xml → 한 문단·표 행 = 한 줄
 *  - .pdf                  : pdf.js (필요할 때만 불러옴) → 같은 높이 글자를 한 줄로
 */
import { t } from '../i18n';

export const SPEC_FILE_ACCEPT = '.pdf,.xlsx,.docx,.csv,.tsv,.txt,.md';
export const MAX_FILE_BYTES = 120 * 1024 * 1024; // 자사 카탈로그는 70MB 넘는 것도 있음 (앞 40쪽만 읽음)

const ext = (name: string) => name.toLowerCase().split('.').pop() ?? '';

/** 읽은 글자와 범위 (PDF는 전체 쪽수·읽은 쪽수) */
export interface FileText {
  text: string;
  pages?: number;
  readPages?: number;
  /** PDF 글자 조각의 위치 (과제 일정표·간트 차트 읽기용, 2026-12-04) */
  layout?: PdfItem[];
}

/** PDF 글자 조각 — x·y 는 쪽 왼쪽 아래 기준, w 는 폭, size 는 글자 크기 */
export interface PdfItem {
  page: number;
  x: number;
  y: number;
  w: number;
  size: number;
  s: string;
}

export async function readSpecFile(file: File): Promise<FileText> {
  if (file.size > MAX_FILE_BYTES) throw new Error(t('파일이 너무 큽니다 (120MB 이하)'));
  const e = ext(file.name);
  if (['txt', 'csv', 'tsv', 'md'].includes(e)) return { text: (await file.text()).replace(/\t/g, ' ') };
  if (e === 'xlsx') return { text: await xlsxText(await file.arrayBuffer()) };
  if (e === 'docx') return { text: await docxText(await file.arrayBuffer()) };
  if (e === 'pdf') return pdfText(await file.arrayBuffer());
  throw new Error(t('읽을 수 없는 형식입니다 (PDF·Excel(.xlsx)·Word(.docx)·CSV·TXT)'));
}

// ───────── zip (중앙 디렉터리만 읽어 필요한 파일 하나씩 풀기) ─────────
async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, string>> {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error(t('파일 구조를 읽지 못했습니다 (zip 아님)'));
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const xlen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!want(name)) continue;
    const lnlen = v.getUint16(local + 26, true);
    const lxlen = v.getUint16(local + 28, true);
    const data = u8.subarray(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
    if (method === 0) out.set(name, dec.decode(data));
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out.set(name, await new Response(stream).text());
    }
  }
  return out;
}

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

async function xlsxText(buf: ArrayBuffer): Promise<string> {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const lines: string[] = [];
  const sheets = [...files.keys()].filter((n) => n.includes('worksheets')).sort();
  for (const sh of sheets)
    for (const row of files.get(sh)!.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const c of row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const t = /t="(\w+)"/.exec(c[1])?.[1];
        const val = /<v>([\s\S]*?)<\/v>/.exec(c[2])?.[1];
        const inline = /<is>([\s\S]*?)<\/is>/.exec(c[2])?.[1];
        if (t === 's' && val !== undefined) cells.push(shared[Number(val)] ?? '');
        else if (inline) cells.push(unxml([...inline.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
        else if (val !== undefined) cells.push(unxml(val));
      }
      const line = cells.filter(Boolean).join(' ').trim();
      if (line) lines.push(line);
    }
  return lines.join('\n');
}

async function docxText(buf: ArrayBuffer): Promise<string> {
  const files = await unzip(buf, (n) => n === 'word/document.xml');
  const xml = files.get('word/document.xml') ?? '';
  // 표 행은 한 줄로, 문단은 한 줄로
  const withBreaks = xml
    .replace(/<w:tr[\s>][\s\S]*?<\/w:tr>/g, (tr) => tr.replace(/<\/w:p>/g, ' ').replace(/<\/w:tc>/g, ' ') + '\n')
    .replace(/<\/w:p>/g, '\n');
  return unxml(withBreaks.replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, ''))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

// pdf.js 와 작업 스레드(worker)는 한 번만 만들어 다시 쓴다 (성능 2026-12-03: 파일마다 worker 를 새로 띄우던 지연·메모리)
type PdfLib = typeof import('pdfjs-dist');
let pdfReady: Promise<{ pdfjs: PdfLib; worker: InstanceType<PdfLib['PDFWorker']> }> | undefined;

function loadPdf() {
  pdfReady ??= import('pdfjs-dist')
    .then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      return { pdfjs, worker: new pdfjs.PDFWorker() };
    })
    .catch((e: unknown) => {
      pdfReady = undefined;
      throw e;
    });
  return pdfReady;
}

/**
 * PDF 읽기 준비를 미리 (pdf.js 조각·작업 스레드) — 파일 입력에 초점이 가거나 파일을 끌어 올 때 부르면
 * 실제로 파일을 놓았을 때 바로 읽기 시작한다. 실패는 무시(읽을 때 다시 시도).
 */
export function warmSpecFileReader(): void {
  loadPdf().catch(() => undefined);
}

async function pdfText(buf: ArrayBuffer): Promise<FileText> {
  const { pdfjs, worker } = await loadPdf();
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), worker });
  try {
    return await pdfDocText(await task.promise);
  } finally {
    // 문서가 잡은 메모리만 놓는다 (넘겨준 worker 는 그대로 — 다음 파일에 다시 씀)
    void task.destroy().catch(() => undefined);
  }
}

async function pdfDocText(doc: Awaited<ReturnType<PdfLib['getDocument']>['promise']>): Promise<FileText> {
  const lines: string[] = [];
  const layout: PdfItem[] = [];
  const readPages = Math.min(doc.numPages, 40);
  for (let i = 1; i <= readPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    // 같은 높이(y)의 글자를 한 줄로 — 표의 한 행이 한 줄이 되게
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const it of content.items as { str?: string; transform?: number[]; width?: number }[]) {
      if (!it.str?.trim() || !it.transform) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      const r = rows.get(y) ?? [];
      r.push({ x: it.transform[4], s: it.str });
      rows.set(y, r);
      layout.push({ page: i, x: it.transform[4], y: it.transform[5], w: it.width ?? 0, size: Math.hypot(it.transform[0], it.transform[1]), s: it.str });
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a))
      lines.push(
        rows
          .get(y)!
          .sort((a, b) => a.x - b.x)
          .map((r) => r.s)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim(),
      );
  }
  return { text: lines.filter(Boolean).join('\n'), pages: doc.numPages, readPages, layout };
}

/**
 * 위치로 한 줄 잇기 — 붙어 있으면 그대로('모듈'+'DV'+'샘플'), 조금 떨어지면 빈칸, 멀리 떨어진 칸(표의 다른 칸)은 ' | ' (2026-12-04)
 */
export function joinRow(items: { x: number; w: number; s: string }[]): string {
  let out = '';
  let end = Number.NaN;
  for (const it of [...items].sort((a, b) => a.x - b.x)) {
    const gap = it.x - end;
    if (out) out += Number.isNaN(gap) ? ' ' : gap > 14 ? ' | ' : gap > 1.5 ? ' ' : '';
    out += it.s;
    end = it.w ? it.x + it.w : Number.NaN;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** PDF 위치 정보로 줄 다시 만들기 (과제 파일 읽기용) */
export function layoutLines(layout: PdfItem[]): string {
  const lines: string[] = [];
  const pages = [...new Set(layout.map((i) => i.page))].sort((a, b) => a - b);
  for (const p of pages) {
    const rows = new Map<number, PdfItem[]>();
    for (const it of layout) {
      if (it.page !== p) continue;
      const y = Math.round(it.y / 3) * 3;
      rows.set(y, [...(rows.get(y) ?? []), it]);
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a)) lines.push(joinRow(rows.get(y)!));
  }
  return lines.filter(Boolean).join('\n');
}

// ───────── 과제요약서 (2026-12-04 사용자: 과제요약서 ppt·pdf 를 넣으면 과제 내용 자동 입력) ─────────
export const PROJECT_FILE_ACCEPT = '.pptx,.pdf,.docx,.xlsx,.csv,.tsv,.txt,.md';

/** PowerPoint(.pptx) → 슬라이드 순서대로, 문단 한 줄, 표 한 행 = 한 줄 */
export async function pptxText(buf: ArrayBuffer): Promise<string> {
  const files = await unzip(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  const num = (n: string) => Number(/slide(\d+)\.xml$/.exec(n)?.[1] ?? 0);
  const lines: string[] = [];
  const para = (xml: string) => unxml([...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]).join('')).replace(/\s+/g, ' ').trim();
  for (const name of [...files.keys()].sort((a, b) => num(a) - num(b))) {
    const xml = files.get(name)!;
    // 표 행은 칸을 ' | ' 로 이어 한 줄로, 나머지는 문단마다 한 줄
    const noTables = xml.replace(/<a:tr[\s>][\s\S]*?<\/a:tr>/g, (tr) => {
      const cells = [...tr.matchAll(/<a:tc[\s>][\s\S]*?<\/a:tc>/g)].map((c) => [...c[0].matchAll(/<a:p[\s>][\s\S]*?<\/a:p>/g)].map((p) => para(p[0])).filter(Boolean).join(' '));
      const line = cells.filter(Boolean).join(' | ');
      return line ? `<a:p><a:t>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a:t></a:p>` : '';
    });
    for (const p of noTables.matchAll(/<a:p[\s>][\s\S]*?<\/a:p>/g)) {
      const s = para(p[0]);
      if (s) lines.push(s);
    }
  }
  return lines.join('\n');
}

/** 과제요약서 파일 → 글자 (브라우저 안에서만 — 서버로 보내지 않음) */
export async function readProjectFile(file: File): Promise<FileText> {
  const e = ext(file.name);
  if (e === 'pptx') {
    if (file.size > MAX_FILE_BYTES) throw new Error('파일이 너무 큽니다 (120MB 이하)');
    return { text: await pptxText(await file.arrayBuffer()) };
  }
  if (e === 'ppt') throw new Error('예전 PowerPoint(.ppt)는 읽지 못합니다 — .pptx 나 PDF 로 저장해 넣어 주세요');
  const r = await readSpecFile(file);
  // PDF 는 위치로 줄을 다시 만든다 (표 칸 구분 ' | ', 붙은 글자는 붙여서)
  return r.layout?.length ? { ...r, text: layoutLines(r.layout) } : r;
}
