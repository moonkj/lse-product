import { z } from 'zod';
import {
  CategoriesSchema,
  DiagramSchema,
  DocsFileSchema,
  SpecsFileSchema,
  EquipmentTypesSchema,
  EquipmentImagesSchema,
  ProductImagesSchema,
  ProductsSchema,
  type EquipmentImage,
  type ProductImage,
  type Category,
  type Diagram,
  type EquipmentType,
  type Product,
  type ProductDocs,
  type ProductSpecs,
  type EquipmentFamily,
  FamiliesFileSchema,
} from '../lib/schema';
import productsJson from './products.json';
import categoriesJson from './categories.json';
import equipmentTypesJson from './equipment-types.json';
import diagramJson from './diagram.json';
import diagramDcJson from './diagram-dc.json';
import diagramUsJson from './diagram-us.json';
import docsJson from './docs.json';
import equipmentImagesJson from './equipment-images.json';
import productImagesJson from './product-images.json';
import familiesJson from './families.json';

import { DataValidationError } from '../lib/errors';
import { currentLang, isEnglishReady, type Lang } from '../lib/i18n';
import { enOverlay, overlay } from '../lib/i18n/overlay';
/** 호환용 재수출 — 새 코드는 '../lib/errors' 에서 import */
export { DataValidationError };

function parseOrThrow<S extends z.ZodType>(schema: S, data: unknown, file: string): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) throw new DataValidationError(file, result.error);
  return result.data;
}

export interface AppData {
  products: Product[];
  categories: Category[];
  equipmentTypes: EquipmentType[];
  diagram: Diagram;
  /** 데이터센터(국내) 계통도 (diagram-dc.json, 계통 종류 ?grid=dc) */
  diagramDc: Diagram;
  /** 미국(UL) 계통도 (diagram-us.json, 계통 종류 ?grid=us) — 2026-12-07 */
  diagramUs: Diagram;
  docsGeneratedAt: string;
  productById: Map<string, Product>;
  categoryByCode: Map<string, Category>;
  equipmentTypeById: Map<string, EquipmentType>;
  /** docs.json — 제품별 자료 (없는 제품은 키가 없음) */
  docsByProductId: Map<string, ProductDocs>;
  /** equipment-images.json — 기기별 대표 사진 (없는 기기는 키가 없음 → 단선결선도 심볼로 표시) */
  equipmentImageById: Map<string, EquipmentImage>;
  /** product-images.json — 제품별 사진. products 에 있는 제품만 (고아 항목 제외). 없으면 기기 대표 사진으로 대체 */
  productImageById: Map<string, ProductImage>;
  /** families.json — 시스템·솔루션 기기의 공식 제품군 정보(설명·관련 제품·카탈로그) */
  familyByEquipmentId: Map<string, EquipmentFamily>;
}

const caches: Partial<Record<Lang, AppData>> = {};

/** 영어면 src/data/en/<name>.json 덮어쓰기를 입힌 원본 (2026-12-02 영문판) */
const loc = <T>(json: T, name: string, lang: Lang): T => (lang === 'en' ? overlay(json, enOverlay(name)) : json);

/**
 * 데이터 로딩·검증. 모듈 import 시점이 아니라 **렌더 중에** 호출되어야
 * 검증 실패가 ErrorBoundary 로 잡힌다. 결과는 언어마다 메모해 두고 재사용.
 * 화면 글자를 바꾸지 않고 한국어 원문으로 비교해야 하는 코드(예: 개요 항목 이름 '선정 포인트')는 getSourceData() 를 쓴다.
 */
