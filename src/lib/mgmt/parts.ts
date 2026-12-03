/**
 * 담당·일정 파일 v2 — 항목마다 따로 암호화 (2026-12-04 사용자: "관리자도 되고 제품 담당자도" 수정)
 *  - 제품 담당자는 맡은 항목만 고쳐 그 조각만 올리고, 서버는 평문 editors 표로 맡은 항목인지 확인한다(내용은 못 봄).
 *  - 여러 사람이 동시에 고쳐도 서로 다른 항목이면 덮어쓰지 않음 (서버가 조각 단위로 합침).
 *  - 예전 v1(통째 암호화) 파일도 그대로 열림. 관리자가 처음 반영할 때 v2로 바뀜.
 */
import { decryptBlob, decryptJson, encryptBlob, keyFor, newKdf, type AnyEncFile, type EncBlob, type EncFileV2, type Kdf } from './crypto';
import { CustomItemSchema, EditorSchema, MgmtEntrySchema, MgmtFileSchema, type MgmtFile } from './model';

export const META_KEY = 'meta';
export type PartKey = string;
type Kind = 'equipment' | 'products' | 'custom';
const KINDS: Kind[] = ['equipment', 'products', 'custom'];

export const partKey = (kind: Kind, id: string): PartKey => `${kind}:${id}`;
export function parseKey(key: PartKey): { kind: Kind; id: string } | null {
  const i = key.indexOf(':');
  if (i < 0) return null;
  const kind = key.slice(0, i) as Kind;
  return KINDS.includes(kind) ? { kind, id: key.slice(i + 1) } : null;
}

/** 평문 조각 + 평문 editors 표 (editorIds 는 조각에서 빼서 표로) */
export function splitFile(file: MgmtFile): { parts: Record<PartKey, unknown>; editors: Record<PartKey, string[]> } {
  const parts: Record<PartKey, unknown> = { [META_KEY]: { editors: file.editors } };
  const editors: Record<PartKey, string[]> = {};
  const known = new Set(file.editors.map((e) => e.id));
  for (const kind of KINDS) {
    for (const [id, entry] of Object.entries(file[kind])) {
      const { editorIds, ...rest } = entry as typeof entry & { editorIds?: string[] };
      const key = partKey(kind, id);
      parts[key] = rest;
      const ids = [...new Set(editorIds ?? [])].filter((x) => known.has(x)).sort();
      if (ids.length) editors[key] = ids;
    }
  }
  return { parts, editors };
}

export function joinParts(parts: Record<PartKey, unknown>, editors: Record<PartKey, string[]>): MgmtFile {
  const meta = (parts[META_KEY] ?? {}) as { editors?: unknown };
  const file: MgmtFile = {
    v: 1,
    editors: EditorSchema.array()
      .catch([])
      .parse(meta.editors ?? []),
    equipment: {},
    products: {},
    custom: {},
  };
  for (const [key, value] of Object.entries(parts)) {
    const k = parseKey(key);
    if (!k) continue;
    const withEditors = { ...(value as object), ...(editors[key]?.length ? { editorIds: editors[key] } : {}) };
    if (k.kind === 'custom') file.custom[k.id] = CustomItemSchema.parse(withEditors);
    else file[k.kind][k.id] = MgmtEntrySchema.parse(withEditors);
  }
  return MgmtFileSchema.parse(file);
}

export async function decryptAny(enc: AnyEncFile, password: string): Promise<MgmtFile> {
  if (enc.v === 1) return MgmtFileSchema.parse(await decryptJson(enc, password));
  const key = await keyFor(password, enc.kdf);
  const parts: Record<PartKey, unknown> = {};
  for (const [k, blob] of Object.entries(enc.parts)) parts[k] = await decryptBlob(key, blob);
  return joinParts(parts, enc.editors ?? {});
}

/** 통째로 새로 (처음, 열람 비밀번호를 바꿨을 때, v1 → v2) */
export async function encryptFull(file: MgmtFile, password: string, now = new Date().toISOString(), kdf: Kdf = newKdf()): Promise<EncFileV2> {
  const key = await keyFor(password, kdf);
  const { parts, editors } = splitFile(file);
  const out: Record<PartKey, EncBlob> = {};
  for (const [k, v] of Object.entries(parts)) out[k] = await encryptBlob(key, v);
  return { v: 2, kdf, updatedAt: now, parts: out, editors };
}

/** 기준(반영본)과 비교해 바뀐 조각 · 지운 조각 · editors 표가 바뀌었는지 */
export function diffFiles(base: MgmtFile | null, cur: MgmtFile): { changed: PartKey[]; removed: PartKey[]; editorsChanged: boolean } {
  const a = base ? splitFile(base) : { parts: {}, editors: {} };
  const b = splitFile(cur);
  const s = (v: unknown) => JSON.stringify(v ?? null);
  const changed = Object.keys(b.parts).filter((k) => s(a.parts[k]) !== s(b.parts[k]));
  const removed = Object.keys(a.parts).filter((k) => !(k in b.parts));
  return { changed, removed, editorsChanged: s(sortObj(a.editors)) !== s(sortObj(b.editors)) };
}
const sortObj = (o: Record<string, string[]>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)));

export interface MgmtPatch {
  /** 반영본의 salt — 다르면(누가 열람 비밀번호를 바꿈) 서버가 거절 */
  salt: string;
  parts: Record<PartKey, EncBlob | null>;
  /** 관리자만: editors 표 전체 */
  editors?: Record<PartKey, string[]>;
}

/** 바뀐 조각만 암호화 (반영본과 같은 키) */
export async function encryptPatch(base: MgmtFile | null, cur: MgmtFile, password: string, kdf: Kdf, opts: { withEditors: boolean }): Promise<MgmtPatch | null> {
  const d = diffFiles(base, cur);
  if (!d.changed.length && !d.removed.length && !(opts.withEditors && d.editorsChanged)) return null;
  const key = await keyFor(password, kdf);
  const { parts, editors } = splitFile(cur);
  const out: Record<PartKey, EncBlob | null> = {};
  for (const k of d.changed) out[k] = await encryptBlob(key, parts[k]);
  for (const k of d.removed) out[k] = null;
  return { salt: kdf.salt, parts: out, ...(opts.withEditors ? { editors } : {}) };
}

/** 담당자가 고칠 수 있는 항목 키 (반영본의 평문 표 기준) */
export const keysFor = (enc: AnyEncFile | null, editorId: string): Set<PartKey> =>
  new Set(
    enc && enc.v === 2
      ? Object.entries(enc.editors)
          .filter(([, ids]) => ids.includes(editorId))
          .map(([k]) => k)
      : [],
  );
