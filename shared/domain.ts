import type {
  ExpiryStatus,
  FoodCategory,
  PredictedFreshnessLevel,
  PredictionFactor,
  PredictionResult,
  Product,
  ProductWithMeta,
  StorageCondition,
  UserSettings,
} from './types.js';

export const FOOD_CATEGORIES: readonly FoodCategory[] = [
  'Fruits',
  'Vegetables',
  'Dairy products',
  'Meat and seafood',
  'Bakery products',
  'Packaged foods',
  'Beverages',
  'Other groceries',
] as const;

export const STORAGE_CONDITIONS: readonly StorageCondition[] = [
  'refrigerated',
  'pantry',
  'frozen',
] as const;

export const CATEGORY_SHELF_PROFILE: Record<
  FoodCategory,
  {
    perishabilityWeight: number; // higher = faster spoilage once close to expiry
    idealStorage: StorageCondition;
    acceptableStorage: StorageCondition[];
    typicalDays: number;
  }
> = {
  'Meat and seafood': {
    perishabilityWeight: 1.35,
    idealStorage: 'refrigerated',
    acceptableStorage: ['refrigerated', 'frozen'],
    typicalDays: 4,
  },
  'Dairy products': {
    perishabilityWeight: 1.25,
    idealStorage: 'refrigerated',
    acceptableStorage: ['refrigerated', 'frozen'],
    typicalDays: 8,
  },
  'Bakery products': {
    perishabilityWeight: 1.2,
    idealStorage: 'pantry',
    acceptableStorage: ['pantry', 'refrigerated', 'frozen'],
    typicalDays: 5,
  },
  Vegetables: {
    perishabilityWeight: 1.15,
    idealStorage: 'refrigerated',
    acceptableStorage: ['refrigerated', 'pantry'],
    typicalDays: 7,
  },
  Fruits: {
    perishabilityWeight: 1.15,
    idealStorage: 'refrigerated',
    acceptableStorage: ['refrigerated', 'pantry'],
    typicalDays: 7,
  },
  Beverages: {
    perishabilityWeight: 0.85,
    idealStorage: 'refrigerated',
    acceptableStorage: ['refrigerated', 'pantry'],
    typicalDays: 60,
  },
  'Packaged foods': {
    perishabilityWeight: 0.75,
    idealStorage: 'pantry',
    acceptableStorage: ['pantry', 'refrigerated'],
    typicalDays: 120,
  },
  'Other groceries': {
    perishabilityWeight: 0.9,
    idealStorage: 'pantry',
    acceptableStorage: ['pantry', 'refrigerated', 'frozen'],
    typicalDays: 45,
  },
};

const STORAGE_MODIFIER_DAYS: Record<StorageCondition, number> = {
  frozen: 14,
  refrigerated: 0,
  pantry: -1,
};

