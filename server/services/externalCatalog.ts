import { CATEGORY_SHELF_PROFILE, toIsoDate } from '../../shared/domain.js';
import type {
  ExternalLookupStatus,
  ExternalProductInfo,
  FoodCategory,
  NutritionSummary,
  QrAnalysisResult,
} from '../../shared/types.js';

function computeShelfLifeFields(
  category: FoodCategory,
  parsedExpiryDate: string | null,
): Pick<
  ExternalProductInfo,
  'estimatedShelfLifeDays' | 'estimatedExpiryDate' | 'expirySource'
> {
  const typicalDays = CATEGORY_SHELF_PROFILE[category].typicalDays;
  if (parsedExpiryDate) {
    return {
      estimatedShelfLifeDays: typicalDays,
      estimatedExpiryDate: parsedExpiryDate,
      expirySource: 'encoded',
    };
  }
  const d = new Date();
  d.setDate(d.getDate() + typicalDays);
  return {
    estimatedShelfLifeDays: typicalDays,
    estimatedExpiryDate: toIsoDate(d),
    expirySource: 'category_estimate',
  };
}

export interface ExternalLookupResult {
  externalProduct: ExternalProductInfo | null;
  externalLookupStatus: ExternalLookupStatus;
  externalError: string | null;
  qrAnalysis: QrAnalysisResult | null;
  qrText: string | null;
  gs1Origin: string | null;
  parsedExpiryDate: string | null;
  effectiveCode: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const lookupCache = new Map<
  string,
  { expiresAt: number; value: ExternalLookupResult }
>();
const inflightRequests = new Map<string, Promise<ExternalLookupResult>>();

const IGNORED_UMBRELLA_TAGS = new Set([
  'en:plant-based-foods-and-beverages',
  'en:plant-based-foods',
  'en:beverages-and-beverages-preparations',
  'en:groceries',
  'en:foods',
]);

function mapTagsToCategory(tags: string[], name: string): FoodCategory {
  const cleanTags = tags
    .map((t) => t.toLowerCase().trim())
    .filter((t) => !IGNORED_UMBRELLA_TAGS.has(t));
  const tagText = cleanTags.join(' ');
  const nameLower = name.toLowerCase();

  const hasWord = (text: string, words: string[]) =>
    words.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(text));

  if (
    cleanTags.some((t) =>
      /(meat|seafood|fish|chicken|poultry|pork|beef|mutton|shrimp|egg)/.test(
        t,
      ),
    ) ||
    hasWord(nameLower, [
      'chicken',
      'fish',
      'mutton',
      'prawn',
      'tuna',
      'salmon',
      'sausage',
    ])
  ) {
    return 'Meat and seafood';
  }

  if (
    cleanTags.some((t) =>
      /(dair|milk|cheese|yogurt|yoghurt|paneer|butter|curd|ghee|cream)/.test(
        t,
      ),
    ) ||
    hasWord(nameLower, [
      'milk',
      'paneer',
      'curd',
      'yogurt',
      'dahi',
      'cheese',
      'butter',
      'ghee',
      'lassi',
    ])
  ) {
    return 'Dairy products';
  }

  if (
    cleanTags.some((t) =>
      /(bread|bakery|pastries|pastry|cake|croissant|bun|rusk|muffin)/.test(t),
    ) ||
    hasWord(nameLower, [
      'bread',
      'loaf',
      'bun',
      'croissant',
      'cake',
      'muffin',
      'rusk',
      'pav',
    ])
  ) {
    return 'Bakery products';
  }

  if (
    cleanTags.some((t) =>
      /^en:(?:.*-)?(beverages|drinks|juices|sodas|soft-drinks|waters|teas|coffees|nectars|smoothies|energy-drinks)$/.test(
        t,
      ),
    ) ||
    hasWord(nameLower, [
      'cola',
      'juice',
      'soda',
      'coffee',
      'tea',
      'drink',
      'beverage',
      'nectar',
      'lemonade',
      'mineral water',
    ])
  ) {
    return 'Beverages';
  }

