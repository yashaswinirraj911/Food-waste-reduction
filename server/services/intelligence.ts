import {
  FOOD_CATEGORIES,
  enrichProductsWithMeta,
  toIsoDate,
} from '../../shared/domain.js';
import type {
  AnalyticsReport,
  ConsumptionRecord,
  ExpiryTrendBucket,
  FoodCategory,
  MonthlyMetric,
  NotificationItem,
  Product,
  ProductWithMeta,
  RecommendationBundle,
  UserSettings,
  WasteCategoryInsight,
} from '../../shared/types.js';
import type { StorageRepository } from '../db/repository.js';

export async function syncNotificationsForInventory(
  repo: StorageRepository,
  products: Product[],
  history: ConsumptionRecord[],
  settings: UserSettings,
): Promise<NotificationItem[]> {
  const enriched = enrichProductsWithMeta(products, settings);
  const existing = await repo.listNotifications();
  const existingReadMap = new Map(existing.map((n) => [n.id, n.isRead]));
  const today = toIsoDate();
  const nowIso = new Date().toISOString();

  const generated: NotificationItem[] = [];

  for (const item of enriched) {
    if (item.daysRemaining < 0) {
      const id = `notif-expired-${item.id}-${item.expiryDate}`;
      generated.push({
        id,
        type: 'expired',
        severity: 'critical',
        titleKey: 'notif.expired.title',
        messageKey: 'notif.expired.message',
        params: {
          name: item.name,
          days: Math.abs(item.daysRemaining),
        },
        productId: item.id,
        isRead: existingReadMap.get(id) ?? false,
        createdAt: nowIso,
      });
    } else if (item.daysRemaining === 0) {
      const id = `notif-today-${item.id}-${today}`;
      generated.push({
        id,
        type: 'expiring_today',
        severity: 'critical',
        titleKey: 'notif.expiringToday.title',
        messageKey: 'notif.expiringToday.message',
        params: { name: item.name },
        productId: item.id,
        isRead: existingReadMap.get(id) ?? false,
        createdAt: nowIso,
      });
    } else if (item.daysRemaining <= settings.expiringSoonDays) {
      const id = `notif-soon-${item.id}-${item.expiryDate}`;
      generated.push({
        id,
        type: 'expiring_soon',
        severity: item.daysRemaining <= settings.nearExpiryDays ? 'warning' : 'info',
        titleKey: 'notif.expiringSoon.title',
        messageKey: 'notif.expiringSoon.message',
        params: {
          name: item.name,
          days: item.daysRemaining,
        },
        productId: item.id,
        isRead: existingReadMap.get(id) ?? false,
        createdAt: nowIso,
      });
    }

    if (item.quantity > 0 && item.quantity <= settings.lowStockThreshold && item.unit === 'pcs') {
      const id = `notif-low-${item.id}`;
      generated.push({
        id,
        type: 'low_inventory',
        severity: 'info',
        titleKey: 'notif.lowInventory.title',
        messageKey: 'notif.lowInventory.message',
        params: {
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
        },
        productId: item.id,
        isRead: existingReadMap.get(id) ?? false,
        createdAt: nowIso,
      });
    } else if (item.quantity > 0 && item.quantity <= 1 && item.unit !== 'pcs') {
      const id = `notif-low-${item.id}`;
      generated.push({
        id,
        type: 'low_inventory',
        severity: 'info',
        titleKey: 'notif.lowInventory.title',
        messageKey: 'notif.lowInventory.message',
        params: {
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
        },
        productId: item.id,
        isRead: existingReadMap.get(id) ?? false,
        createdAt: nowIso,
      });
    }
  }

  // Waste trend alert if wasted value in recent records is high
  const wastedRecords = history.filter((h) => h.actionType === 'wasted');
  const totalWastedValue = wastedRecords.reduce((acc, r) => acc + r.valueInr, 0);
  if (totalWastedValue > 0) {
    const id = `notif-waste-trend-${today.slice(0, 7)}`;
    generated.push({
      id,
      type: 'waste_trend',
      severity: totalWastedValue >= 300 ? 'warning' : 'info',
      titleKey: 'notif.wasteTrend.title',
      messageKey: 'notif.wasteTrend.message',
      params: {
        count: wastedRecords.length,
        amount: Math.round(totalWastedValue),
      },
      productId: null,
      isRead: existingReadMap.get(id) ?? false,
      createdAt: nowIso,
    });
  }

  if (generated.length > 0) {
    await repo.upsertNotifications(generated);
  }

  return repo.listNotifications();
}

