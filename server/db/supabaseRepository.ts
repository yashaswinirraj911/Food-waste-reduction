import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ConsumptionRecord,
  NotificationItem,
  Product,
  ProductInput,
  UserSettings,
} from '../../shared/types.js';
import type { StorageRepository } from './repository.js';

export class SupabaseSyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SupabaseSyncError';
  }
}

export class SupabaseRepository implements StorageRepository {
  readonly mode = 'supabase' as const;
  readonly databaseName: string;
  private client: SupabaseClient | null = null;
  private configError: string | null = null;

  constructor(supabaseUrl?: string, serviceRoleKey?: string) {
    if (!supabaseUrl || !serviceRoleKey) {
      this.configError =
        'STORAGE_MODE=supabase is active, but SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing in server environment variables.';
      this.databaseName = 'Supabase Cloud (Not Configured)';
      return;
    }

    this.databaseName = `Supabase Cloud (${new URL(supabaseUrl).host})`;
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  private getClient(): SupabaseClient {
    if (!this.client) {
      throw new SupabaseSyncError(
        this.configError || 'Supabase client is not initialized.',
      );
    }
    return this.client;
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
    if (this.configError || !this.client) {
      return {
        ok: false,
        error: this.configError || 'Supabase credentials missing',
      };
    }

    try {
      const { error } = await this.client
        .from('user_settings')
        .select('id')
        .limit(1);
      if (error) {
        return {
          ok: false,
          error: `Supabase query error: ${error.message}`,
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Supabase connection failed: ${err.message}`
            : 'Supabase connection failed',
      };
    }
  }

  async listProducts(): Promise<Product[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('products')
      .select('*')
      .order('expiry_date', { ascending: true });
    if (error) throw new SupabaseSyncError(error.message);
    return (data ?? []).map((r) => this.mapProductRow(r));
  }

  async getProductById(id: string): Promise<Product | null> {
    const client = this.getClient();
    const { data, error } = await client
      .from('products')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new SupabaseSyncError(error.message);
    return data ? this.mapProductRow(data) : null;
  }

  async findProductsByBarcode(barcode: string): Promise<Product[]> {
    const trimmed = barcode.trim();
    if (!trimmed) return [];
    const candidates = [trimmed];
    if (/^\d{12}$/.test(trimmed)) candidates.push(`0${trimmed}`);
    if (/^0\d{12}$/.test(trimmed)) candidates.push(trimmed.slice(1));

    const client = this.getClient();
    const { data, error } = await client
      .from('products')
      .select('*')
      .in('barcode', candidates)
      .order('expiry_date', { ascending: true });
    if (error) throw new SupabaseSyncError(error.message);
    return (data ?? []).map((r) => this.mapProductRow(r));
  }

  async findProductByBarcode(barcode: string): Promise<Product | null> {
    const items = await this.findProductsByBarcode(barcode);
    return items[0] ?? null;
  }

  async createProduct(input: ProductInput): Promise<Product> {
    const client = this.getClient();
    const id = `prod-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    const { data, error } = await client
      .from('products')
      .insert({
        id,
        name: input.name.trim(),
        category: input.category,
        quantity: input.quantity,
        unit: input.unit.trim() || 'pcs',
        purchase_date: input.purchaseDate,
        expiry_date: input.expiryDate,
        purchase_price: input.purchasePrice,
        barcode: input.barcode?.trim() || null,
        storage_condition: input.storageCondition,
        notes: input.notes?.trim() || null,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (error) throw new SupabaseSyncError(error.message);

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

    return this.mapProductRow(data);
  }

  async updateProduct(
    id: string,
    input: Partial<ProductInput>,
  ): Promise<Product | null> {
    const existing = await this.getProductById(id);
    if (!existing) return null;

    const client = this.getClient();
    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('products')
      .update({
        name: input.name !== undefined ? input.name.trim() : existing.name,
        category: input.category ?? existing.category,
        quantity: input.quantity ?? existing.quantity,
        unit: input.unit !== undefined ? input.unit.trim() : existing.unit,
        purchase_date: input.purchaseDate ?? existing.purchaseDate,
        expiry_date: input.expiryDate ?? existing.expiryDate,
        purchase_price: input.purchasePrice ?? existing.purchasePrice,
        barcode:
          input.barcode !== undefined
            ? input.barcode?.trim() || null
            : existing.barcode,
        storage_condition: input.storageCondition ?? existing.storageCondition,
        notes:
          input.notes !== undefined
            ? input.notes?.trim() || null
            : existing.notes,
        updated_at: nowIso,
      })
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw new SupabaseSyncError(error.message);
    return data ? this.mapProductRow(data) : null;
  }

  async deleteProduct(id: string): Promise<boolean> {
    const client = this.getClient();
    const { error, count } = await client
      .from('products')
      .delete({ count: 'exact' })
      .eq('id', id);
    if (error) throw new SupabaseSyncError(error.message);
    return (count ?? 0) > 0;
  }

  async listConsumptionHistory(
    startDate?: string,
    endDate?: string,
  ): Promise<ConsumptionRecord[]> {
    const client = this.getClient();
    let query = client
      .from('consumption_history')
      .select('*')
      .order('event_date', { ascending: false });

    if (startDate) query = query.gte('event_date', startDate);
    if (endDate) query = query.lte('event_date', endDate);

    const { data, error } = await query;
    if (error) throw new SupabaseSyncError(error.message);

    return (data ?? []).map((r) => ({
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
    const client = this.getClient();
    const id = `hist-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();

    const { error } = await client.from('consumption_history').insert({
      id,
      product_id: record.productId ?? null,
      product_name: record.productName,
      category: record.category,
      action_type: record.actionType,
      quantity: record.quantity,
      unit: record.unit,
      value_inr: record.valueInr,
      event_date: record.eventDate,
      notes: record.notes ?? null,
      created_at: createdAt,
    });
    if (error) throw new SupabaseSyncError(error.message);

    return {
      ...record,
      id,
      createdAt,
    };
  }

  async listNotifications(): Promise<NotificationItem[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('notifications')
      .select('*')
      .order('is_read', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw new SupabaseSyncError(error.message);

    return (data ?? []).map((r) => ({
      id: String(r.id),
      type: r.type as NotificationItem['type'],
      severity: r.severity as NotificationItem['severity'],
      titleKey: String(r.title_key),
      messageKey: String(r.message_key),
      params: (r.params_json as Record<string, string | number>) ?? {},
      productId: r.product_id ? String(r.product_id) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
    }));
  }

  async upsertNotifications(items: NotificationItem[]): Promise<void> {
    if (items.length === 0) return;
    const client = this.getClient();
    const rows = items.map((item) => ({
      id: item.id,
      type: item.type,
      severity: item.severity,
      title_key: item.titleKey,
      message_key: item.messageKey,
      params_json: item.params,
      product_id: item.productId ?? null,
      is_read: item.isRead,
      created_at: item.createdAt,
    }));

    const { error } = await client
      .from('notifications')
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: false });
    if (error) throw new SupabaseSyncError(error.message);
  }

  async markNotificationRead(id: string): Promise<boolean> {
    const client = this.getClient();
    const { error, count } = await client
      .from('notifications')
      .update({ is_read: true }, { count: 'exact' })
      .eq('id', id);
    if (error) throw new SupabaseSyncError(error.message);
    return (count ?? 0) > 0;
  }

  async markAllNotificationsRead(): Promise<void> {
    const client = this.getClient();
    const { error } = await client
      .from('notifications')
      .update({ is_read: true })
      .eq('is_read', false);
    if (error) throw new SupabaseSyncError(error.message);
  }

  async getSettings(): Promise<UserSettings> {
    const client = this.getClient();
    const { data, error } = await client
      .from('user_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();
    if (error) throw new SupabaseSyncError(error.message);

    if (!data) {
      return this.updateSettings({
        language: 'en',
        organizationName: 'FreshGuard Kitchen & Store',
        organizationType: 'household',
        lowStockThreshold: 2,
        expiringSoonDays: 5,
        nearExpiryDays: 2,
      });
    }

    return {
      id: String(data.id),
      language: data.language as UserSettings['language'],
      organizationName: String(data.organization_name),
      organizationType:
        data.organization_type as UserSettings['organizationType'],
      lowStockThreshold: Number(data.low_stock_threshold),
      expiringSoonDays: Number(data.expiring_soon_days),
      nearExpiryDays: Number(data.near_expiry_days),
      updatedAt: String(data.updated_at),
    };
  }

  async updateSettings(
    partial: Partial<Omit<UserSettings, 'id' | 'updatedAt'>>,
  ): Promise<UserSettings> {
    const client = this.getClient();
    const nowIso = new Date().toISOString();

    const { data: existingData, error: fetchError } = await client
      .from('user_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();
    if (fetchError) throw new SupabaseSyncError(fetchError.message);

    const payload = {
      id: 'default',
      language: partial.language ?? existingData?.language ?? 'en',
      organization_name:
        partial.organizationName ??
        existingData?.organization_name ??
        'FreshGuard Kitchen & Store',
      organization_type:
        partial.organizationType ??
        existingData?.organization_type ??
        'household',
      low_stock_threshold:
        partial.lowStockThreshold ?? existingData?.low_stock_threshold ?? 2,
      expiring_soon_days:
        partial.expiringSoonDays ?? existingData?.expiring_soon_days ?? 5,
      near_expiry_days:
        partial.nearExpiryDays ?? existingData?.near_expiry_days ?? 2,
      updated_at: nowIso,
    };

    const { data, error } = await client
      .from('user_settings')
      .upsert(payload, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw new SupabaseSyncError(error.message);

    return {
      id: String(data.id),
      language: data.language as UserSettings['language'],
      organizationName: String(data.organization_name),
      organizationType:
        data.organization_type as UserSettings['organizationType'],
      lowStockThreshold: Number(data.low_stock_threshold),
      expiringSoonDays: Number(data.expiring_soon_days),
      nearExpiryDays: Number(data.near_expiry_days),
      updatedAt: String(data.updated_at),
    };
  }
}