  if (
    cleanTags.some((t) =>
      /^en:(?:fresh-)?(fruits|berries|bananas|apples|mangoes|citrus)$/.test(t),
    ) ||
    hasWord(nameLower, [
      'mango',
      'banana',
      'apple',
      'orange',
      'grape',
      'strawberry',
      'pineapple',
    ])
  ) {
    return 'Fruits';
  }

  if (
    cleanTags.some((t) =>
      /^en:(?:fresh-)?(vegetables|leafy-vegetables|tomatoes|potatoes|onions)$/.test(
        t,
      ),
    ) ||
    hasWord(nameLower, [
      'tomato',
      'spinach',
      'palak',
      'onion',
      'carrot',
      'broccoli',
      'capsicum',
    ])
  ) {
    return 'Vegetables';
  }

  if (
    cleanTags.some((t) =>
      /(snack|chip|crisp|spread|biscuit|cookie|noodle|pasta|cereal|chocolate|confection|sauce|condiment|cracker|namkeen|instant)/.test(
        t,
      ),
    ) ||
    hasWord(nameLower, [
      'chips',
      'lays',
      'nutella',
      'biscuit',
      'cookie',
      'noodles',
      'maggi',
      'pasta',
      'ketchup',
      'sauce',
      'jam',
      'spread',
      'chocolate',
      'cereal',
      'oats',
      'namkeen',
      'bhujia',
    ]) ||
    tagText.includes('snacks')
  ) {
    return 'Packaged foods';
  }

  return 'Other groceries';
}

function parseQuantityText(quantityText?: string): {
  parsedQuantity: number;
  parsedUnit: string;
} {
  if (!quantityText) return { parsedQuantity: 1, parsedUnit: 'pcs' };
  const match = quantityText.match(/(\d+(?:\.\d+)?)\s*([a-zA-Z]+)/);
  if (!match) return { parsedQuantity: 1, parsedUnit: 'pcs' };
  const val = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(val) || val <= 0) {
    return { parsedQuantity: 1, parsedUnit: 'pcs' };
  }
  if (unit === 'l' || unit === 'lt') {
    return { parsedQuantity: val, parsedUnit: 'L' };
  }
  return { parsedQuantity: val, parsedUnit: unit };
}

export function getGs1CountryOrigin(code: string): string | null {
  if (!/^\d{8,14}$/.test(code)) return null;
  const prefix = Number(code.slice(0, 3));
  if (prefix === 890) return 'India (GS1 India - 890)';
  if (prefix >= 0 && prefix <= 139) return 'USA / Canada (GS1 US)';
  if (prefix >= 300 && prefix <= 379) return 'France (GS1 France)';
  if (prefix >= 400 && prefix <= 440) return 'Germany (GS1 Germany)';
  if (prefix >= 450 && prefix <= 459) return 'Japan (GS1 Japan)';
  if (prefix >= 490 && prefix <= 499) return 'Japan (GS1 Japan)';
  if (prefix >= 500 && prefix <= 509) return 'United Kingdom (GS1 UK)';
  if (prefix >= 690 && prefix <= 699) return 'China (GS1 China)';
  if (prefix === 885) return 'Thailand (GS1 Thailand)';
  if (prefix === 888) return 'Singapore (GS1 Singapore)';
  if (prefix >= 930 && prefix <= 939) return 'Australia (GS1 Australia)';
  return `GS1 Prefix ${code.slice(0, 3)}`;
}

export function isValidGs1Mod10(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  const arr = digits.split('').map(Number);
  const check = arr[arr.length - 1];
  let sum = 0;
  for (let i = arr.length - 2, pos = 1; i >= 0; i--, pos++) {
    sum += arr[i] * (pos % 2 === 1 ? 3 : 1);
  }
  return check === (10 - (sum % 10)) % 10;
}

