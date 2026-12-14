import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import {
  FOOD_CATEGORIES,
  STORAGE_CONDITIONS,
  enrichProductsWithMeta,
  toIsoDate,
} from '../shared/domain.js';
import type {
  HealthStatus,
  ProductInput,
  UserSettings,
} from '../shared/types.js';
import type { StorageRepository } from './db/repository.js';
import { SqliteRepository } from './db/sqliteRepository.js';
import {
  SupabaseRepository,
  SupabaseSyncError,
} from './db/supabaseRepository.js';
import {
  buildAnalyticsReport,
  buildRecommendations,
  syncNotificationsForInventory,
} from './services/intelligence.js';
import { lookupExternalProductInfo } from './services/externalCatalog.js';

const PORT = Number(process.env.PORT || 4000);
const STORAGE_MODE =
  process.env.STORAGE_MODE === 'supabase' ? 'supabase' : 'local';

function createRepository(): StorageRepository {
  if (STORAGE_MODE === 'supabase') {
    return new SupabaseRepository(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    );
  }
  const dbPath = path.resolve(process.cwd(), 'server/data/food_waste.db');
  return new SqliteRepository(dbPath);
}

const repo = createRepository();
const app = express();

app.use(cors());
app.use(express.json());

function validateProductPayload(
  body: Record<string, unknown>,
  isPartial = false,
): { valid: boolean; error?: string } {
  if (!isPartial || body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return { valid: false, error: 'Product name is required.' };
    }
  }
  if (!isPartial || body.category !== undefined) {
    if (
      typeof body.category !== 'string' ||
      !FOOD_CATEGORIES.includes(body.category as ProductInput['category'])
    ) {
      return { valid: false, error: 'Invalid food category.' };
    }
  }
  if (!isPartial || body.quantity !== undefined) {
    const q = Number(body.quantity);
    if (!Number.isFinite(q) || q < 0) {
      return { valid: false, error: 'Quantity must be a non-negative number.' };
    }
  }
  if (!isPartial || body.purchasePrice !== undefined) {
    const price = Number(body.purchasePrice);
    if (!Number.isFinite(price) || price < 0) {
      return {
        valid: false,
        error: 'Purchase price must be a non-negative INR amount.',
      };
    }
  }
  if (!isPartial || body.purchaseDate !== undefined) {
    if (
      typeof body.purchaseDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body.purchaseDate)
    ) {
      return {
        valid: false,
        error: 'Valid purchaseDate (YYYY-MM-DD) is required.',
      };
    }
  }
  if (!isPartial || body.expiryDate !== undefined) {
    if (
      typeof body.expiryDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body.expiryDate)
    ) {
      return {
        valid: false,
        error: 'Valid expiryDate (YYYY-MM-DD) is required.',
      };
    }
  }
  if (!isPartial || body.storageCondition !== undefined) {
    if (
      typeof body.storageCondition !== 'string' ||
      !STORAGE_CONDITIONS.includes(
        body.storageCondition as ProductInput['storageCondition'],
      )
    ) {
      return { valid: false, error: 'Invalid storageCondition.' };
    }
  }
  return { valid: true };
}

// Health check & explicit database connection status
app.get('/api/health', async (_req: Request, res: Response) => {
  const result = await repo.checkHealth();
  const payload: HealthStatus = {
    status: result.ok ? 'connected' : 'error',
    storageMode: repo.mode,
    databaseName: repo.databaseName,
    message: result.ok
      ? repo.mode === 'supabase'
        ? 'Connected to Supabase Cloud PostgreSQL'
        : 'Connected to Local SQLite Backend Database'
      : 'Database synchronization failed',
    error: result.error,
    timestamp: new Date().toISOString(),
  };
  res.status(result.ok ? 200 : 503).json(payload);
});

// Products CRUD
app.get('/api/products', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [products, settings] = await Promise.all([
      repo.listProducts(),
      repo.getSettings(),
    ]);
    res.json({ products: enrichProductsWithMeta(products, settings) });
  } catch (err) {
    next(err);
  }
});

