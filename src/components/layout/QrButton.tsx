import './QrButton.css';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../lib/i18n';
import { currentShareUrl } from '../../lib/share';

/**
 * 휴대폰으로 열기 QR (2026-11-19 사용자: 마켓뉴스처럼 QR 넣기).
 * 헤더의 작은 QR(아이콘)은 배포 첫 주소 고정 — 빌드 때 segno 로 만든 경로.
 * 펼친 큰 QR 은 지금 보고 있는 화면(경로·선택·언어·고객 보기) 주소를 이 파일 안의 QR 인코더로 그 자리에서 만든다
 * (2026-12-03 전문가 검토 — 영업: QR 이 늘 첫 화면이라 고객 휴대폰에서 같은 화면을 다시 찾아야 했음). 외부 서비스 호출 없음.
 * 주소가 너무 길면(단선도 공유 링크 등) 첫 화면 주소로 대신한다.
 * <details> 라 키보드·화면낭독기로 열고 닫을 수 있고, 바깥을 누르거나 Esc 로 닫힌다.
 */
export const QR_URL = 'https://lse-grid-map.pages.dev/';
const QR_VIEWBOX = '0 0 33 33';
const QR_PATH = 'M2 2.5h7m11 0h3m1 0h7m-29 1h1m5 0h1m1 0h1m2 0h1m4 0h3m1 0h1m1 0h1m5 0h1m-29 1h1m1 0h3m1 0h1m1 0h3m1 0h1m1 0h1m3 0h1m1 0h1m1 0h1m1 0h3m1 0h1m-29 1h1m1 0h3m1 0h1m4 0h1m1 0h7m2 0h1m1 0h3m1 0h1m-29 1h1m1 0h3m1 0h1m2 0h1m4 0h1m2 0h1m1 0h1m2 0h1m1 0h3m1 0h1m-29 1h1m5 0h1m4 0h6m1 0h3m1 0h1m5 0h1m-29 1h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7m-20 1h3m1 0h1m3 0h1m1 0h2m-20 1h3m1 0h2m2 0h2m1 0h1m1 0h1m2 0h3m6 0h2m-27 1h3m3 0h1m5 0h3m1 0h3m1 0h6m1 0h1m-27 1h9m2 0h1m3 0h2m3 0h2m1 0h3m-28 1h3m2 0h1m2 0h2m1 0h1m2 0h1m1 0h1m1 0h1m9 0h1m-28 1h1m2 0h1m1 0h1m2 0h4m1 0h1m2 0h1m2 0h2m1 0h1m2 0h3m-29 1h1m2 0h3m2 0h1m1 0h2m2 0h2m1 0h1m1 0h1m2 0h2m1 0h2m1 0h1m-29 1h5m1 0h3m3 0h1m1 0h3m1 0h2m2 0h4m1 0h2m-28 1h3m3 0h2m1 0h1m5 0h1m3 0h1m3 0h2m-25 1h1m2 0h3m2 0h2m1 0h1m2 0h1m2 0h2m1 0h1m2 0h2m1 0h2m-26 1h1m1 0h1m2 0h1m2 0h4m1 0h1m1 0h1m1 0h1m2 0h1m1 0h1m-26 1h1m5 0h3m1 0h1m2 0h3m1 0h1m2 0h1m1 0h1m2 0h1m-24 1h4m1 0h1m1 0h1m1 0h1m2 0h1m2 0h2m2 0h2m1 0h5m-28 1h1m1 0h4m2 0h1m4 0h1m1 0h9m1 0h2m-20 1h4m1 0h1m2 0h1m3 0h1m3 0h2m1 0h2m-29 1h7m2 0h1m1 0h2m1 0h1m1 0h1m1 0h3m1 0h1m1 0h1m1 0h1m-27 1h1m5 0h1m1 0h2m4 0h1m1 0h1m3 0h1m3 0h1m3 0h1m-29 1h1m1 0h3m1 0h1m2 0h4m4 0h2m1 0h7m-27 1h1m1 0h3m1 0h1m1 0h1m2 0h4m2 0h1m1 0h1m4 0h1m1 0h2m-28 1h1m1 0h3m1 0h1m1 0h2m1 0h1m2 0h1m2 0h1m2 0h1m2 0h1m1 0h1m2 0h1m-29 1h1m5 0h1m1 0h1m2 0h3m2 0h1m1 0h1m1 0h1m3 0h1m2 0h1m-28 1h7m2 0h1m3 0h1m1 0h1m2 0h6m3 0h1';

