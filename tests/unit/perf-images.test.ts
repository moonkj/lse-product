/**
 * 성능 (2026-12-03) — 계통도 기기 썸네일은 WebP 로 내려보낸다 (src/data/load.ts equipmentThumbUrl).
 * equipment-images.json 의 thumb(PNG)마다 같은 이름의 .webp 가 있어야 한다.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import images from '../../src/data/equipment-images.json';
import { equipmentThumbUrl } from '../../src/data/load';

const PUBLIC_DIR = 'public/';

describe('기기 썸네일 WebP', () => {
  const entries = Object.entries(images as Record<string, { thumb: string }>);
  it('PNG 썸네일마다 .webp 짝이 있고 PNG 보다 크지 않다', () => {
    const missing = entries.filter(([, v]) => !existsSync(PUBLIC_DIR + v.thumb.replace(/\.png$/, '.webp'))).map(([id]) => id);
    expect(missing).toEqual([]);
    const bigger = entries
      .filter(([, v]) => statSync(PUBLIC_DIR + v.thumb.replace(/\.png$/, '.webp')).size > statSync(PUBLIC_DIR + v.thumb).size)
      .map(([id]) => id);
    expect(bigger).toEqual([]);
  });
  it('equipmentThumbUrl 은 .webp 주소', () => {
    const [id] = entries[0];
    expect(equipmentThumbUrl(id)).toMatch(/images\/equipment\/thumb\/[^/]+\.webp$/);
  });
});
