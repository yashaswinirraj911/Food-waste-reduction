import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { toIsoDate } from '../../shared/domain.js';
import type {
  ConsumptionRecord,
  NotificationItem,
  Product,
  ProductInput,
  UserSettings,
} from '../../shared/types.js';
import type { StorageRepository } from './repository.js';

function addDaysIso(baseDate: Date, offsetDays: number): string {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + offsetDays);
  return toIsoDate(d);
}

function addMonthsIso(baseDate: Date, offsetMonths: number, day: number): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth() + offsetMonths, day);
  return toIsoDate(d);
}

export class SqliteRepository implements StorageRepository {
  readonly mode = 'local' as const;
  readonly databaseName = 'Local SQLite (server/data/food_waste.db)';
  private db: DatabaseSync;

  constructor(dbFilePath: string) {
    const dir = path.dirname(dbFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.initSchema();
    this.seedInitialDataIfEmpty();
    this.fixCollidingDemoBarcodes();
  }

  private fixCollidingDemoBarcodes(): void {
    const replacements: Array<[string, string, string]> = [
      ['prod-milk-01', '8901430001012', '2000000000017'],
      ['prod-tomato-02', '8906001002021', '2000000000024'],
      ['prod-bread-03', '8901491101837', '2000000000031'],
      ['prod-banana-04', '8906001004049', '2000000000048'],
      ['prod-paneer-05', '8901725123456', '2000000000055'],
      ['prod-chicken-06', '8908001234567', '2000000000062'],
      ['prod-rice-08', '8901058851234', '2000000000086'],
      ['prod-juice-09', '8901063142817', '2000000000093'],
      ['prod-oil-10', '8901396112233', '2000000000109'],
    ];
    const stmt = this.db.prepare(
      'UPDATE products SET barcode = ? WHERE id = ? AND barcode = ?',
    );
    for (const [id, oldCode, newCode] of replacements) {
      stmt.run(newCode, id, oldCode);
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1,
        unit TEXT NOT NULL DEFAULT 'pcs',
        purchase_date TEXT NOT NULL,
        expiry_date TEXT NOT NULL,
        purchase_price REAL NOT NULL DEFAULT 0,
        barcode TEXT,
        storage_condition TEXT NOT NULL DEFAULT 'refrigerated',
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
      CREATE INDEX IF NOT EXISTS idx_products_expiry ON products(expiry_date);

      CREATE TABLE IF NOT EXISTS consumption_history (
        id TEXT PRIMARY KEY,
        product_id TEXT,
        product_name TEXT NOT NULL,
        category TEXT NOT NULL,
        action_type TEXT NOT NULL,
        quantity REAL NOT NULL,
        unit TEXT NOT NULL,
        value_inr REAL NOT NULL,
        event_date TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_consumption_date ON consumption_history(event_date);

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        severity TEXT NOT NULL,
        title_key TEXT NOT NULL,
        message_key TEXT NOT NULL,
        params_json TEXT NOT NULL DEFAULT '{}',
        product_id TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_settings (
        id TEXT PRIMARY KEY,
        language TEXT NOT NULL DEFAULT 'en',
        organization_name TEXT NOT NULL,
        organization_type TEXT NOT NULL DEFAULT 'household',
        low_stock_threshold INTEGER NOT NULL DEFAULT 2,
        expiring_soon_days INTEGER NOT NULL DEFAULT 5,
        near_expiry_days INTEGER NOT NULL DEFAULT 2,
        updated_at TEXT NOT NULL
      );
    `);
  }

  private seedInitialDataIfEmpty(): void {
    const countRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM user_settings')
      .get() as { cnt: number };

    const now = new Date();
    const nowIso = now.toISOString();

    if (countRow.cnt === 0) {
      this.db
        .prepare(
          `INSERT INTO user_settings (
            id, language, organization_name, organization_type,
            low_stock_threshold, expiring_soon_days, near_expiry_days, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'default',
          'en',
          'FreshGuard Kitchen & Store',
          'household',
          2,
          5,
          2,
          nowIso,
        );
    }

    const prodCount = this.db
      .prepare('SELECT COUNT(*) as cnt FROM products')
      .get() as { cnt: number };

    if (prodCount.cnt === 0) {
      const starterProducts: Array<ProductInput & { id: string }> = [
        {
          id: 'prod-milk-01',
          name: 'Nandini GoodLife Toned Milk',
          category: 'Dairy products',
          quantity: 2,
          unit: 'L',
          purchaseDate: addDaysIso(now, -4),
          expiryDate: addDaysIso(now, 1),
          purchasePrice: 132.0,
          barcode: '2000000000017',
          storageCondition: 'refrigerated',
          notes: 'Use for morning tea or paneer',
        },
        {
          id: 'prod-tomato-02',
          name: 'Fresh Red Tomatoes',
          category: 'Vegetables',
          quantity: 1.5,
          unit: 'kg',
          purchaseDate: addDaysIso(now, -5),
          expiryDate: addDaysIso(now, 2),
          purchasePrice: 90.0,
          barcode: '2000000000024',
          storageCondition: 'refrigerated',
          notes: 'Ideal for curry base or soup',
        },
        {
          id: 'prod-bread-03',
          name: 'Whole Wheat Sandwich Bread',
          category: 'Bakery products',
          quantity: 1,
          unit: 'loaf',
          purchaseDate: addDaysIso(now, -4),
          expiryDate: addDaysIso(now, 0),
          purchasePrice: 55.0,
          barcode: '2000000000031',
          storageCondition: 'pantry',
          notes: 'Expires today — toast or make bread upma',
        },
        {
          id: 'prod-banana-04',
          name: 'Yelakki Bananas',
          category: 'Fruits',
          quantity: 12,
          unit: 'pcs',
          purchaseDate: addDaysIso(now, -3),
          expiryDate: addDaysIso(now, 3),
          purchasePrice: 85.0,
          barcode: '2000000000048',
          storageCondition: 'pantry',
          notes: 'Ripening quickly',
        },
        {
          id: 'prod-paneer-05',
          name: 'Malai Fresh Paneer',
          category: 'Dairy products',
          quantity: 400,
          unit: 'g',
          purchaseDate: addDaysIso(now, -2),
          expiryDate: addDaysIso(now, 4),
          purchasePrice: 195.0,
          barcode: '2000000000055',
          storageCondition: 'refrigerated',
          notes: 'Keep chilled at 4°C',
        },
        {
          id: 'prod-chicken-06',
          name: 'Fresh Chicken Breast Fillets',
          category: 'Meat and seafood',
          quantity: 500,
          unit: 'g',
          purchaseDate: addDaysIso(now, -3),
          expiryDate: addDaysIso(now, -1),
          purchasePrice: 260.0,
          barcode: '2000000000062',
          storageCondition: 'refrigerated',
          notes: 'Expired yesterday — inspect and log waste',
        },
        {
          id: 'prod-spinach-07',
          name: 'Organic Palak (Spinach)',
          category: 'Vegetables',
          quantity: 2,
          unit: 'bunches',
          purchaseDate: addDaysIso(now, -1),
          expiryDate: addDaysIso(now, 4),
          purchasePrice: 60.0,
          barcode: null,
          storageCondition: 'refrigerated',
          notes: 'Pair with paneer for Palak Paneer',
        },
        {
          id: 'prod-rice-08',
          name: 'Sona Masoori Aged Rice',
          category: 'Packaged foods',
          quantity: 5,
          unit: 'kg',
          purchaseDate: addDaysIso(now, -20),
          expiryDate: addDaysIso(now, 180),
          purchasePrice: 360.0,
          barcode: '2000000000086',
          storageCondition: 'pantry',
          notes: 'Airtight container in dry pantry',
        },
        {
          id: 'prod-juice-09',
          name: 'Cold-Pressed Pomegranate Juice',
          category: 'Beverages',
          quantity: 3,
          unit: 'bottles',
          purchaseDate: addDaysIso(now, -2),
          expiryDate: addDaysIso(now, 14),
          purchasePrice: 270.0,
          barcode: '2000000000093',
          storageCondition: 'refrigerated',
          notes: null,
        },
        {
          id: 'prod-oil-10',
          name: 'Cold-Pressed Groundnut Oil',
          category: 'Other groceries',
          quantity: 2,
          unit: 'L',
          purchaseDate: addDaysIso(now, -15),
          expiryDate: addDaysIso(now, 120),
          purchasePrice: 440.0,
          barcode: '2000000000109',
          storageCondition: 'pantry',
          notes: null,
        },
      ];

      const insertProd = this.db.prepare(`
        INSERT INTO products (
          id, name, category, quantity, unit, purchase_date, expiry_date,
          purchase_price, barcode, storage_condition, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const insertHist = this.db.prepare(`
        INSERT INTO consumption_history (
          id, product_id, product_name, category, action_type,
          quantity, unit, value_inr, event_date, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const p of starterProducts) {
        insertProd.run(
          p.id,
          p.name,
          p.category,
          p.quantity,
          p.unit,
          p.purchaseDate,
          p.expiryDate,
          p.purchasePrice,
          p.barcode ?? null,
          p.storageCondition,
          p.notes ?? null,
          nowIso,
          nowIso,
        );
        insertHist.run(
          `hist-init-${p.id}`,
          p.id,
          p.name,
          p.category,
          'purchased',
          p.quantity,
          p.unit,
          p.purchasePrice,
          p.purchaseDate,
          'Initial inventory purchase',
          nowIso,
        );
      }

      // Add realistic historical consumption & waste logs across recent months so charts reflect authentic trends
      const historicalEvents: Array<Omit<ConsumptionRecord, 'id' | 'createdAt'>> = [
        {
          productId: null,
          productName: 'Amul Taaza Milk Pack',
          category: 'Dairy products',
          actionType: 'consumed',
          quantity: 4,
          unit: 'L',
          valueInr: 256,
          eventDate: addMonthsIso(now, -3, 12),
          notes: 'Consumed before expiry',
        },
        {
          productId: null,
          productName: 'Green Capsicum & Beans',
          category: 'Vegetables',
          actionType: 'wasted',
          quantity: 1,
          unit: 'kg',
          valueInr: 120,
          eventDate: addMonthsIso(now, -3, 18),
          notes: 'Wilted in crisper drawer',
        },
        {
          productId: null,
          productName: 'Alphonso Mangoes',
          category: 'Fruits',
          actionType: 'consumed',
          quantity: 6,
          unit: 'pcs',
          valueInr: 480,
          eventDate: addMonthsIso(now, -2, 8),
          notes: 'Used for smoothie & dessert',
        },
        {
          productId: null,
          productName: 'Artisan Multigrain Loaf',
          category: 'Bakery products',
          actionType: 'wasted',
          quantity: 1,
          unit: 'loaf',
          valueInr: 95,
          eventDate: addMonthsIso(now, -2, 20),
          notes: 'Mold developed on day 6',
        },
        {
          productId: null,
          productName: 'Fresh Curd & Butter',
          category: 'Dairy products',
          actionType: 'consumed',
          quantity: 3,
          unit: 'packs',
          valueInr: 340,
          eventDate: addMonthsIso(now, -1, 5),
          notes: 'Consumed on time',
        },
        {
          productId: null,
          productName: 'Coriander & Curry Leaves',
          category: 'Vegetables',
          actionType: 'wasted',
          quantity: 2,
          unit: 'bunches',
          valueInr: 50,
          eventDate: addMonthsIso(now, -1, 14),
          notes: 'Spoiled due to moisture',
        },
        {
          productId: null,
          productName: 'Basmati Rice & Dal Combo',
          category: 'Packaged foods',
          actionType: 'consumed',
          quantity: 4,
          unit: 'kg',
          valueInr: 620,
          eventDate: addMonthsIso(now, -1, 22),
          notes: 'Batch meal prep',
        },
        {
          productId: null,
          productName: 'Greek Yogurt Cups',
          category: 'Dairy products',
          actionType: 'consumed',
          quantity: 4,
          unit: 'cups',
          valueInr: 220,
          eventDate: addDaysIso(now, -3),
          notes: 'Consumed 1 day before expiry',
        },
        {
          productId: null,
          productName: 'Fresh Strawberries',
          category: 'Fruits',
          actionType: 'wasted',
          quantity: 250,
          unit: 'g',
          valueInr: 140,
          eventDate: addDaysIso(now, -2),
          notes: 'Bruised berries spoiled early',
        },
      ];

      for (const evt of historicalEvents) {
        insertHist.run(
          `hist-${crypto.randomUUID()}`,
          evt.productId,
          evt.productName,
          evt.category,
          evt.actionType,
          evt.quantity,
          evt.unit,
          evt.valueInr,
          evt.eventDate,
          evt.notes ?? null,
          nowIso,
        );
      }
    }
  }

  private mapProductRow(row: Record<string, unknown>): Product {
    return {
      id: String(row.id),
      name: String(row.name),
      category: row.category as Product['category'],
      quantity: Number(row.quantity),
      unit: String(row.unit),
      purchaseDate: String(row.purchase_date),
      expiryDate: String(row.expiry_date),
      purchasePrice: Number(row.purchase_price),
      barcode: row.barcode ? String(row.barcode) : null,
      storageCondition: row.storage_condition as Product['storageCondition'],
      notes: row.notes ? String(row.notes) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async checkHealth(): Promise<{ ok: boolean; error?: string }> {
    try {
      this.db.prepare('SELECT 1').get();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'SQLite check failed',
      };
    }
  }

  async listProducts(): Promise<Product[]> {
    const rows = this.db
      .prepare('SELECT * FROM products ORDER BY expiry_date ASC, created_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapProductRow(r));
  }

  async getProductById(id: string): Promise<Product | null> {
    const row = this.db
      .prepare('SELECT * FROM products WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapProductRow(row) : null;
  }

  async findProductsByBarcode(barcode: string): Promise<Product[]> {
    const trimmed = barcode.trim();
    if (!trimmed) return [];
    const candidates = [trimmed];
    if (/^\d{12}$/.test(trimmed)) candidates.push(`0${trimmed}`);
    if (/^0\d{12}$/.test(trimmed)) candidates.push(trimmed.slice(1));

    const placeholders = candidates.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT * FROM products WHERE barcode IN (${placeholders}) ORDER BY expiry_date ASC`,
      )
      .all(...candidates) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapProductRow(r));
  }

  async findProductByBarcode(barcode: string): Promise<Product | null> {
    const items = await this.findProductsByBarcode(barcode);
    return items[0] ?? null;
  }

  async createProduct(input: ProductInput): Promise<Product> {
    const id = `prod-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO products (
          id, name, category, quantity, unit, purchase_date, expiry_date,
          purchase_price, barcode, storage_condition, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.category,
        input.quantity,
        input.unit.trim() || 'pcs',
        input.purchaseDate,
        input.expiryDate,
        input.purchasePrice,
        input.barcode?.trim() || null,
        input.storageCondition,
        input.notes?.trim() || null,
        nowIso,
        nowIso,
      );

    await this.addConsumptionRecord({
      productId: id,
      productName: input.name.trim(),
      category: input.category,
      actionType: 'purchased',
      quantity: input.quantity,
      unit: input.unit.trim() || 'pcs',
      valueInr: input.purchasePrice,
      eventDate: input.purchaseDate,
      notes: 'Added to inventory',
    });

    const created = await this.getProductById(id);
    if (!created) {
      throw new Error('Failed to load newly created product');
    }
    return created;
  }

  async updateProduct(
    id: string,
    input: Partial<ProductInput>,
  ): Promise<Product | null> {
    const existing = await this.getProductById(id);
    if (!existing) return null;

    const nowIso = new Date().toISOString();
    const updated: Product = {
      ...existing,
      name: input.name !== undefined ? input.name.trim() : existing.name,
      category: input.category ?? existing.category,
      quantity: input.quantity ?? existing.quantity,
      unit: input.unit !== undefined ? input.unit.trim() : existing.unit,
      purchaseDate: input.purchaseDate ?? existing.purchaseDate,
      expiryDate: input.expiryDate ?? existing.expiryDate,
      purchasePrice: input.purchasePrice ?? existing.purchasePrice,
      barcode:
        input.barcode !== undefined
          ? input.barcode?.trim() || null
          : existing.barcode,
      storageCondition: input.storageCondition ?? existing.storageCondition,
      notes:
        input.notes !== undefined
          ? input.notes?.trim() || null
          : existing.notes,
      updatedAt: nowIso,
    };

    this.db
      .prepare(
        `UPDATE products SET
          name = ?, category = ?, quantity = ?, unit = ?,
          purchase_date = ?, expiry_date = ?, purchase_price = ?,
          barcode = ?, storage_condition = ?, notes = ?, updated_at = ?
        WHERE id = ?`,
      )
      .run(
        updated.name,
        updated.category,
        updated.quantity,
        updated.unit,
        updated.purchaseDate,
        updated.expiryDate,
        updated.purchasePrice,
        updated.barcode ?? null,
        updated.storageCondition,
        updated.notes ?? null,
        updated.updatedAt,
        id,
      );

    return updated;
  }

  async deleteProduct(id: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM products WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  async listConsumptionHistory(
    startDate?: string,
    endDate?: string,
  ): Promise<ConsumptionRecord[]> {
    let query = 'SELECT * FROM consumption_history';
    const clauses: string[] = [];
    const params: string[] = [];

    if (startDate) {
      clauses.push('event_date >= ?');
      params.push(startDate);
    }
    if (endDate) {
      clauses.push('event_date <= ?');
      params.push(endDate);
    }
    if (clauses.length > 0) {
      query += ' WHERE ' + clauses.join(' AND ');
    }
    query += ' ORDER BY event_date DESC, created_at DESC';

    const rows = this.db.prepare(query).all(...params) as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      id: String(r.id),
      productId: r.product_id ? String(r.product_id) : null,
      productName: String(r.product_name),
      category: r.category as ConsumptionRecord['category'],
      actionType: r.action_type as ConsumptionRecord['actionType'],
      quantity: Number(r.quantity),
      unit: String(r.unit),
      valueInr: Number(r.value_inr),
      eventDate: String(r.event_date),
      notes: r.notes ? String(r.notes) : null,
      createdAt: String(r.created_at),
    }));
  }

  async addConsumptionRecord(
    record: Omit<ConsumptionRecord, 'id' | 'createdAt'>,
  ): Promise<ConsumptionRecord> {
    const id = `hist-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO consumption_history (
          id, product_id, product_name, category, action_type,
          quantity, unit, value_inr, event_date, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        record.productId ?? null,
        record.productName,
        record.category,
        record.actionType,
        record.quantity,
        record.unit,
        record.valueInr,
        record.eventDate,
        record.notes ?? null,
        createdAt,
      );

    return {
      ...record,
      id,
      createdAt,
    };
  }

  async listNotifications(): Promise<NotificationItem[]> {
    const rows = this.db
      .prepare('SELECT * FROM notifications ORDER BY is_read ASC, created_at DESC')
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      type: r.type as NotificationItem['type'],
      severity: r.severity as NotificationItem['severity'],
      titleKey: String(r.title_key),
      messageKey: String(r.message_key),
      params: JSON.parse(String(r.params_json || '{}')) as Record<
        string,
        string | number
      >,
      productId: r.product_id ? String(r.product_id) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
    }));
  }

  async upsertNotifications(items: NotificationItem[]): Promise<void> {
    const stmt = this.db.prepare(`
      INSERT INTO notifications (
        id, type, severity, title_key, message_key, params_json, product_id, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        severity = excluded.severity,
        title_key = excluded.title_key,
        message_key = excluded.message_key,
        params_json = excluded.params_json
    `);

    for (const item of items) {
      stmt.run(
        item.id,
        item.type,
        item.severity,
        item.titleKey,
        item.messageKey,
        JSON.stringify(item.params),
        item.productId ?? null,
        item.isRead ? 1 : 0,
        item.createdAt,
      );
    }
  }

  async markNotificationRead(id: string): Promise<boolean> {
    const res = this.db
      .prepare('UPDATE notifications SET is_read = 1 WHERE id = ?')
      .run(id);
    return Number(res.changes) > 0;
  }

  async markAllNotificationsRead(): Promise<void> {
    this.db.prepare('UPDATE notifications SET is_read = 1').run();
  }

  async getSettings(): Promise<UserSettings> {
    const row = this.db
      .prepare('SELECT * FROM user_settings WHERE id = ?')
      .get('default') as Record<string, unknown> | undefined;

    if (!row) {
      const nowIso = new Date().toISOString();
      return {
        id: 'default',
        language: 'en',
        organizationName: 'FreshGuard Kitchen & Store',
        organizationType: 'household',
        lowStockThreshold: 2,
        expiringSoonDays: 5,
        nearExpiryDays: 2,
        updatedAt: nowIso,
      };
    }

    return {
      id: String(row.id),
      language: row.language as UserSettings['language'],
      organizationName: String(row.organization_name),
      organizationType:
        row.organization_type as UserSettings['organizationType'],
      lowStockThreshold: Number(row.low_stock_threshold),
      expiringSoonDays: Number(row.expiring_soon_days),
      nearExpiryDays: Number(row.near_expiry_days),
      updatedAt: String(row.updated_at),
    };
  }

  async updateSettings(
    partial: Partial<Omit<UserSettings, 'id' | 'updatedAt'>>,
  ): Promise<UserSettings> {
    const current = await this.getSettings();
    const updated: UserSettings = {
      ...current,
      ...partial,
      updatedAt: new Date().toISOString(),
    };

    this.db
      .prepare(
        `INSERT INTO user_settings (
          id, language, organization_name, organization_type,
          low_stock_threshold, expiring_soon_days, near_expiry_days, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          language = excluded.language,
          organization_name = excluded.organization_name,
          organization_type = excluded.organization_type,
          low_stock_threshold = excluded.low_stock_threshold,
          expiring_soon_days = excluded.expiring_soon_days,
          near_expiry_days = excluded.near_expiry_days,
          updated_at = excluded.updated_at`,
      )
      .run(
        'default',
        updated.language,
        updated.organizationName,
        updated.organizationType,
        updated.lowStockThreshold,
        updated.expiringSoonDays,
        updated.nearExpiryDays,
        updated.updatedAt,
      );

    return updated;
  }
}