app.get(
  '/api/products/barcode/:code',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = String(req.params.code || '').trim();
      const bypassCache = req.query.refresh === '1';
      if (!code) {
        res.status(400).json({ error: 'Barcode parameter is required.' });
        return;
      }

      const [extResult, settings] = await Promise.all([
        lookupExternalProductInfo(code, { bypassCache }),
        repo.getSettings(),
      ]);

      const searchCode = extResult.effectiveCode || code;
      let matchingProducts = await repo.findProductsByBarcode(searchCode);
      if (matchingProducts.length === 0 && searchCode !== code) {
        matchingProducts = await repo.findProductsByBarcode(code);
      }

      const enrichedBatches = enrichProductsWithMeta(
        matchingProducts,
        settings,
      );

      res.json({
        found: enrichedBatches.length > 0,
        barcode: searchCode,
        product: enrichedBatches[0] ?? null,
        matchingBatches: enrichedBatches,
        externalProduct: extResult.externalProduct,
        externalLookupStatus: extResult.externalLookupStatus,
        externalError: extResult.externalError,
        qrAnalysis: extResult.qrAnalysis,
        qrText: extResult.qrText,
        gs1Origin: extResult.gs1Origin,
        parsedExpiryDate: extResult.parsedExpiryDate,
      });
    } catch (err) {
      next(err);
    }
  },
);

app.post('/api/products', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const check = validateProductPayload(req.body ?? {}, false);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const input: ProductInput = {
      name: String(req.body.name),
      category: req.body.category,
      quantity: Number(req.body.quantity),
      unit: String(req.body.unit || 'pcs'),
      purchaseDate: String(req.body.purchaseDate),
      expiryDate: String(req.body.expiryDate),
      purchasePrice: Number(req.body.purchasePrice),
      barcode: req.body.barcode ? String(req.body.barcode) : null,
      storageCondition: req.body.storageCondition,
      notes: req.body.notes ? String(req.body.notes) : null,
    };

    const allowSeparateBatch = Boolean(req.body.allowSeparateBatch);
    if (input.barcode && !allowSeparateBatch) {
      const existingBatches = await repo.findProductsByBarcode(input.barcode);
      const exactDuplicate = existingBatches.find(
        (b) =>
          b.expiryDate === input.expiryDate &&
          b.name.toLowerCase() === input.name.trim().toLowerCase(),
      );
      if (exactDuplicate) {
        res.status(409).json({
          error: `Batch "${exactDuplicate.name}" with barcode ${input.barcode} and expiry ${input.expiryDate} already exists in inventory. Change expiry date or confirm separate batch.`,
          code: 'DUPLICATE_BATCH',
          existingProductId: exactDuplicate.id,
        });
        return;
      }
    }

    const created = await repo.createProduct(input);
    const [products, history, settings] = await Promise.all([
      repo.listProducts(),
      repo.listConsumptionHistory(),
      repo.getSettings(),
    ]);
    await syncNotificationsForInventory(repo, products, history, settings);
    const [enriched] = enrichProductsWithMeta([created], settings);
    res.status(201).json({ product: enriched });
  } catch (err) {
    next(err);
  }
});

app.put(
  '/api/products/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const check = validateProductPayload(req.body ?? {}, true);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }

      const updated = await repo.updateProduct(id, req.body);
      if (!updated) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const [products, history, settings] = await Promise.all([
        repo.listProducts(),
        repo.listConsumptionHistory(),
        repo.getSettings(),
      ]);
      await syncNotificationsForInventory(repo, products, history, settings);
      const [enriched] = enrichProductsWithMeta([updated], settings);
      res.json({ product: enriched });
    } catch (err) {
      next(err);
    }
  },
);

app.delete(
  '/api/products/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const deleted = await repo.deleteProduct(id);
      if (!deleted) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      res.json({ deleted: true, id });
    } catch (err) {
      next(err);
    }
  },
);

// Log partial/full consumption or waste for an inventory product
async function handleQuantityAction(
  req: Request,
  res: Response,
  next: NextFunction,
  actionType: 'consumed' | 'wasted',
): Promise<void> {
  try {
    const id = String(req.params.id);
    const existing = await repo.getProductById(id);
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const requestedQty =
      req.body?.quantity !== undefined
        ? Number(req.body.quantity)
        : existing.quantity;

    if (
      !Number.isFinite(requestedQty) ||
      requestedQty <= 0 ||
      requestedQty > existing.quantity
    ) {
      res.status(400).json({
        error: `Quantity must be between 0 and ${existing.quantity} ${existing.unit}.`,
      });
      return;
    }

    const ratio = existing.quantity > 0 ? requestedQty / existing.quantity : 1;
    const valueInr = Number((existing.purchasePrice * ratio).toFixed(2));
    const remainingQty = Number((existing.quantity - requestedQty).toFixed(3));
    const remainingValue = Number((existing.purchasePrice - valueInr).toFixed(2));

    await repo.addConsumptionRecord({
      productId: existing.id,
      productName: existing.name,
      category: existing.category,
      actionType,
      quantity: requestedQty,
      unit: existing.unit,
      valueInr,
      eventDate: toIsoDate(),
      notes:
        typeof req.body?.notes === 'string' && req.body.notes.trim()
          ? req.body.notes.trim()
          : actionType === 'consumed'
            ? 'Consumed from inventory'
            : 'Marked as food waste',
    });

    if (remainingQty <= 0) {
      await repo.deleteProduct(existing.id);
      res.json({
        removed: true,
        actionType,
        loggedValueInr: valueInr,
      });
      return;
    }

    const updated = await repo.updateProduct(existing.id, {
      quantity: remainingQty,
      purchasePrice: Math.max(0, remainingValue),
    });
    const settings = await repo.getSettings();
    const [enriched] = updated ? enrichProductsWithMeta([updated], settings) : [];

    res.json({
      removed: false,
      actionType,
      loggedValueInr: valueInr,
      product: enriched ?? null,
    });
  } catch (err) {
    next(err);
  }
}

