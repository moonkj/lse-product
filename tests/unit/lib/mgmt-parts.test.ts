/** 담당·일정 v2 — 항목별 암호화, 바뀐 항목만, 담당자 표 (2026-12-04 제품 담당자 수정) */
import { describe, expect, it } from 'vitest';
import { encryptJson } from '../../../src/lib/mgmt/crypto';
import { MgmtFileSchema, type MgmtFile } from '../../../src/lib/mgmt/model';
import { decryptAny, diffFiles, encryptFull, encryptPatch, keysFor, splitFile } from '../../../src/lib/mgmt/parts';
import { editorIdOf } from '../../../src/lib/mgmt/remote';

const PW = 'viewing-pass-2026!';
const file = (): MgmtFile =>
  MgmtFileSchema.parse({
    v: 1,
    editors: [{ id: 'kim000000001', name: '김담당 (SST팀)' }],
    equipment: { sst: { stage: 'development', milestones: [], editorIds: ['kim000000001'] }, vcb: { stage: 'mature', milestones: [] } },
    products: {},
    custom: { 'c-abc': { name: '2세대 SSCB', equipmentId: 'dccb', kind: 'device', milestones: [] } },
  });

describe('v2 항목별 암호화', () => {
  it('통째로 암호화 → 풀면 원본, 담당자 표는 평문(id 만), 이름·내용은 암호문', async () => {
    const f = file();
    const enc = await encryptFull(f, PW);
    expect(enc.v).toBe(2);
    expect(Object.keys(enc.parts).sort()).toEqual(['custom:c-abc', 'equipment:sst', 'equipment:vcb', 'meta']);
    expect(enc.editors).toEqual({ 'equipment:sst': ['kim000000001'] });
    const raw = JSON.stringify(enc);
    expect(raw).not.toContain('김담당');
    expect(raw).not.toContain('SSCB');
    expect(await decryptAny(enc, PW)).toEqual(f);
    await expect(decryptAny(enc, 'wrong-password-xx')).rejects.toThrow('비밀번호가 맞지 않습니다');
  });

  it('예전 v1 파일도 열림', async () => {
    const f = file();
    expect(await decryptAny(await encryptJson(f, PW), PW)).toEqual(f);
  });

  it('바뀐 항목만 조각으로, 같은 키라 반영본과 합치면 풀림', async () => {
    const base = file();
    const enc = await encryptFull(base, PW);
    const cur = structuredClone(base);
    cur.equipment.sst.progress = 40;
    expect(diffFiles(base, cur)).toEqual({ changed: ['equipment:sst'], removed: [], editorsChanged: false });
    const patch = (await encryptPatch(base, cur, PW, enc.kdf, { withEditors: false }))!;
    expect(Object.keys(patch.parts)).toEqual(['equipment:sst']);
    expect(patch.salt).toBe(enc.kdf.salt);
    expect(patch.editors).toBeUndefined();
    const merged = { ...enc, parts: { ...enc.parts, ...(patch.parts as typeof enc.parts) } };
    expect((await decryptAny(merged, PW)).equipment.sst.progress).toBe(40);
    expect(await encryptPatch(base, base, PW, enc.kdf, { withEditors: true })).toBeNull();
  });

  it('담당 지정 바꾸기·항목 지우기', async () => {
    const base = file();
    const cur = structuredClone(base);
    cur.equipment.vcb.editorIds = ['kim000000001'];
    delete (cur.custom as Record<string, unknown>)['c-abc'];
    const d = diffFiles(base, cur);
    expect(d.removed).toEqual(['custom:c-abc']);
    expect(d.editorsChanged).toBe(true);
    expect(splitFile(cur).editors).toEqual({ 'equipment:sst': ['kim000000001'], 'equipment:vcb': ['kim000000001'] });
    // 없는 담당자 id 는 표에 넣지 않음
    cur.equipment.vcb.editorIds = ['ghost0000000'];
    expect(splitFile(cur).editors['equipment:vcb']).toBeUndefined();
  });

  it('담당자가 고칠 수 있는 항목 · 수정 코드에서 id', async () => {
    const enc = await encryptFull(file(), PW);
    expect([...keysFor(enc, 'kim000000001')]).toEqual(['equipment:sst']);
    expect(keysFor(enc, 'other0000000').size).toBe(0);
    expect(editorIdOf(' kim000000001-AbCdEfGhIjKlMnOpQrStUv ')).toBe('kim000000001');
    expect(editorIdOf('nonsense')).toBeNull();
  });
});
