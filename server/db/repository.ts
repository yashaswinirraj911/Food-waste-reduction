import type {
  ConsumptionRecord,
  NotificationItem,
  Product,
  ProductInput,
  UserSettings,
} from '../../shared/types.js';

export interface StorageRepository {
  readonly mode: 'local' | 'supabase';
  readonly databaseName: string;

  checkHealth(): Promise<{ ok: boolean; error?: string }>;

  listProducts(): Promise<Product[]>;
  getProductById(id: string): Promise<Product | null>;
  findProductByBarcode(barcode: string): Promise<Product | null>;
  findProductsByBarcode(barcode: string): Promise<Product[]>;
  createProduct(input: ProductInput): Promise<Product>;
  updateProduct(id: string, input: Partial<ProductInput>): Promise<Product | null>;
  deleteProduct(id: string): Promise<boolean>;

  listConsumptionHistory(
    startDate?: string,
    endDate?: string,
  ): Promise<ConsumptionRecord[]>;
  addConsumptionRecord(
    record: Omit<ConsumptionRecord, 'id' | 'createdAt'>,
  ): Promise<ConsumptionRecord>;

  listNotifications(): Promise<NotificationItem[]>;
  upsertNotifications(items: NotificationItem[]): Promise<void>;
  markNotificationRead(id: string): Promise<boolean>;
  markAllNotificationsRead(): Promise<void>;

  getSettings(): Promise<UserSettings>;
  updateSettings(
    partial: Partial<Omit<UserSettings, 'id' | 'updatedAt'>>,
  ): Promise<UserSettings>;
}
