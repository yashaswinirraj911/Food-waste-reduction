import type {
  AnalyticsReport,
  BarcodeLookupResponse,
  ConsumptionRecord,
  HealthStatus,
  NotificationItem,
  ProductInput,
  ProductWithMeta,
  RecommendationBundle,
  UserSettings,
} from '../../shared/types.js';

export class ApiSyncError extends Error {
  readonly status: number;
  readonly storageMode?: string;

  constructor(message: string, status: number, storageMode?: string) {
    super(message);
    this.name = 'ApiSyncError';
    this.status = status;
    this.storageMode = storageMode;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    throw new ApiSyncError(
      err instanceof Error
        ? `Network connection error: ${err.message}`
        : 'Unable to reach backend API server.',
      0,
    );
  }

  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;

  if (!response.ok) {
    throw new ApiSyncError(
      typeof data.error === 'string'
        ? data.error
        : `Server returned HTTP ${response.status}`,
      response.status,
      typeof data.storageMode === 'string' ? data.storageMode : undefined,
    );
  }

  return data as T;
}

export const api = {
  async getHealth(): Promise<HealthStatus> {
    const response = await fetch('/api/health');
    const data = (await response.json().catch(() => null)) as HealthStatus | null;
    if (!data) {
      return {
        status: 'error',
        storageMode: 'local',
        databaseName: 'Backend Unreachable',
        message: 'Failed to reach API server',
        error: `HTTP ${response.status}`,
        timestamp: new Date().toISOString(),
      };
    }
    return data;
  },

  async listProducts(): Promise<ProductWithMeta[]> {
    const data = await requestJson<{ products: ProductWithMeta[] }>(
      '/api/products',
    );
    return data.products;
  },

  async findByBarcode(
    code: string,
    refresh = false,
  ): Promise<BarcodeLookupResponse> {
    const qs = refresh ? '?refresh=1' : '';
    return requestJson(`/api/products/barcode/${encodeURIComponent(code)}${qs}`);
  },

  async createProduct(
    input: ProductInput & { allowSeparateBatch?: boolean },
  ): Promise<ProductWithMeta> {
    const data = await requestJson<{ product: ProductWithMeta }>(
      '/api/products',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return data.product;
  },

  async updateProduct(
    id: string,
    input: Partial<ProductInput>,
  ): Promise<ProductWithMeta> {
    const data = await requestJson<{ product: ProductWithMeta }>(
      `/api/products/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      },
    );
    return data.product;
  },

  async deleteProduct(id: string): Promise<void> {
    await requestJson(`/api/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async logProductAction(
    id: string,
    action: 'consume' | 'waste',
    quantity: number,
    notes?: string,
  ): Promise<{ removed: boolean; loggedValueInr: number }> {
    return requestJson(
      `/api/products/${encodeURIComponent(id)}/${action}`,
      {
        method: 'POST',
        body: JSON.stringify({ quantity, notes }),
      },
    );
  },

  async getConsumptionHistory(
    startDate?: string,
    endDate?: string,
  ): Promise<ConsumptionRecord[]> {
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await requestJson<{ history: ConsumptionRecord[] }>(
      `/api/consumption${qs}`,
    );
    return data.history;
  },

  async getNotifications(): Promise<NotificationItem[]> {
    const data = await requestJson<{ notifications: NotificationItem[] }>(
      '/api/notifications',
    );
    return data.notifications;
  },

  async markNotificationRead(id: string): Promise<void> {
    await requestJson(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    });
  },

  async markAllNotificationsRead(): Promise<void> {
    await requestJson('/api/notifications/read-all', {
      method: 'POST',
    });
  },

  async getSettings(): Promise<UserSettings> {
    const data = await requestJson<{ settings: UserSettings }>('/api/settings');
    return data.settings;
  },

  async updateSettings(
    partial: Partial<Omit<UserSettings, 'id' | 'updatedAt'>>,
  ): Promise<UserSettings> {
    const data = await requestJson<{ settings: UserSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(partial),
    });
    return data.settings;
  },

  async getAnalytics(
    startDate?: string,
    endDate?: string,
  ): Promise<AnalyticsReport> {
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await requestJson<{ report: AnalyticsReport }>(
      `/api/analytics${qs}`,
    );
    return data.report;
  },

  async getRecommendations(): Promise<RecommendationBundle> {
    const data = await requestJson<{ recommendations: RecommendationBundle }>(
      '/api/recommendations',
    );
    return data.recommendations;
  },
};