export function getData(want: Lang = currentLang()): AppData {
  // 영어 덮어쓰기를 받기 전이면 한국어 원문 (그 사이 만든 값이 영어 캐시로 굳지 않게 — 2026-12-02)
  const lang: Lang = want === 'en' && !isEnglishReady() ? 'ko' : want;
  const hit = caches[lang];
  if (hit) return hit;
  if (lang === 'en') return (caches.en = buildEnglish(getData('ko')));
  const products = parseOrThrow(ProductsSchema, loc(productsJson, 'products', lang), 'products.json');
  const categories = parseOrThrow(CategoriesSchema, loc(categoriesJson, 'categories', lang), 'categories.json');
  const equipmentTypes = parseOrThrow(EquipmentTypesSchema, loc(equipmentTypesJson, 'equipment-types', lang), 'equipment-types.json');
  const diagram = parseOrThrow(DiagramSchema, loc(diagramJson, 'diagram', lang), 'diagram.json');
  const diagramDc = parseOrThrow(DiagramSchema, loc(diagramDcJson, 'diagram-dc', lang), 'diagram-dc.json');
  const diagramUs = parseOrThrow(DiagramSchema, loc(diagramUsJson, 'diagram-us', lang), 'diagram-us.json');
  const docs = parseOrThrow(DocsFileSchema, docsJson, 'docs.json');
  const images = parseOrThrow(EquipmentImagesSchema, equipmentImagesJson, 'equipment-images.json');
  const productImages = parseOrThrow(ProductImagesSchema, productImagesJson, 'product-images.json');
  const families = parseOrThrow(FamiliesFileSchema, loc(familiesJson, 'families', lang), 'families.json');
  const productIds = new Set(products.map((p) => p.id));
  const data: AppData = {
    products,
    categories,
    equipmentTypes,
    diagram,
    diagramDc,
    diagramUs,
    docsGeneratedAt: docs.generatedAt,
    productById: new Map(products.map((p) => [p.id, p])),
    categoryByCode: new Map(categories.map((c) => [c.code, c])),
    equipmentTypeById: new Map(equipmentTypes.map((e) => [e.id, e])),
    docsByProductId: new Map(Object.entries(docs.products)),
    equipmentImageById: new Map(Object.entries(images)),
    productImageById: new Map(Object.entries(productImages).filter(([id]) => productIds.has(id))),
    familyByEquipmentId: new Map(Object.entries(families.families)),
  };
  caches[lang] = data;
  return data;
}

/**
 * 영어판 = 검증을 마친 한국어 데이터 + 영어 덮어쓰기 (성능 2026-12-03: 영어 데이터를 zod 로 다시 검증하던 시간 제거).
 * 덮어쓰기는 글자만 바꾸므로(overlay 는 원본에 있는 키만, 같은 타입일 때만 바꿈) 구조·타입은 한국어 검증 결과 그대로.
 * 사진·자료(docs)는 언어와 무관해 한국어 것을 그대로 같이 쓴다.
 */
function buildEnglish(ko: AppData): AppData {
  const products = overlay(ko.products, enOverlay('products'));
  const categories = overlay(ko.categories, enOverlay('categories'));
  const equipmentTypes = overlay(ko.equipmentTypes, enOverlay('equipment-types'));
  const diagram = overlay(ko.diagram, enOverlay('diagram'));
  const diagramDc = overlay(ko.diagramDc, enOverlay('diagram-dc'));
  const diagramUs = overlay(ko.diagramUs, enOverlay('diagram-us'));
  const familiesOv = enOverlay('families') as { families?: unknown } | undefined;
  const families = overlay(Object.fromEntries(ko.familyByEquipmentId), familiesOv?.families);
  return {
    ...ko,
    products,
    categories,
    equipmentTypes,
    diagram,
    diagramDc,
    diagramUs,
    productById: new Map(products.map((p) => [p.id, p])),
    categoryByCode: new Map(categories.map((c) => [c.code, c])),
    equipmentTypeById: new Map(equipmentTypes.map((e) => [e.id, e])),
    familyByEquipmentId: new Map(Object.entries(families)),
  };
}

/** 한국어 원문 데이터 (언어와 상관없이 원문으로 비교할 때) */
export const getSourceData = (): AppData => getData('ko');

/** 컴포넌트용 별칭 (렌더 중 호출) */
export const useData = (): AppData => getData();

// ───────────── 정격 사양 (specs.json) — 지연 로딩 ─────────────
// 비교 화면에서만 쓰므로 첫 화면 번들에서 빼고 dynamic import 로 따로 받는다 (2026-11-18 디버그 M6).
// 검증 실패는 getData() 와 달리 앱 전체 오류로 올리지 않고, 비교 화면이 거절된 Promise 를 받아 그 화면에서만 안내한다.

export type SpecsMap = Map<string, ProductSpecs>;

const specsCaches: Partial<Record<Lang, SpecsMap>> = {};
const specsPromises: Partial<Record<Lang, Promise<SpecsMap>>> = {};

