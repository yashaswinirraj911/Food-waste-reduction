export type Language = 'en' | 'ta' | 'te' | 'kn' | 'ml' | 'hi';

export type FoodCategory =
  | 'Fruits'
  | 'Vegetables'
  | 'Dairy products'
  | 'Meat and seafood'
  | 'Bakery products'
  | 'Packaged foods'
  | 'Beverages'
  | 'Other groceries';

export type StorageCondition = 'pantry' | 'refrigerated' | 'frozen';

export type ExpiryStatus = 'Fresh' | 'Expiring Soon' | 'Near Expiry' | 'Expired';

export type OrganizationType =
  | 'household'
  | 'grocery'
  | 'supermarket'
  | 'restaurant'
  | 'food_business';

export interface Product {
  id: string;
  name: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  purchaseDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  purchasePrice: number; // INR
  barcode?: string | null;
  storageCondition: StorageCondition;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductInput {
  name: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  purchaseDate: string;
  expiryDate: string;
  purchasePrice: number;
  barcode?: string | null;
  storageCondition: StorageCondition;
  notes?: string | null;
}

export interface ProductWithMeta extends Product {
  daysRemaining: number;
  expiryStatus: ExpiryStatus;
  prediction: PredictionResult;
}

export type ConsumptionActionType = 'consumed' | 'wasted' | 'purchased';

export interface ConsumptionRecord {
  id: string;
  productId: string | null;
  productName: string;
  category: FoodCategory;
  actionType: ConsumptionActionType;
  quantity: number;
  unit: string;
  valueInr: number;
  eventDate: string; // YYYY-MM-DD
  notes?: string | null;
  createdAt: string;
}

export type NotificationType =
  | 'expiring_today'
  | 'expiring_soon'
  | 'expired'
  | 'low_inventory'
  | 'waste_trend';

export type NotificationSeverity = 'info' | 'warning' | 'critical';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  severity: NotificationSeverity;
  titleKey: string;
  messageKey: string;
  params: Record<string, string | number>;
  productId?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface UserSettings {
  id: string;
  language: Language;
  organizationName: string;
  organizationType: OrganizationType;
  lowStockThreshold: number;
  expiringSoonDays: number;
  nearExpiryDays: number;
  updatedAt: string;
}

export type PredictedFreshnessLevel =
  | 'Optimal Freshness'
  | 'Good Condition'
  | 'Declining Freshness'
  | 'High Spoilage Risk'
  | 'Expired / Unsafe';

export interface PredictionFactor {
  factorKey: string;
  impact: 'positive' | 'neutral' | 'warning' | 'critical';
  detailKey: string;
  params: Record<string, string | number>;
}

export interface PredictionResult {
  productId: string;
  freshnessScore: number; // 0-100 heuristic score
  predictedFreshness: PredictedFreshnessLevel;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  consumeFirstPriority: number; // 1 = most urgent non-expired item
  earlyWarning: boolean;
  recommendedActionKey: string;
  storageSuitability: 'optimal' | 'acceptable' | 'suboptimal';
  effectiveDaysRemaining: number;
  factors: PredictionFactor[];
  modelInfo: {
    engine: 'rule-based-heuristic-v1';
    mlReadySchemaVersion: '1.0';
    disclaimerKey: string;
  };
}

export interface RecipeSuggestion {
  id: string;
  titleKey: string;
  descriptionKey: string;
  prepMinutes: number;
  matchedProducts: Array<{
    id: string;
    name: string;
    category: FoodCategory;
    daysRemaining: number;
  }>;
  tags: string[];
}

export interface WasteCategoryInsight {
  category: FoodCategory;
  wastedCount: number;
  wastedQuantity: number;
  wastedValueInr: number;
  suggestionKey: string;
}

export interface RecommendationBundle {
  consumeFirst: ProductWithMeta[];
  recipes: RecipeSuggestion[];
  leftoverTips: Array<{
    id: string;
    titleKey: string;
    detailKey: string;
    applicableProducts: string[];
  }>;
  frequentlyWastedCategories: WasteCategoryInsight[];
  reductionTips: Array<{
    id: string;
    titleKey: string;
    detailKey: string;
    priority: 'high' | 'medium' | 'low';
  }>;
}

export interface MonthlyMetric {
  month: string; // YYYY-MM
  purchasedValueInr: number;
  consumedValueInr: number;
  wastedValueInr: number;
  moneySavedInr: number;
  purchasedCount: number;
  consumedCount: number;
  wastedCount: number;
}

export interface ExpiryTrendBucket {
  bucketKey: string;
  count: number;
  valueInr: number;
}

export interface CategoryDistributionItem {
  category: FoodCategory;
  count: number;
  totalQuantity: number;
  valueInr: number;
  wastedValueInr: number;
}

export interface AnalyticsReport {
  filters: {
    startDate: string;
    endDate: string;
  };
  summary: {
    totalProductsInInventory: number;
    freshCount: number;
    expiringSoonCount: number;
    nearExpiryCount: number;
    expiredCount: number;
    totalPurchasedCount: number;
    totalPurchasedValueInr: number;
    totalConsumedCount: number;
    totalConsumedValueInr: number;
    totalWastedCount: number;
    totalWastedQuantity: number;
    totalWastedValueInr: number;
    estimatedMoneySavedInr: number;
    wasteReductionRatePct: number;
    inventoryValueInr: number;
  };
  monthlyMetrics: MonthlyMetric[];
  expiryTrends: ExpiryTrendBucket[];
  categoryDistribution: CategoryDistributionItem[];
  yearlySummary: Array<{
    year: string;
    purchasedValueInr: number;
    consumedValueInr: number;
    wastedValueInr: number;
    moneySavedInr: number;
  }>;
}

export interface HealthStatus {
  status: 'connected' | 'error';
  storageMode: 'local' | 'supabase';
  databaseName: string;
  message: string;
  error?: string;
  timestamp: string;
}

export type ExternalLookupStatus =
  | 'found'
  | 'not_found'
  | 'network_error'
  | 'api_unavailable'
  | 'invalid_barcode'
  | 'qr_url'
  | 'qr_unrelated'
  | 'qr_structured';

export interface NutritionSummary {
  energyKcal?: number | null;
  proteinsG?: number | null;
  carbsG?: number | null;
  sugarsG?: number | null;
  fatG?: number | null;
  saltG?: number | null;
}

export interface ExternalProductInfo {
  barcode: string;
  name: string;
  brand?: string | null;
  category: FoodCategory;
  rawCategories?: string | null;
  quantityText?: string | null;
  parsedQuantity: number;
  parsedUnit: string;
  imageUrl?: string | null;
  ingredientsText?: string | null;
  allergens?: string | null;
  countries?: string | null;
  nutriscoreGrade?: string | null;
  nutritionPer100g?: NutritionSummary | null;
  storageCondition: StorageCondition;
  gs1Origin?: string | null;
  estimatedShelfLifeDays?: number | null;
  estimatedExpiryDate?: string | null;
  expirySource?: 'encoded' | 'category_estimate';
  source:
    | 'Open Food Facts'
    | 'Open Products Facts'
    | 'UPCitemdb'
    | 'QR Payload';
  rawText?: string;
}

export interface QrAnalysisResult {
  kind: 'product_code' | 'url' | 'structured_product' | 'unrelated_text';
  decodedText: string;
  safeUrl?: string | null;
  extractedCode?: string | null;
  explanation: string;
}

export interface BarcodeLookupResponse {
  found: boolean;
  barcode: string;
  product: ProductWithMeta | null;
  matchingBatches: ProductWithMeta[];
  externalProduct: ExternalProductInfo | null;
  externalLookupStatus: ExternalLookupStatus;
  externalError?: string | null;
  qrAnalysis?: QrAnalysisResult | null;
  qrText?: string | null;
  gs1Origin?: string | null;
  parsedExpiryDate?: string | null;
}