export function buildAnalyticsReport(
  products: Product[],
  history: ConsumptionRecord[],
  settings: UserSettings,
  startDate?: string,
  endDate?: string,
): AnalyticsReport {
  const enriched = enrichProductsWithMeta(products, settings);
  const now = new Date();
  const defaultStart = toIsoDate(
    new Date(now.getFullYear(), now.getMonth() - 5, 1),
  );
  const defaultEnd = toIsoDate(now);
  const effectiveStart = startDate || defaultStart;
  const effectiveEnd = endDate || defaultEnd;

  const filteredHistory = history.filter(
    (h) => h.eventDate >= effectiveStart && h.eventDate <= effectiveEnd,
  );

  const freshCount = enriched.filter((p) => p.expiryStatus === 'Fresh').length;
  const expiringSoonCount = enriched.filter(
    (p) => p.expiryStatus === 'Expiring Soon',
  ).length;
  const nearExpiryCount = enriched.filter(
    (p) => p.expiryStatus === 'Near Expiry',
  ).length;
  const expiredCount = enriched.filter(
    (p) => p.expiryStatus === 'Expired',
  ).length;

  const inventoryValueInr = enriched.reduce(
    (sum, p) => sum + p.purchasePrice,
    0,
  );

  let totalPurchasedCount = 0;
  let totalPurchasedValueInr = 0;
  let totalConsumedCount = 0;
  let totalConsumedValueInr = 0;
  let totalWastedCount = 0;
  let totalWastedQuantity = 0;
  let totalWastedValueInr = 0;

  const monthlyMap = new Map<string, MonthlyMetric>();
  const yearlyMap = new Map<
    string,
    {
      year: string;
      purchasedValueInr: number;
      consumedValueInr: number;
      wastedValueInr: number;
      moneySavedInr: number;
    }
  >();

  const ensureMonth = (monthKey: string): MonthlyMetric => {
    let entry = monthlyMap.get(monthKey);
    if (!entry) {
      entry = {
        month: monthKey,
        purchasedValueInr: 0,
        consumedValueInr: 0,
        wastedValueInr: 0,
        moneySavedInr: 0,
        purchasedCount: 0,
        consumedCount: 0,
        wastedCount: 0,
      };
      monthlyMap.set(monthKey, entry);
    }
    return entry;
  };

  for (const record of filteredHistory) {
    const monthKey = record.eventDate.slice(0, 7);
    const yearKey = record.eventDate.slice(0, 4);
    const mEntry = ensureMonth(monthKey);

    let yEntry = yearlyMap.get(yearKey);
    if (!yEntry) {
      yEntry = {
        year: yearKey,
        purchasedValueInr: 0,
        consumedValueInr: 0,
        wastedValueInr: 0,
        moneySavedInr: 0,
      };
      yearlyMap.set(yearKey, yEntry);
    }

    if (record.actionType === 'purchased') {
      totalPurchasedCount += 1;
      totalPurchasedValueInr += record.valueInr;
      mEntry.purchasedCount += 1;
      mEntry.purchasedValueInr += record.valueInr;
      yEntry.purchasedValueInr += record.valueInr;
    } else if (record.actionType === 'consumed') {
      totalConsumedCount += 1;
      totalConsumedValueInr += record.valueInr;
      mEntry.consumedCount += 1;
      mEntry.consumedValueInr += record.valueInr;
      mEntry.moneySavedInr += record.valueInr;
      yEntry.consumedValueInr += record.valueInr;
      yEntry.moneySavedInr += record.valueInr;
    } else if (record.actionType === 'wasted') {
      totalWastedCount += 1;
      totalWastedQuantity += record.quantity;
      totalWastedValueInr += record.valueInr;
      mEntry.wastedCount += 1;
      mEntry.wastedValueInr += record.valueInr;
      yEntry.wastedValueInr += record.valueInr;
    }
  }

  // Include active expired inventory value in financial loss awareness if not already logged as wasted
  const activeExpiredLoss = enriched
    .filter((p) => p.expiryStatus === 'Expired')
    .reduce((sum, p) => sum + p.purchasePrice, 0);

  const combinedWastedValue = totalWastedValueInr + activeExpiredLoss;
  const totalEvaluated = totalConsumedValueInr + combinedWastedValue;
  const wasteReductionRatePct =
    totalEvaluated > 0
      ? Math.round((totalConsumedValueInr / totalEvaluated) * 100)
      : 100;

  const monthlyMetrics = Array.from(monthlyMap.values()).sort((a, b) =>
    a.month.localeCompare(b.month),
  );
  const yearlySummary = Array.from(yearlyMap.values()).sort((a, b) =>
    a.year.localeCompare(b.year),
  );

  // Expiry trend buckets
  const expiryTrends: ExpiryTrendBucket[] = [
    {
      bucketKey: 'expired',
      count: enriched.filter((p) => p.daysRemaining < 0).length,
      valueInr: enriched
        .filter((p) => p.daysRemaining < 0)
        .reduce((s, p) => s + p.purchasePrice, 0),
    },
    {
      bucketKey: 'days0to2',
      count: enriched.filter((p) => p.daysRemaining >= 0 && p.daysRemaining <= 2)
        .length,
      valueInr: enriched
        .filter((p) => p.daysRemaining >= 0 && p.daysRemaining <= 2)
        .reduce((s, p) => s + p.purchasePrice, 0),
    },
    {
      bucketKey: 'days3to5',
      count: enriched.filter((p) => p.daysRemaining >= 3 && p.daysRemaining <= 5)
        .length,
      valueInr: enriched
        .filter((p) => p.daysRemaining >= 3 && p.daysRemaining <= 5)
        .reduce((s, p) => s + p.purchasePrice, 0),
    },
    {
      bucketKey: 'days6to14',
      count: enriched.filter(
        (p) => p.daysRemaining >= 6 && p.daysRemaining <= 14,
      ).length,
      valueInr: enriched
        .filter((p) => p.daysRemaining >= 6 && p.daysRemaining <= 14)
        .reduce((s, p) => s + p.purchasePrice, 0),
    },
    {
      bucketKey: 'days15plus',
      count: enriched.filter((p) => p.daysRemaining >= 15).length,
      valueInr: enriched
        .filter((p) => p.daysRemaining >= 15)
        .reduce((s, p) => s + p.purchasePrice, 0),
    },
  ];

  const categoryDistribution = FOOD_CATEGORIES.map((cat) => {
    const items = enriched.filter((p) => p.category === cat);
    const wastedValue = filteredHistory
      .filter((h) => h.category === cat && h.actionType === 'wasted')
      .reduce((s, h) => s + h.valueInr, 0);
    return {
      category: cat,
      count: items.length,
      totalQuantity: items.reduce((s, p) => s + p.quantity, 0),
      valueInr: items.reduce((s, p) => s + p.purchasePrice, 0),
      wastedValueInr: wastedValue,
    };
  });

  return {
    filters: {
      startDate: effectiveStart,
      endDate: effectiveEnd,
    },
    summary: {
      totalProductsInInventory: enriched.length,
      freshCount,
      expiringSoonCount,
      nearExpiryCount,
      expiredCount,
      totalPurchasedCount,
      totalPurchasedValueInr,
      totalConsumedCount,
      totalConsumedValueInr,
      totalWastedCount: totalWastedCount + expiredCount,
      totalWastedQuantity,
      totalWastedValueInr: combinedWastedValue,
      estimatedMoneySavedInr: totalConsumedValueInr,
      wasteReductionRatePct,
      inventoryValueInr,
    },
    monthlyMetrics,
    expiryTrends,
    categoryDistribution,
    yearlySummary,
  };
}