// ───────────── 작은 QR 인코더 (바이트 모드 · 오류 정정 M · 버전 1~20, Project Nayuki 알고리즘을 줄여 옮김) ─────────────
const ECC_PER_BLOCK_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];
const MAX_VER = 20;

function rawModules(ver: number): number {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}
const dataCodewords = (ver: number) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK_M[ver] * BLOCKS_M[ver];

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function rsDivisor(degree: number): number[] {
  const r = new Array<number>(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMul(r[j], root);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data: number[], div: number[]): number[] {
  const r = div.map(() => 0);
  for (const b of data) {
    const f = b ^ (r.shift() as number);
    r.push(0);
    div.forEach((c, i) => (r[i] ^= gfMul(c, f)));
  }
  return r;
}

/** 글자 → QR 칸 (true = 검정). 너무 길면 null */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  let ver = 1;
  for (; ver <= MAX_VER; ver++) {
    const cap = dataCodewords(ver) * 8;
    if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= cap) break;
  }
  if (ver > MAX_VER) return null;
  // 데이터 비트
  const bits: number[] = [];
  const push = (v: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
  };
  push(4, 4);
  push(bytes.length, ver < 10 ? 8 : 16);
  bytes.forEach((b) => push(b, 8));
  const cap = dataCodewords(ver) * 8;
  push(0, Math.min(4, cap - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // 오류 정정 + 끼워 넣기
  const nBlocks = BLOCKS_M[ver];
  const eccLen = ECC_PER_BLOCK_M[ver];
  const raw = Math.floor(rawModules(ver) / 8);
  const nShort = nBlocks - (raw % nBlocks);
  const shortLen = Math.floor(raw / nBlocks);
  const div = rsDivisor(eccLen);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < nBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const words: number[] = [];
  for (let i = 0; i < blocks[0].length; i++)
    blocks.forEach((b, j) => {
      if (i !== shortLen - eccLen || j >= nShort) words.push(b[i]);
    });

  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const setFn = (x: number, y: number, dark: boolean) => {
    mod[y][x] = dark;
    fn[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) setFn(x, y, d !== 2 && d !== 4);
      }
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2;
    const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
    const pos = [6];
    for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
  }
  const drawFormat = (mask: number) => {
    const d = (0 << 3) | mask; // M = 0
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((d << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((b >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(i));
    setFn(8, 7, bit(6));
    setFn(8, 8, bit(7));
    setFn(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(i));
    setFn(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((b >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const c = Math.floor(i / 3);
      setFn(a, c, dark);
      setFn(c, a, dark);
    }
  }
  // 데이터 칸
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? size - 1 - v : v;
        if (!fn[y][x] && i < words.length * 8) {
          mod[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
          i++;
        }
      }
  }
  // 마스크 — 벌점(연속·2×2·명암 비율)이 가장 작은 것
  const maskFn = [
    (x: number, y: number) => (x + y) % 2 === 0,
    (_x: number, y: number) => y % 2 === 0,
    (x: number) => x % 3 === 0,
    (x: number, y: number) => (x + y) % 3 === 0,
    (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const apply = (m: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && maskFn[m](x, y)) mod[y][x] = !mod[y][x];
  };
  const penalty = () => {
    let p = 0;
    let dark = 0;
    for (let a = 0; a < size; a++) {
      let rowRun = 1;
      let colRun = 1;
      for (let b = 1; b < size; b++) {
        if (mod[a][b] === mod[a][b - 1]) rowRun++;
        else rowRun = 1;
        if (rowRun === 5) p += 3;
        else if (rowRun > 5) p++;
        if (mod[b][a] === mod[b - 1][a]) colRun++;
        else colRun = 1;
        if (colRun === 5) p += 3;
        else if (colRun > 5) p++;
      }
    }
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (mod[y][x]) dark++;
        if (x < size - 1 && y < size - 1) {
          const c = mod[y][x];
          if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
        }
      }
    const total = size * size;
    p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return p;
  };
  let best = 0;
  let bestP = Infinity;
  for (let m = 0; m < 8; m++) {
    apply(m);
    drawFormat(m);
    const pm = penalty();
    if (pm < bestP) {
      bestP = pm;
      best = m;
    }
    apply(m);
  }
  apply(best);
  drawFormat(best);
  return mod;
}

/** 칸 → SVG 경로 (테두리 여백 border 칸) */
function qrPath(m: boolean[][], border: number): string {
  let d = '';
  m.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) d += `M${x + border} ${y + border}h1v1h-1z`;
    }),
  );
  return d;
}