export function validateBarcodeString(code: string): {
  valid: boolean;
  reason?: string;
} {
  if (/^\d{8}$/.test(code) || /^\d{12}$/.test(code) || /^\d{13}$/.test(code)) {
    if (!isValidGs1Mod10(code)) {
      return {
        valid: false,
        reason: `Barcode "${code}" failed GS1 check-digit validation.`,
      };
    }
    return { valid: true };
  }
  if (/^\d+$/.test(code) && (code.length < 6 || code.length > 14)) {
    return {
      valid: false,
      reason: `Numeric barcode "${code}" has invalid length (${code.length} digits).`,
    };
  }
  return { valid: true };
}

function parseExpiryFromTextOrGs1(raw: string): string | null {
  const gs1Match = raw.match(/\(17\)(\d{2})(\d{2})(\d{2})/);
  if (gs1Match) {
    const year = 2000 + Number(gs1Match[1]);
    const month = Number(gs1Match[2]);
    const day = Number(gs1Match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const isoMatch = raw.match(
    /(?:exp(?:iry)?|best\s*before|bb|use\s*by)[^\d]{0,12}(\d{4}-\d{2}-\d{2})/i,
  );
  if (isoMatch) return isoMatch[1];

  const dmyMatch = raw.match(
    /(?:exp(?:iry)?|best\s*before|bb|use\s*by)[^\d]{0,12}(\d{2})[/-](\d{2})[/-](\d{4})/i,
  );
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  }

  return null;
}

function analyzeQrOrCodeInput(raw: string): {
  kind: 'barcode' | 'qr_structured' | 'qr_url' | 'qr_unrelated';
  extractedBarcode?: string;
  structuredProduct?: ExternalProductInfo;
  qrAnalysis?: QrAnalysisResult;
  parsedExpiryDate: string | null;
} {
  const trimmed = raw.trim();
  const parsedExpiryDate = parseExpiryFromTextOrGs1(trimmed);

  if (/^\d{6,14}$/.test(trimmed)) {
    return { kind: 'barcode', extractedBarcode: trimmed, parsedExpiryDate };
  }

  const gs1GtinMatch = trimmed.match(/\(01\)(\d{8,14})/);
  if (gs1GtinMatch) {
    const normalized =
      gs1GtinMatch[1].length === 14 && gs1GtinMatch[1].startsWith('0')
        ? gs1GtinMatch[1].slice(1)
        : gs1GtinMatch[1];
    return {
      kind: 'barcode',
      extractedBarcode: normalized,
      parsedExpiryDate,
      qrAnalysis: {
        kind: 'product_code',
        decodedText: trimmed,
        extractedCode: normalized,
        explanation: `Extracted GS1 GTIN product identifier (${normalized}) from GS1 string.`,
      },
    };
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof obj.name === 'string' && obj.name.trim()) {
        const cat =
          typeof obj.category === 'string' &&
          obj.category in CATEGORY_SHELF_PROFILE
            ? (obj.category as FoodCategory)
            : 'Other groceries';
        const profile = CATEGORY_SHELF_PROFILE[cat];
        const explicitExpiry =
          typeof obj.expiryDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(obj.expiryDate)
            ? obj.expiryDate
            : parsedExpiryDate;
        const barcodeInJson =
          typeof obj.barcode === 'string' && obj.barcode.trim()
            ? obj.barcode.trim()
            : trimmed.slice(0, 64);

        return {
          kind: 'qr_structured',
          parsedExpiryDate: explicitExpiry,
          structuredProduct: {
            barcode: barcodeInJson,
            name: obj.name.trim(),
            brand: typeof obj.brand === 'string' ? obj.brand.trim() : null,
            category: cat,
            rawCategories: null,
            quantityText:
              typeof obj.quantityText === 'string' ? obj.quantityText : null,
            parsedQuantity: Number(obj.quantity) > 0 ? Number(obj.quantity) : 1,
            parsedUnit: typeof obj.unit === 'string' ? obj.unit : 'pcs',
            imageUrl: null,
            ingredientsText:
              typeof obj.ingredients === 'string' ? obj.ingredients : null,
            allergens: typeof obj.allergens === 'string' ? obj.allergens : null,
            countries: typeof obj.origin === 'string' ? obj.origin : null,
            nutriscoreGrade: null,
            nutritionPer100g: null,
            storageCondition: profile.idealStorage,
            ...computeShelfLifeFields(cat, explicitExpiry),
            source: 'QR Payload',
            rawText: trimmed,
          },
          qrAnalysis: {
            kind: 'structured_product',
            decodedText: trimmed,
            extractedCode: barcodeInJson,
            explanation: 'Structured JSON product metadata decoded from QR code.',
          },
        };
      }
    } catch {
      // fall through
    }
  }

  if (/^https?:\/\//i.test(trimmed) || /^[a-z]+:/i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        return {
          kind: 'qr_unrelated',
          parsedExpiryDate,
          qrAnalysis: {
            kind: 'unrelated_text',
            decodedText: trimmed,
            safeUrl: null,
            explanation:
              'QR code contains a non-HTTP scheme and was blocked from automatic linking for safety.',
          },
        };
      }

      const paramKeys = ['barcode', 'ean', 'upc', 'gtin', 'code', 'product'];
      let embeddedCode: string | null = null;
      for (const k of paramKeys) {
        const val = parsedUrl.searchParams.get(k);
        if (val && /^\d{8,14}$/.test(val)) {
          embeddedCode = val;
          break;
        }
      }
      if (!embeddedCode) {
        const pathDigits = parsedUrl.pathname.match(
          /(?:\/|^)(?:01\/)?(\d{8,14})(?:\/|$)/,
        );
        if (pathDigits) {
          embeddedCode =
            pathDigits[1].length === 14 && pathDigits[1].startsWith('0')
              ? pathDigits[1].slice(1)
              : pathDigits[1];
        }
      }

      if (embeddedCode && validateBarcodeString(embeddedCode).valid) {
        return {
          kind: 'barcode',
          extractedBarcode: embeddedCode,
          parsedExpiryDate,
          qrAnalysis: {
            kind: 'product_code',
            decodedText: trimmed,
            safeUrl: parsedUrl.toString(),
            extractedCode: embeddedCode,
            explanation: `Extracted product barcode (${embeddedCode}) from QR URL.`,
          },
        };
      }

      return {
        kind: 'qr_url',
        parsedExpiryDate,
        qrAnalysis: {
          kind: 'url',
          decodedText: trimmed,
          safeUrl: parsedUrl.toString(),
          explanation:
            'QR code contains a web URL without a recognized product barcode identifier.',
        },
      };
    } catch {
      // invalid URL -> treat as plain text
    }
  }

  if (/^[A-Za-z0-9._-]{4,32}$/.test(trimmed) && /\d/.test(trimmed)) {
    return {
      kind: 'barcode',
      extractedBarcode: trimmed,
      parsedExpiryDate,
    };
  }

  return {
    kind: 'qr_unrelated',
    parsedExpiryDate,
    qrAnalysis: {
      kind: 'unrelated_text',
      decodedText: trimmed,
      explanation:
        'Decoded QR content is not a recognized product barcode or structured food identifier.',
    },
  };
}