interface RecipeRule {
  id: string;
  titleKey: string;
  descriptionKey: string;
  prepMinutes: number;
  keywords: string[];
  categories: FoodCategory[];
  tags: string[];
}

const RECIPE_CATALOG: RecipeRule[] = [
  {
    id: 'rec-palak-paneer',
    titleKey: 'rec.recipe.palakPaneer.title',
    descriptionKey: 'rec.recipe.palakPaneer.desc',
    prepMinutes: 25,
    keywords: ['paneer', 'spinach', 'palak', 'tomato', 'garlic'],
    categories: ['Dairy products', 'Vegetables'],
    tags: ['High Protein', 'Quick Curry'],
  },
  {
    id: 'rec-bread-upma',
    titleKey: 'rec.recipe.breadUpma.title',
    descriptionKey: 'rec.recipe.breadUpma.desc',
    prepMinutes: 15,
    keywords: ['bread', 'tomato', 'onion', 'toast', 'loaf'],
    categories: ['Bakery products', 'Vegetables'],
    tags: ['Zero-Waste Breakfast', '15 Min'],
  },
  {
    id: 'rec-banana-smoothie',
    titleKey: 'rec.recipe.bananaSmoothie.title',
    descriptionKey: 'rec.recipe.bananaSmoothie.desc',
    prepMinutes: 5,
    keywords: ['banana', 'milk', 'curd', 'yogurt', 'juice', 'mango'],
    categories: ['Fruits', 'Dairy products', 'Beverages'],
    tags: ['No Cook', '5 Min'],
  },
  {
    id: 'rec-veg-pulao',
    titleKey: 'rec.recipe.vegPulao.title',
    descriptionKey: 'rec.recipe.vegPulao.desc',
    prepMinutes: 30,
    keywords: ['rice', 'tomato', 'spinach', 'capsicum', 'beans', 'carrot'],
    categories: ['Packaged foods', 'Vegetables'],
    tags: ['One-Pot Meal', 'Batch Friendly'],
  },
  {
    id: 'rec-homemade-paneer',
    titleKey: 'rec.recipe.milkPaneer.title',
    descriptionKey: 'rec.recipe.milkPaneer.desc',
    prepMinutes: 20,
    keywords: ['milk'],
    categories: ['Dairy products'],
    tags: ['Dairy Rescue', 'Shelf-Life Extender'],
  },
];

