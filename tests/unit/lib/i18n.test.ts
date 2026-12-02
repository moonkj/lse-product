/**
 * 영문판 (2026-12-02 페르소나 검토: 영어 경로는 화면 테스트 8개뿐 → 단위 테스트로 사전·덮어쓰기 구조를 지킴)
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EN_DICT, t, useLang } from '../../../src/lib/i18n';
import { loadEnglish } from '../../../src/lib/i18n/load';
import { getData } from '../../../src/data/load';

const ROOT = path.resolve(__dirname, '../../..');
const SKIP = /[\\/](admin|integrity|i18n)[\\/]/;

function walk(dir: string, out: string[] = []): string[] {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f) && !SKIP.test(p)) out.push(p);
  }
  return out;
}

beforeAll(async () => {
  await loadEnglish();
});
afterEach(() => useLang.setState({ lang: 'ko' }));

describe('t()', () => {
  it('자리표시·단수/복수·문맥 꼬리표', () => {
    useLang.setState({ lang: 'ko' });
    expect(t('확인@@verified')).toBe('확인');
    useLang.setState({ lang: 'en' });
    expect(t('확인@@verified')).toBe('Verified');
    expect(t('확인')).not.toBe('확인');
    // 단수·복수 문법
    EN_DICT['__test {n}'] = '{n} {n|item|items}';
    expect(t('__test {n}', { n: 1 })).toBe('1 item');
    expect(t('__test {n}', { n: 3 })).toBe('3 items');
    delete EN_DICT['__test {n}'];
    // 사전에 없으면 한국어 그대로
    expect(t('사전에 없는 문장 xyz')).toBe('사전에 없는 문장 xyz');
  });
});

describe('영어 사전', () => {
  it('코드의 t(\'…\') 고정 키가 모두 사전에 있음 (관리자·점검 제외)', () => {
    const missing: string[] = [];
    for (const f of walk(path.join(ROOT, 'src'))) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\b(?:t|tr)\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const key = m[1].replace(/\\'/g, "'").replace(/\\n/g, '\n');
        if (!/[가-힣]/.test(key)) continue;
        const base = key.split('@@')[0];
        if (!(key in EN_DICT) && !(base in EN_DICT)) missing.push(`${path.relative(ROOT, f)}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('값: 한글 없음, 자리표시는 키에 있는 것만, 단수/복수 문법이 올바름', () => {
    const bad: string[] = [];
    for (const [k, v] of Object.entries(EN_DICT)) {
      if (/[가-힣]/.test(v)) bad.push(`hangul: ${k}`);
      const keyVars = new Set([...k.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
      for (const m of v.matchAll(/\{(\w+)(?:\|[^|{}]*\|[^|{}]*)?\}/g)) if (!keyVars.has(m[1])) bad.push(`var {${m[1]}} not in key: ${k}`);
      if (/\{\w+\|[^}]*$/.test(v)) bad.push(`plural syntax: ${k}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('데이터 영어판', () => {
  it('getData("en") 이 스키마를 통과하고 기기·제품 이름에 한글이 없음', () => {
    const d = getData('en');
    expect(d.equipmentTypes.filter((e) => /[가-힣]/.test(e.name)).map((e) => e.id)).toEqual([]);
    expect(d.products.filter((p) => /[가-힣]/.test(p.name)).map((p) => p.id)).toEqual([]);
    expect(d.categories.filter((c) => /[가-힣]/.test(c.name)).map((c) => c.code)).toEqual([]);
    // 한국어 원문은 그대로
    expect(getData('ko').equipmentTypeById.get('acb')!.name).toMatch(/[가-힣]/);
  });

  it('덮어쓰기 구조: id 는 원본에 있고, 배열 길이는 원본을 넘지 않음', () => {
    const dir = path.join(ROOT, 'src/data/en');
    const problems: string[] = [];
    const check = (src: unknown, ov: unknown, at: string) => {
      if (ov === null || ov === undefined || typeof ov === 'string') return;
      if (Array.isArray(src)) {
        if (Array.isArray(ov)) {
          if (ov.length > src.length) problems.push(`${at}: array ${ov.length} > ${src.length}`);
          ov.forEach((v, i) => check(src[i], v, `${at}[${i}]`));
        } else if (typeof ov === 'object') {
          const byKey = new Map(src.map((r) => [(r as { id?: string; code?: string }).id ?? (r as { code?: string }).code, r]));
          for (const [k, v] of Object.entries(ov as object)) {
            if (!byKey.has(k)) problems.push(`${at}: unknown id ${k}`);
            else check(byKey.get(k), v, `${at}.${k}`);
          }
        }
        return;
      }
      if (typeof src === 'object' && src !== null && typeof ov === 'object')
        for (const [k, v] of Object.entries(ov as object)) {
          if (!(k in (src as object))) problems.push(`${at}: unknown key ${k}`);
          else check((src as Record<string, unknown>)[k], v, `${at}.${k}`);
        }
    };
    for (const f of fs.readdirSync(dir)) {
      const base = f.replace(/\.json$/, '').split('.')[0];
      const srcPath = path.join(ROOT, 'src/data', `${base}.json`);
      if (!fs.existsSync(srcPath)) continue;
      check(JSON.parse(fs.readFileSync(srcPath, 'utf8')), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), f);
    }
    expect(problems).toEqual([]);
  });
});