function buildNutritionSummary(
  nutriments?: Record<string, unknown>,
): NutritionSummary | null {
  if (!nutriments || typeof nutriments !== 'object') return null;
  const pick = (key: string): number | null => {
    const val = nutriments[key];
    const num = Number(val);
    return val !== undefined && val !== null && Number.isFinite(num)
      ? Math.round(num * 100) / 100
      : null;
  };
  const summary: NutritionSummary = {
    energyKcal: pick('energy-kcal_100g'),
    proteinsG: pick('proteins_100g'),
    carbsG: pick('carbohydrates_100g'),
    sugarsG: pick('sugars_100g'),
    fatG: pick('fat_100g'),
    saltG: pick('salt_100g'),
  };
  const hasAny = Object.values(summary).some((v) => v !== null);
  return hasAny ? summary : null;
}

function cleanAllergens(
  allergensStr?: string,
  allergensTags?: string[],
): string | null {
  if (allergensStr && allergensStr.trim()) {
    return allergensStr
      .split(',')
      .map((s) => s.replace(/^[a-z]{2}:/i, '').trim())
      .filter(Boolean)
      .join(', ');
  }
  if (allergensTags && allergensTags.length > 0) {
    return allergensTags
      .map((s) => s.replace(/^[a-z]{2}:/i, '').trim())
      .filter(Boolean)
      .join(', ');
  }
  return null;
}