app.post('/api/products/:id/consume', (req, res, next) =>
  handleQuantityAction(req, res, next, 'consumed'),
);

app.post('/api/products/:id/waste', (req, res, next) =>
  handleQuantityAction(req, res, next, 'wasted'),
);

// Consumption & Waste History
app.get('/api/consumption', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const startDate =
      typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate =
      typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const history = await repo.listConsumptionHistory(startDate, endDate);
    res.json({ history });
  } catch (err) {
    next(err);
  }
});

// Notifications
app.get('/api/notifications', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [products, history, settings] = await Promise.all([
      repo.listProducts(),
      repo.listConsumptionHistory(),
      repo.getSettings(),
    ]);
    const notifications = await syncNotificationsForInventory(
      repo,
      products,
      history,
      settings,
    );
    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/notifications/:id/read',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ok = await repo.markNotificationRead(String(req.params.id));
      res.json({ updated: ok });
    } catch (err) {
      next(err);
    }
  },
);

app.post(
  '/api/notifications/read-all',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      await repo.markAllNotificationsRead();
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  },
);

// Settings
app.get('/api/settings', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const settings = await repo.getSettings();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

app.put('/api/settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const allowed: Partial<Omit<UserSettings, 'id' | 'updatedAt'>> = {};
    if (
      req.body?.language === 'en' ||
      req.body?.language === 'ta' ||
      req.body?.language === 'te' ||
      req.body?.language === 'kn' ||
      req.body?.language === 'ml' ||
      req.body?.language === 'hi'
    ) {
      allowed.language = req.body.language;
    }
    if (typeof req.body?.organizationName === 'string') {
      allowed.organizationName = req.body.organizationName.trim() || 'FreshGuard';
    }
    if (typeof req.body?.organizationType === 'string') {
      allowed.organizationType = req.body.organizationType;
    }
    const parseOptionalInt = (value: unknown, min: number): number | undefined => {
      if (value === undefined || value === null || value === '') return undefined;
      const n = Number(value);
      return Number.isFinite(n) ? Math.max(min, Math.trunc(n)) : undefined;
    };
    const lowStock = parseOptionalInt(req.body?.lowStockThreshold, 1);
    if (lowStock !== undefined) allowed.lowStockThreshold = lowStock;
    const expiringSoon = parseOptionalInt(req.body?.expiringSoonDays, 1);
    if (expiringSoon !== undefined) allowed.expiringSoonDays = expiringSoon;
    const nearExpiry = parseOptionalInt(req.body?.nearExpiryDays, 0);
    if (nearExpiry !== undefined) allowed.nearExpiryDays = nearExpiry;

    const settings = await repo.updateSettings(allowed);
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

// Analytics & Reports
app.get('/api/analytics', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const startDate =
      typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate =
      typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

    const [products, history, settings] = await Promise.all([
      repo.listProducts(),
      repo.listConsumptionHistory(),
      repo.getSettings(),
    ]);

    const report = buildAnalyticsReport(
      products,
      history,
      settings,
      startDate,
      endDate,
    );
    res.json({ report });
  } catch (err) {
    next(err);
  }
});

// Predictions & Waste Reduction Recommendations
app.get('/api/recommendations', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [products, history, settings] = await Promise.all([
      repo.listProducts(),
      repo.listConsumptionHistory(),
      repo.getSettings(),
    ]);
    const recommendations = buildRecommendations(products, history, settings);
    res.json({ recommendations });
  } catch (err) {
    next(err);
  }
});

// Serve production frontend if built
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store');
        }
      },
    }),
  );
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Explicit error handler: never silently swallow Supabase or DB failures
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Internal server error';
  const status = err instanceof SupabaseSyncError ? 503 : 500;
  res.status(status).json({
    error: message,
    storageMode: repo.mode,
    syncFailed: repo.mode === 'supabase',
  });
});

app.listen(PORT, () => {
  console.log(
    `[FreshGuard API] Listening on http://localhost:${PORT} (storageMode=${repo.mode})`,
  );
});