export function toIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function calculateDaysRemaining(
  expiryDate: string,
  referenceDateStr: string = toIsoDate(),
): number {
  const exp = parseLocalDate(expiryDate);
  const ref = parseLocalDate(referenceDateStr);
  const diffMs = exp.getTime() - ref.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function calculateExpiryStatus(
  expiryDate: string,
  settings?: Pick<UserSettings, 'expiringSoonDays' | 'nearExpiryDays'>,
  referenceDateStr: string = toIsoDate(),
): ExpiryStatus {
  const days = calculateDaysRemaining(expiryDate, referenceDateStr);
  const nearThreshold = settings?.nearExpiryDays ?? 2;
  const soonThreshold = settings?.expiringSoonDays ?? 5;

  if (days < 0) return 'Expired';
  if (days <= nearThreshold) return 'Near Expiry';
  if (days <= soonThreshold) return 'Expiring Soon';
  return 'Fresh';
}

/**
 * Feature vector shape designed for future ML model integration (e.g., gradient boosting / survival model).
 */
export interface FreshnessFeatureVector {
  category: FoodCategory;
  storageCondition: StorageCondition;
  daysSincePurchase: number;
  daysUntilExpiry: number;
  totalShelfWindowDays: number;
  elapsedShelfRatio: number;
  perishabilityWeight: number;
  isSuboptimalStorage: boolean;
}

export function extractFreshnessFeatures(
  product: Product,
  referenceDateStr: string = toIsoDate(),
): FreshnessFeatureVector {
  const profile = CATEGORY_SHELF_PROFILE[product.category];
  const purchase = parseLocalDate(product.purchaseDate);
  const expiry = parseLocalDate(product.expiryDate);
  const ref = parseLocalDate(referenceDateStr);

  const daysSincePurchase = Math.max(
    0,
    Math.round((ref.getTime() - purchase.getTime()) / (1000 * 60 * 60 * 24)),
  );
  const daysUntilExpiry = Math.round(
    (expiry.getTime() - ref.getTime()) / (1000 * 60 * 60 * 24),
  );
  const totalShelfWindowDays = Math.max(
    1,
    Math.round((expiry.getTime() - purchase.getTime()) / (1000 * 60 * 60 * 24)),
  );
  const elapsedShelfRatio = Math.min(
    1.5,
    Math.max(0, daysSincePurchase / totalShelfWindowDays),
  );

  const isSuboptimalStorage =
    !profile.acceptableStorage.includes(product.storageCondition);

  return {
    category: product.category,
    storageCondition: product.storageCondition,
    daysSincePurchase,
    daysUntilExpiry,
    totalShelfWindowDays,
    elapsedShelfRatio,
    perishabilityWeight: profile.perishabilityWeight,
    isSuboptimalStorage,
  };
}

export function predictProductFreshness(
  product: Product,
  referenceDateStr: string = toIsoDate(),
): PredictionResult {
  const features = extractFreshnessFeatures(product, referenceDateStr);
  const profile = CATEGORY_SHELF_PROFILE[product.category];
  const factors: PredictionFactor[] = [];

  const storageSuitability: PredictionResult['storageSuitability'] =
    product.storageCondition === profile.idealStorage
      ? 'optimal'
      : profile.acceptableStorage.includes(product.storageCondition)
        ? 'acceptable'
        : 'suboptimal';

  // Storage impact: suboptimal storage reduces effective days; frozen extends non-expired life cautiously
  let storageAdjustment = 0;
  if (storageSuitability === 'suboptimal') {
    storageAdjustment = -2;
    factors.push({
      factorKey: 'pred.factor.suboptimalStorage',
      impact: 'warning',
      detailKey: 'pred.detail.suboptimalStorage',
      params: {
        current: product.storageCondition,
        ideal: profile.idealStorage,
      },
    });
  } else if (product.storageCondition === 'frozen' && features.daysUntilExpiry >= 0) {
    storageAdjustment = STORAGE_MODIFIER_DAYS.frozen;
    factors.push({
      factorKey: 'pred.factor.frozenExtension',
      impact: 'positive',
      detailKey: 'pred.detail.frozenExtension',
      params: { bonusDays: STORAGE_MODIFIER_DAYS.frozen },
    });
  } else {
    factors.push({
      factorKey: 'pred.factor.goodStorage',
      impact: 'positive',
      detailKey: 'pred.detail.goodStorage',
      params: { storage: product.storageCondition },
    });
  }

  const effectiveDaysRemaining = features.daysUntilExpiry + storageAdjustment;

  // Explainable heuristic score (0 - 100)
  let score = 100;
  if (features.daysUntilExpiry < 0) {
    score = 0;
  } else {
    const remainingRatio = Math.min(
      1,
      Math.max(0, effectiveDaysRemaining / Math.max(features.totalShelfWindowDays, profile.typicalDays)),
    );
    const expiryPenalty =
      features.daysUntilExpiry === 0
        ? 72
        : features.daysUntilExpiry <= 2
          ? 52
          : features.daysUntilExpiry <= 5
            ? 28
            : 0;
    const perishabilityPenalty = Math.round(
      (1 - remainingRatio) * 35 * profile.perishabilityWeight,
    );
    const suboptimalPenalty = storageSuitability === 'suboptimal' ? 18 : 0;

    score = Math.max(
      5,
      Math.min(100, Math.round(100 - expiryPenalty - perishabilityPenalty - suboptimalPenalty)),
    );
  }

  // Factor: expiry window
  if (features.daysUntilExpiry < 0) {
    factors.push({
      factorKey: 'pred.factor.pastExpiry',
      impact: 'critical',
      detailKey: 'pred.detail.pastExpiry',
      params: { days: Math.abs(features.daysUntilExpiry) },
    });
  } else if (features.daysUntilExpiry <= 2) {
    factors.push({
      factorKey: 'pred.factor.imminentExpiry',
      impact: 'critical',
      detailKey: 'pred.detail.imminentExpiry',
      params: { days: features.daysUntilExpiry },
    });
  } else if (features.daysUntilExpiry <= 5) {
    factors.push({
      factorKey: 'pred.factor.approachingExpiry',
      impact: 'warning',
      detailKey: 'pred.detail.approachingExpiry',
      params: { days: features.daysUntilExpiry },
    });
  } else {
    factors.push({
      factorKey: 'pred.factor.safeWindow',
      impact: 'positive',
      detailKey: 'pred.detail.safeWindow',
      params: { days: features.daysUntilExpiry },
    });
  }

  // Factor: category perishability
  factors.push({
    factorKey: 'pred.factor.categoryProfile',
    impact: profile.perishabilityWeight > 1.1 ? 'warning' : 'neutral',
    detailKey: 'pred.detail.categoryProfile',
    params: {
      category: product.category,
      elapsedPct: Math.min(100, Math.round(features.elapsedShelfRatio * 100)),
    },
  });

  let predictedFreshness: PredictedFreshnessLevel;
  let riskLevel: PredictionResult['riskLevel'];
  let recommendedActionKey: string;

  if (features.daysUntilExpiry < 0) {
    predictedFreshness = 'Expired / Unsafe';
    riskLevel = 'critical';
    recommendedActionKey = 'pred.action.discardExpired';
  } else if (score <= 35 || features.daysUntilExpiry <= 1) {
    predictedFreshness = 'High Spoilage Risk';
    riskLevel = 'critical';
    recommendedActionKey = 'pred.action.consumeToday';
  } else if (score <= 60 || features.daysUntilExpiry <= 4) {
    predictedFreshness = 'Declining Freshness';
    riskLevel = 'high';
    recommendedActionKey = 'pred.action.prioritizeMeal';
  } else if (score <= 80) {
    predictedFreshness = 'Good Condition';
    riskLevel = 'medium';
    recommendedActionKey =
      storageSuitability === 'suboptimal'
        ? 'pred.action.moveStorage'
        : 'pred.action.monitor';
  } else {
    predictedFreshness = 'Optimal Freshness';
    riskLevel = 'low';
    recommendedActionKey = 'pred.action.keepStored';
  }

  const earlyWarning =
    features.daysUntilExpiry >= 0 &&
    (features.daysUntilExpiry <= 5 ||
      storageSuitability === 'suboptimal' ||
      score < 65);

  return {
    productId: product.id,
    freshnessScore: score,
    predictedFreshness,
    riskLevel,
    consumeFirstPriority: 0, // populated when ranking inventory list
    earlyWarning,
    recommendedActionKey,
    storageSuitability,
    effectiveDaysRemaining,
    factors,
    modelInfo: {
      engine: 'rule-based-heuristic-v1',
      mlReadySchemaVersion: '1.0',
      disclaimerKey: 'pred.disclaimer',
    },
  };
}

export function enrichProductsWithMeta(
  products: Product[],
  settings?: Pick<UserSettings, 'expiringSoonDays' | 'nearExpiryDays'>,
  referenceDateStr: string = toIsoDate(),
): ProductWithMeta[] {
  const enriched: ProductWithMeta[] = products.map((product) => {
    const daysRemaining = calculateDaysRemaining(
      product.expiryDate,
      referenceDateStr,
    );
    const expiryStatus = calculateExpiryStatus(
      product.expiryDate,
      settings,
      referenceDateStr,
    );
    const prediction = predictProductFreshness(product, referenceDateStr);
    return {
      ...product,
      daysRemaining,
      expiryStatus,
      prediction,
    };
  });

  // Rank non-expired items for "Consume First" priority (lowest effective days + lowest freshness score first)
  const priorityCandidates = enriched
    .filter((p) => p.daysRemaining >= 0)
    .sort((a, b) => {
      if (a.daysRemaining !== b.daysRemaining) {
        return a.daysRemaining - b.daysRemaining;
      }
      return a.prediction.freshnessScore - b.prediction.freshnessScore;
    });

  const priorityMap = new Map<string, number>();
  priorityCandidates.forEach((item, index) => {
    priorityMap.set(item.id, index + 1);
  });

  return enriched.map((item) => ({
    ...item,
    prediction: {
      ...item.prediction,
      consumeFirstPriority: priorityMap.get(item.id) ?? 9999,
    },
  }));
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return inrFormatter.format(safe);
}

export function formatIndianNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(safe);
}