async function queryOpenFoodFactsFamily(
  barcode: string,
  gs1Origin: string | null,
  parsedExpiryDate: string | null,
  host: 'world.openfoodfacts.org' | 'world.openproductsfacts.org',
  source: 'Open Food Facts' | 'Open Products Facts',
): Promise<{
  status: 'found' | 'not_found' | 'network_error' | 'api_unavailable';
  product: ExternalProductInfo | null;
  error?: string;
}> {
  const fields = [
    'product_name',
    'product_name_en',
    'generic_name',
    'generic_name_en',
    'abbreviated_product_name',
    'brands',
    'categories',
    'categories_tags',
    'quantity',
    'image_front_url',
    'image_front_small_url',
    'ingredients_text',
    'ingredients_text_en',
    'allergens',
    'allergens_tags',
    'countries',
    'nutriments',
    'nutriscore_grade',
  ].join(',');

  const candidateCodes = [barcode];
  if (/^\d{12}$/.test(barcode)) {
    candidateCodes.push(`0${barcode}`);
  } else if (/^0\d{12}$/.test(barcode)) {
    candidateCodes.push(barcode.slice(1));
  }

  for (const candidate of candidateCodes) {
    const url = `https://${host}/api/v2/product/${encodeURIComponent(candidate)}.json?fields=${fields}`;

    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'FreshGuard-FoodWasteApp/1.0' },
        signal: AbortSignal.timeout(8000),
      });

      if (response.status === 404) {
        continue;
      }
      if (response.status === 429 || response.status >= 500) {
        return {
          status: 'api_unavailable',
          product: null,
          error: `${source} API returned HTTP ${response.status}.`,
        };
      }
      if (!response.ok) {
        return {
          status: 'api_unavailable',
          product: null,
          error: `${source} API error (HTTP ${response.status}).`,
        };
      }

      const json = (await response.json()) as {
        status?: number;
        product?: {
          product_name?: string;
          product_name_en?: string;
          generic_name?: string;
          generic_name_en?: string;
          abbreviated_product_name?: string;
          brands?: string;
          categories?: string;
          categories_tags?: string[];
          quantity?: string;
          image_front_url?: string;
          image_front_small_url?: string;
          ingredients_text?: string;
          ingredients_text_en?: string;
          allergens?: string;
          allergens_tags?: string[];
          countries?: string;
          nutriments?: Record<string, unknown>;
          nutriscore_grade?: string;
        };
      };

      if (json.status === 0 || !json.product) {
        continue;
      }

      const p = json.product;
      const rawName = (
        p.product_name ||
        p.product_name_en ||
        p.generic_name_en ||
        p.generic_name ||
        p.abbreviated_product_name ||
        ''
      ).trim();
      const rawBrands = (p.brands || '').trim();
      const displayName = rawName || rawBrands;
      if (!displayName) {
        continue;
      }

      const category = mapTagsToCategory(p.categories_tags ?? [], displayName);
      const profile = CATEGORY_SHELF_PROFILE[category];
      const { parsedQuantity, parsedUnit } = parseQuantityText(p.quantity);
      const brandLead = rawBrands ? rawBrands.split(',')[0].trim() : '';

      return {
        status: 'found',
        product: {
          barcode,
          name:
            brandLead &&
            rawName &&
            !rawName.toLowerCase().includes(brandLead.toLowerCase())
              ? `${brandLead} ${rawName}`
              : displayName,
          brand: rawBrands || null,
          category,
          rawCategories: p.categories?.trim() || null,
          quantityText: p.quantity?.trim() || null,
          parsedQuantity,
          parsedUnit,
          imageUrl: p.image_front_small_url || p.image_front_url || null,
          ingredientsText:
            (p.ingredients_text_en || p.ingredients_text || '').trim() || null,
          allergens: cleanAllergens(p.allergens, p.allergens_tags),
          countries: p.countries?.trim() || gs1Origin || null,
          nutriscoreGrade: p.nutriscore_grade?.trim().toUpperCase() || null,
          nutritionPer100g: buildNutritionSummary(p.nutriments),
          storageCondition: profile.idealStorage,
          gs1Origin,
          ...computeShelfLifeFields(category, parsedExpiryDate),
          source,
        },
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Network request failed';
      return {
        status: 'network_error',
        product: null,
        error: `Unable to reach ${source} (${msg}). Check your internet connection.`,
      };
    }
  }

  return { status: 'not_found', product: null };
}