/** QR 에 넣을 주소 — 지금 화면(언어·고객 보기 포함)을 배포 주소 기준으로. 너무 길면 첫 화면(언어·고객 보기만) */
export function qrTarget(): string {
  const cur = currentShareUrl();
  const hashAt = cur.indexOf('#');
  const onDeploy = cur.startsWith(QR_URL);
  const url = onDeploy ? cur : `${QR_URL}${hashAt >= 0 ? cur.slice(hashAt) : ''}`;
  if (url.length <= 300 && qrMatrix(url)) return url;
  const q = hashAt >= 0 ? (cur.slice(hashAt).split('?')[1] ?? '') : '';
  const keep = new URLSearchParams();
  const p = new URLSearchParams(q);
  for (const k of ['lang', 'cv']) if (p.get(k)) keep.set(k, p.get(k)!);
  return keep.toString() ? `${QR_URL}#/?${keep}` : QR_URL;
}

function LiveQr({ url, className }: { url: string; className?: string }) {
  const m = qrMatrix(url);
  if (!m) return <QrSvg className={className} />;
  const n = m.length + 4;
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className={className} aria-hidden="true" focusable="false" shapeRendering="crispEdges" data-testid="qr-live" data-url={url}>
      <path d={qrPath(m, 2)} fill="currentColor" />
    </svg>
  );
}

function QrSvg({ className }: { className?: string }) {
  return (
    <svg viewBox={QR_VIEWBOX} className={className} aria-hidden="true" focusable="false" shapeRendering="crispEdges">
      <path d={QR_PATH} stroke="currentColor" fill="none" />
    </svg>
  );
}

export default function QrButton() {
  const ref = useRef<HTMLDetailsElement>(null);
  // 펼칠 때마다 지금 화면 주소로 다시 만든다
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onDoc = (e: MouseEvent) => {
      if (el.open && !el.contains(e.target as Node)) el.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && el.open) {
        el.open = false;
        el.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <details className="hdr-qr" ref={ref} data-testid="qr" onToggle={(e) => setUrl((e.currentTarget as HTMLDetailsElement).open ? qrTarget() : null)}>
      <summary className="hdr-qr__btn" aria-label={t('휴대폰으로 열기 — QR 코드 크게 보기')} title={t('휴대폰 카메라로 찍으면 지금 화면이 열려요')}>
        <QrSvg className="hdr-qr__mini" />
      </summary>
      <div className="hdr-qr__pop" role="dialog" aria-label={t('휴대폰으로 열기')}>
        {url ? <LiveQr url={url} className="hdr-qr__big" /> : <QrSvg className="hdr-qr__big" />}
        <p className="hdr-qr__t">
          {t('휴대폰 카메라로 찍으면')}
          <br />
          {url && url !== QR_URL ? t('지금 화면이 열려요') : t('제품맵이 열려요')}
        </p>
        <p className="hdr-qr__u">{url ?? QR_URL}</p>
      </div>
    </details>
  );
}