export function buildRecommendations(
  products: Product[],
  history: ConsumptionRecord[],
  settings: UserSettings,
): RecommendationBundle {
  const enriched: ProductWithMeta[] = enrichProductsWithMeta(products, settings);

  // Consume-first queue: non-expired items sorted by priority
  const consumeFirst = enriched
    .filter((p) => p.daysRemaining >= 0)
    .sort(
      (a, b) =>
        a.prediction.consumeFirstPriority - b.prediction.consumeFirstPriority,
    )
    .slice(0, 6);

  // Dynamic recipe matching using available non-expired products (prioritizing expiring items)
  const activeItems = enriched.filter((p) => p.daysRemaining >= 0);
  const recipes = RECIPE_CATALOG.map((rule) => {
    const matched = activeItems.filter((item) => {
      const nameLower = item.name.toLowerCase();
      const kwMatch = rule.keywords.some((kw) => nameLower.includes(kw));
      const catMatch = rule.categories.includes(item.category);
      return kwMatch || (catMatch && item.daysRemaining <= 5);
    });

    return {
      id: rule.id,
      titleKey: rule.titleKey,
      descriptionKey: rule.descriptionKey,
      prepMinutes: rule.prepMinutes,
      matchedProducts: matched
        .sort((a, b) => a.daysRemaining - b.daysRemaining)
        .slice(0, 4)
        .map((m) => ({
          id: m.id,
          name: m.name,
          category: m.category,
          daysRemaining: m.daysRemaining,
        })),
      tags: rule.tags,
    };
  })
    .filter((r) => r.matchedProducts.length > 0)
    .sort((a, b) => b.matchedProducts.length - a.matchedProducts.length);

  // Frequently wasted categories from real history + active expired items
  const wasteMap = new Map<FoodCategory, WasteCategoryInsight>();
  for (const h of history) {
    if (h.actionType !== 'wasted') continue;
    const prev = wasteMap.get(h.category) ?? {
      category: h.category,
      wastedCount: 0,
      wastedQuantity: 0,
      wastedValueInr: 0,
      suggestionKey: `rec.catTip.${h.category}`,
    };
    prev.wastedCount += 1;
    prev.wastedQuantity += h.quantity;
    prev.wastedValueInr += h.valueInr;
    wasteMap.set(h.category, prev);
  }
  for (const p of enriched) {
    if (p.expiryStatus !== 'Expired') continue;
    const prev = wasteMap.get(p.category) ?? {
      category: p.category,
      wastedCount: 0,
      wastedQuantity: 0,
      wastedValueInr: 0,
      suggestionKey: `rec.catTip.${p.category}`,
    };
    prev.wastedCount += 1;
    prev.wastedQuantity += p.quantity;
    prev.wastedValueInr += p.purchasePrice;
    wasteMap.set(p.category, prev);
  }

  const frequentlyWastedCategories = Array.from(wasteMap.values()).sort(
    (a, b) => b.wastedValueInr - a.wastedValueInr,
  );

  // Leftover food tips grounded in active items
  const urgentNames = consumeFirst.slice(0, 3).map((p) => p.name);
  const leftoverTips = [
    {
      id: 'leftover-fifo',
      titleKey: 'rec.leftover.fifo.title',
      detailKey: 'rec.leftover.fifo.desc',
      applicableProducts: urgentNames,
    },
    {
      id: 'leftover-freeze',
      titleKey: 'rec.leftover.freeze.title',
      detailKey: 'rec.leftover.freeze.desc',
      applicableProducts: activeItems
        .filter(
          (p) =>
            p.storageCondition !== 'frozen' &&
            (p.category === 'Bakery products' ||
              p.category === 'Meat and seafood' ||
              p.category === 'Fruits'),
        )
        .map((p) => p.name)
        .slice(0, 3),
    },
    {
      id: 'leftover-prep',
      titleKey: 'rec.leftover.prep.title',
      detailKey: 'rec.leftover.prep.desc',
      applicableProducts: activeItems
        .filter((p) => p.category === 'Vegetables')
        .map((p) => p.name)
        .slice(0, 3),
    },
  ];

  const suboptimalCount = enriched.filter(
    (p) => p.prediction.storageSuitability === 'suboptimal',
  ).length;

  const reductionTips: RecommendationBundle['reductionTips'] = [
    {
      id: 'tip-consume-first',
      titleKey: 'rec.tip.consumeFirst.title',
      detailKey: 'rec.tip.consumeFirst.desc',
      priority: consumeFirst.some((p) => p.daysRemaining <= 2)
        ? 'high'
        : 'medium',
    },
    {
      id: 'tip-storage-audit',
      titleKey: 'rec.tip.storageAudit.title',
      detailKey: 'rec.tip.storageAudit.desc',
      priority: suboptimalCount > 0 ? 'high' : 'low',
    },
    {
      id: 'tip-smaller-batches',
      titleKey: 'rec.tip.smallerBatches.title',
      detailKey: 'rec.tip.smallerBatches.desc',
      priority: frequentlyWastedCategories.length > 0 ? 'medium' : 'low',
    },
  ];

  return {
    consumeFirst,
    recipes,
    leftoverTips,
    frequentlyWastedCategories,
    reductionTips,
  };
}