async function queryUpcItemDb(
  barcode: string,
  gs1Origin: string | null,
  parsedExpiryDate: string | null,
): Promise<{
  status: 'found' | 'not_found' | 'network_error' | 'api_unavailable';
  product: ExternalProductInfo | null;
  error?: string;
}> {
  const url = `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`;
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'FreshGuard-FoodWasteApp/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (response.status === 404) {
      return { status: 'not_found', product: null };
    }
    if (response.status === 429 || response.status >= 500) {
      return {
        status: 'api_unavailable',
        product: null,
        error: `UPCitemdb API returned HTTP ${response.status}.`,
      };
    }
    if (!response.ok) {
      return { status: 'not_found', product: null };
    }

    const json = (await response.json()) as {
      code?: string;
      items?: Array<{
        title?: string;
        brand?: string;
        category?: string;
        size?: string;
        description?: string;
        images?: string[];
      }>;
    };

    const item = json.items?.[0];
    if (!item || !item.title?.trim()) {
      return { status: 'not_found', product: null };
    }

    const title = item.title.trim();
    const rawBrand = item.brand?.trim() || null;
    const rawCategory = item.category?.trim() || null;
    const category = mapTagsToCategory(
      rawCategory ? [rawCategory] : [],
      title,
    );
    const profile = CATEGORY_SHELF_PROFILE[category];
    const { parsedQuantity, parsedUnit } = parseQuantityText(
      item.size || title,
    );

    return {
      status: 'found',
      product: {
        barcode,
        name:
          rawBrand && !title.toLowerCase().includes(rawBrand.toLowerCase())
            ? `${rawBrand} ${title}`
            : title,
        brand: rawBrand,
        category,
        rawCategories: rawCategory,
        quantityText: item.size?.trim() || null,
        parsedQuantity,
        parsedUnit,
        imageUrl: item.images?.[0] || null,
        ingredientsText: item.description?.trim() || null,
        allergens: null,
        countries: gs1Origin || null,
        nutriscoreGrade: null,
        nutritionPer100g: null,
        storageCondition: profile.idealStorage,
        gs1Origin,
        ...computeShelfLifeFields(category, parsedExpiryDate),
        source: 'UPCitemdb',
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network request failed';
    return {
      status: 'network_error',
      product: null,
      error: `Unable to reach UPCitemdb (${msg}).`,
    };
  }
}