/** specs.json 을 불러와 SpecsFileSchema 로 검증한 뒤 제품 id → 사양 Map. 언어마다 메모 (영어면 src/data/en/specs*.json 덮어쓰기). 실패하면 다음 호출에서 재시도 */
export function loadSpecs(want: Lang = currentLang()): Promise<SpecsMap> {
  const lang: Lang = want === 'en' && !isEnglishReady() ? 'ko' : want;
  // 영어 = 검증한 한국어 사양 + 덮어쓰기 (다시 검증하지 않음, 성능 2026-12-03)
  if (lang === 'en')
    specsPromises.en ??= loadSpecs('ko')
      .then((ko) => {
        const ov = enOverlay('specs') as { products?: unknown } | undefined;
        const map: SpecsMap = ov?.products ? new Map(Object.entries(overlay(Object.fromEntries(ko), ov.products))) : ko;
        specsCaches.en = map;
        return map;
      })
      .catch((e: unknown) => {
        specsPromises.en = undefined;
        throw e;
      });
  specsPromises[lang] ??= import('./specs.json')
    .then((m) => {
      const file = parseOrThrow(SpecsFileSchema, loc(m.default, 'specs', lang), 'specs.json');
      const map: SpecsMap = new Map(Object.entries(file.products));
      specsCaches[lang] = map;
      return map;
    })
    .catch((e: unknown) => {
      specsPromises[lang] = undefined;
      throw e;
    });
  return specsPromises[lang]!;
}

/** 이미 불러온 사양 (아직이면 undefined) — 재방문 시 '불러오는 중' 깜빡임 없이 바로 그리기용 */
export function peekSpecs(): SpecsMap | undefined {
  return specsCaches[currentLang()];
}

/** 제품별 자료 조회 */
export function docsByProductId(productId: string): ProductDocs | undefined {
  return getData().docsByProductId.get(productId);
}

/**
 * 기기 대표 사진 URL (GitHub Pages base './' 대응: BASE_URL 기준 상대 경로). 없으면 undefined → 심볼 표시
 */
export function equipmentImageUrl(equipmentId: string): string | undefined {
  const img = getData().equipmentImageById.get(equipmentId);
  return img ? `${import.meta.env.BASE_URL}${img.file}` : undefined;
}

/**
 * 기기 썸네일은 같은 이름의 WebP 를 쓴다 (성능 2026-12-03: PNG 60장 2.0 MB → WebP 0.4 MB). PNG 는 그대로 남겨 둔다(데이터 파일 경로·관리자 화면 호환).
 * 새 썸네일을 넣을 때 .webp 도 함께 만들 것 — tests/unit/perf-images.test.ts 가 짝이 없으면 실패.
 */
const thumbWebp = (path: string) => (/^images\/equipment\/thumb\/[^/]+\.png$/.test(path) ? path.replace(/\.png$/, '.webp') : path);

/** 계통도 타일용 160px 썸네일 URL. 없으면 undefined → 심볼 표시 */
export function equipmentThumbUrl(equipmentId: string): string | undefined {
  const img = getData().equipmentImageById.get(equipmentId);
  return img ? `${import.meta.env.BASE_URL}${thumbWebp(img.thumb)}` : undefined;
}

/** 제품 사진 (없으면 undefined → 기기 대표 사진으로 대체). thumb=true 면 160px 썸네일 */
export function productImageUrl(productId: string, thumb = false): string | undefined {
  const img = getData().productImageById.get(productId);
  return img ? `${import.meta.env.BASE_URL}${thumb ? img.thumb : img.file}` : undefined;
}

/** 기기에 연결된 자사 제품: lseCategoryCodes 의 카테고리 제품(하위 포함) + productIds, 중복 제거 */
export function resolveProducts(eq: EquipmentType, data: AppData = getData()): Product[] {
  const ids = new Set<string>(eq.productIds ?? []);
  for (const code of eq.lseCategoryCodes) {
    for (const pid of data.categoryByCode.get(code)?.productIds ?? []) ids.add(pid);
    // 리더 결정 R-01: 하위 카테고리 포함 — 카테고리 코드는 접두사 계층(AAA015 ⊃ AAA015001)이므로 접두사로도 수집
    for (const p of data.products) if (p.categoryCode.startsWith(code)) ids.add(p.id);
  }
  for (const x of eq.excludeProductIds ?? []) ids.delete(x);
  return [...ids].map((id) => data.productById.get(id)).filter((p): p is Product => p !== undefined);
}

/** 기기에 연결된 카테고리 (제품 0개일 때 대체 링크용) */
export function resolveCategories(eq: EquipmentType, data: AppData = getData()): Category[] {
  return eq.lseCategoryCodes.map((c) => data.categoryByCode.get(c)).filter((c): c is Category => c !== undefined);
}
