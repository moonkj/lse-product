/**
 * 제품 관리 정보(담당자·개발 일정) 암호화 (2026-12-03 사용자 결정: 공개 저장소·공개 사이트라 '사내 열람 비밀번호'로 암호화한 파일로 저장)
 * 브라우저 내장 WebCrypto: PBKDF2-SHA256(31만 회)로 비밀번호 → AES-GCM 256 키. 파일엔 salt·iv·암호문만 (비밀번호·평문 없음).
 */
export interface EncFile {
  v: 1;
  kdf: { alg: 'PBKDF2'; hash: 'SHA-256'; iter: number; salt: string };
  iv: string;
  ct: string;
  /** 암호화한 시각 (평문 정보 아님) */
  updatedAt: string;
}

export const MIN_PASSWORD_LEN = 12;
const ITER = 310_000;

// 큰 데이터도 되게 나눠서 (펼치기 인자 수 한도)
const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('이 브라우저는 암호화를 지원하지 않습니다 (https 로 열어 주세요)');
  return s;
};

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptJson(data: unknown, password: string, now = new Date().toISOString()): Promise<EncFile> {
  if (password.length < MIN_PASSWORD_LEN) throw new Error(`열람 비밀번호는 ${MIN_PASSWORD_LEN}자 이상이어야 합니다`);
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const key = await deriveKey(password, salt, ITER);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))));
  return { v: 1, kdf: { alg: 'PBKDF2', hash: 'SHA-256', iter: ITER, salt: b64(salt) }, iv: b64(iv), ct: b64(ct), updatedAt: now };
}

/** 비밀번호가 틀리면 Error('비밀번호가 맞지 않습니다') */
export async function decryptJson<T = unknown>(file: EncFile, password: string): Promise<T> {
  const key = await deriveKey(password, unb64(file.kdf.salt), file.kdf.iter);
  try {
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.ct));
    return JSON.parse(new TextDecoder().decode(pt)) as T;
  } catch {
    throw new Error('비밀번호가 맞지 않습니다');
  }
}