export async function lookupExternalProductInfo(
  rawInput: string,
  options?: { bypassCache?: boolean },
): Promise<ExternalLookupResult> {
  const trimmed = rawInput.trim();
  const analysis = analyzeQrOrCodeInput(trimmed);

  if (analysis.kind === 'qr_structured' && analysis.structuredProduct) {
    return {
      externalProduct: analysis.structuredProduct,
      externalLookupStatus: 'qr_structured',
      externalError: null,
      qrAnalysis: analysis.qrAnalysis ?? null,
      qrText: trimmed,
      gs1Origin: null,
      parsedExpiryDate: analysis.parsedExpiryDate,
      effectiveCode: analysis.structuredProduct.barcode,
    };
  }

  if (analysis.kind === 'qr_url') {
    return {
      externalProduct: null,
      externalLookupStatus: 'qr_url',
      externalError: null,
      qrAnalysis: analysis.qrAnalysis ?? null,
      qrText: trimmed,
      gs1Origin: null,
      parsedExpiryDate: analysis.parsedExpiryDate,
      effectiveCode: trimmed,
    };
  }

  if (analysis.kind === 'qr_unrelated') {
    return {
      externalProduct: null,
      externalLookupStatus: 'qr_unrelated',
      externalError: null,
      qrAnalysis: analysis.qrAnalysis ?? null,
      qrText: trimmed,
      gs1Origin: null,
      parsedExpiryDate: analysis.parsedExpiryDate,
      effectiveCode: trimmed,
    };
  }

  const barcode = analysis.extractedBarcode ?? trimmed;
  const validation = validateBarcodeString(barcode);
  if (!validation.valid) {
    return {
      externalProduct: null,
      externalLookupStatus: 'invalid_barcode',
      externalError: validation.reason ?? 'Invalid barcode format.',
      qrAnalysis: analysis.qrAnalysis ?? null,
      qrText: null,
      gs1Origin: null,
      parsedExpiryDate: analysis.parsedExpiryDate,
      effectiveCode: barcode,
    };
  }

  const gs1Origin = getGs1CountryOrigin(barcode);

  if (!/^\d{6,14}$/.test(barcode)) {
    return {
      externalProduct: null,
      externalLookupStatus: 'not_found',
      externalError: null,
      qrAnalysis: analysis.qrAnalysis ?? null,
      qrText: null,
      gs1Origin: null,
      parsedExpiryDate: analysis.parsedExpiryDate,
      effectiveCode: barcode,
    };
  }

  if (!options?.bypassCache) {
    const cached = lookupCache.get(barcode);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ...cached.value,
        qrAnalysis: analysis.qrAnalysis ?? cached.value.qrAnalysis,
        parsedExpiryDate:
          analysis.parsedExpiryDate ?? cached.value.parsedExpiryDate,
      };
    }
  }

  const existingInflight = inflightRequests.get(barcode);
  if (existingInflight && !options?.bypassCache) {
    return existingInflight;
  }

  const promise = (async (): Promise<ExternalLookupResult> => {
    let resolved = await queryOpenFoodFactsFamily(
      barcode,
      gs1Origin,
      analysis.parsedExpiryDate,
      'world.openfoodfacts.org',
      'Open Food Facts',
    );

    if (resolved.status !== 'found') {
      const upcRes = await queryUpcItemDb(
        barcode,
        gs1Origin,
        analysis.parsedExpiryDate,
      );
      if (upcRes.status === 'found') {
        resolved = upcRes;
      } else if (resolved.status === 'not_found') {
        const opfRes = await queryOpenFoodFactsFamily(
          barcode,
          gs1Origin,
          analysis.parsedExpiryDate,
          'world.openproductsfacts.org',
          'Open Products Facts',
        );
        if (opfRes.status === 'found') {
          resolved = opfRes;
        }
      }
    }

    const result: ExternalLookupResult = {
      externalProduct: resolved.product,
      externalLookupStatus: resolved.status,
      externalError: resolved.error ?? null,
      qrAnalysis: analysis.qrAnalysis ?? null,
      qrText: null,
      gs1Origin,
      parsedExpiryDate: analysis.parsedExpiryDate,
      effectiveCode: barcode,
    };

    if (resolved.status === 'found' || resolved.status === 'not_found') {
      lookupCache.set(barcode, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value: result,
      });
    }

    return result;
  })().finally(() => {
    inflightRequests.delete(barcode);
  });

  inflightRequests.set(barcode, promise);
  return promise;
}
