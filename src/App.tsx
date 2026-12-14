import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  Cloud,
  Cpu,
  Database,
  Globe,
  LayoutDashboard,
  Leaf,
  Lightbulb,
  Menu,
  Plus,
  QrCode,
  RefreshCw,
  Settings,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AnalyticsReport,
  ConsumptionRecord,
  HealthStatus,
  Language,
  NotificationItem,
  ProductInput,
  ProductWithMeta,
  RecommendationBundle,
  UserSettings,
} from '../shared/types.js';
import { LanguageProvider, useTranslation } from './i18n/LanguageContext.js';
import { ApiSyncError, api } from './services/api.js';
import { DashboardView, type AppRoute } from './components/DashboardView.js';
import { InventoryView } from './components/InventoryView.js';
import { ScannerView } from './components/ScannerView.js';
import { PredictionsView } from './components/PredictionsView.js';
import { RecommendationsView } from './components/RecommendationsView.js';
import { ReportsView } from './components/ReportsView.js';
import { NotificationsView } from './components/NotificationsView.js';
import { SettingsView } from './components/SettingsView.js';
import { ProductFormModal } from './components/ProductFormModal.js';
import { ProductDetailModal } from './components/ProductDetailModal.js';

const MainShell: React.FC = () => {
  const { t, language, setLanguageLocal } = useTranslation();

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [products, setProducts] = useState<ProductWithMeta[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [history, setHistory] = useState<ConsumptionRecord[]>([]);
  const [recommendations, setRecommendations] =
    useState<RecommendationBundle | null>(null);

  // Modals
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductWithMeta | null>(
    null,
  );
  const [prefillBarcode, setPrefillBarcode] = useState<string | null>(null);
  const [prefillProduct, setPrefillProduct] =
    useState<Partial<ProductInput> | null>(null);
  const [detailProduct, setDetailProduct] = useState<ProductWithMeta | null>(
    null,
  );

  const refreshAll = useCallback(
    async (reportStart?: string, reportEnd?: string) => {
      setSyncError(null);
      try {
        const healthStatus = await api.getHealth();
        setHealth(healthStatus);
        if (healthStatus.status === 'error') {
          setSyncError(
            healthStatus.error || healthStatus.message || 'Sync error',
          );
          setLoading(false);
          return;
        }

        const [prods, notifs, sett, rep, hist, recs] = await Promise.all([
          api.listProducts(),
          api.getNotifications(),
          api.getSettings(),
          api.getAnalytics(reportStart, reportEnd),
          api.getConsumptionHistory(reportStart, reportEnd),
          api.getRecommendations(),
        ]);

        setProducts(prods);
        setNotifications(notifs);
        setSettings(sett);
        setReport(rep);
        setHistory(hist);
        setRecommendations(recs);
        if (sett.language && sett.language !== language) {
          setLanguageLocal(sett.language);
        }
      } catch (err) {
        const msg =
          err instanceof ApiSyncError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Database synchronization error';
        setSyncError(msg);
      } finally {
        setLoading(false);
      }
    },
    [language, setLanguageLocal],
  );

  useEffect(() => {
    void refreshAll();
    // Only run initial fetch on mount; language changes are pushed explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLanguageChange = async (newLang: Language) => {
    setLanguageLocal(newLang);
    try {
      const updated = await api.updateSettings({ language: newLang });
      setSettings(updated);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Failed to save language preference',
      );
    }
  };

  const handleSaveProduct = async (input: ProductInput, editId?: string) => {
    if (editId) {
      await api.updateProduct(editId, input);
    } else {
      await api.createProduct(input);
    }
    await refreshAll();
  };

  const handleDeleteProduct = async (product: ProductWithMeta) => {
    if (!window.confirm(t('inv.confirmDelete', { name: product.name }))) {
      return;
    }
    try {
      await api.deleteProduct(product.id);
      await refreshAll();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleLogAction = async (
    product: ProductWithMeta,
    action: 'consume' | 'waste',
  ) => {
    const raw = window.prompt(
      t('inv.consumePrompt', { unit: product.unit }),
      String(product.quantity),
    );
    if (raw === null) return;
    const qty = Number(raw);
    if (!Number.isFinite(qty) || qty <= 0 || qty > product.quantity) {
      window.alert(`Please enter a number between 0 and ${product.quantity}.`);
      return;
    }
    try {
      await api.logProductAction(product.id, action, qty);
      await refreshAll();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleSaveSettings = async (
    partial: Partial<Omit<UserSettings, 'id' | 'updatedAt'>>,
  ) => {
    if (partial.language) {
      setLanguageLocal(partial.language);
    }
    const updated = await api.updateSettings(partial);
    setSettings(updated);
    await refreshAll();
  };

  const handleMarkRead = async (id: string) => {
    await api.markNotificationRead(id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
  };

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const navItems: Array<{
    id: AppRoute;
    labelKey: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard },
    { id: 'inventory', labelKey: 'nav.inventory', icon: Boxes },
    { id: 'scanner', labelKey: 'nav.scanner', icon: QrCode },
    { id: 'predictions', labelKey: 'nav.predictions', icon: Sparkles },
    { id: 'recommendations', labelKey: 'nav.recommendations', icon: Lightbulb },
    { id: 'reports', labelKey: 'nav.reports', icon: BarChart3 },
    {
      id: 'notifications',
      labelKey: 'nav.notifications',
      icon: Bell,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
    { id: 'settings', labelKey: 'nav.settings', icon: Settings },
  ];

  const navigateTo = (target: AppRoute) => {
    setRoute(target);
    setMobileMenuOpen(false);
  };

  const openAddModal = (barcode?: string, prefill?: Partial<ProductInput>) => {
    setEditingProduct(null);
    setPrefillBarcode(barcode ?? null);
    setPrefillProduct(prefill ?? null);
    setFormModalOpen(true);
  };

  const openEditModal = (product: ProductWithMeta) => {
    setEditingProduct(product);
    setPrefillBarcode(null);
    setPrefillProduct(null);
    setFormModalOpen(true);
  };

  return (
    <div className="flex min-h-screen bg-[#f6faf7] text-slate-900">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200/80 bg-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Leaf className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-base font-bold leading-tight text-slate-900">
                {t('app.name')}
              </div>
              <div className="text-[11px] font-medium text-emerald-700">
                {t('app.tagline')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-emerald-50 font-semibold text-emerald-800 shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 ${
                      active ? 'text-emerald-600' : 'text-slate-400'
                    }`}
                  />
                  {t(item.labelKey)}
                </span>
                {item.badge !== undefined && (
                  <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-4">
          <div className="rounded-xl bg-emerald-50/70 p-3 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
              <Cpu className="h-3.5 w-3.5 text-emerald-600" />
              {settings?.organizationName || 'FreshGuard'}
            </div>
            <div className="mt-1 text-[11px] text-emerald-700">
              INR (₹) · {language.toUpperCase()}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* DB Connection Pill */}
            <div
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium sm:inline-flex ${
                health?.status === 'connected' && !syncError
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              {syncError || health?.status === 'error' ? (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  {t('status.syncError')}
                </>
              ) : health?.storageMode === 'supabase' ? (
                <>
                  <Cloud className="h-3.5 w-3.5" />
                  {t('status.connectedSupabase')}
                </>
              ) : (
                <>
                  <Database className="h-3.5 w-3.5" />
                  {t('status.connectedLocal')}
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Language Switcher */}
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5">
              <Globe className="h-3.5 w-3.5 text-emerald-600" />
              <select
                aria-label={t('topbar.language')}
                value={language}
                onChange={(e) =>
                  void handleLanguageChange(e.target.value as Language)
                }
                className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none"
              >
                <option value="en">English</option>
                <option value="ta">தமிழ் (Tamil)</option>
                <option value="te">తెలుగు (Telugu)</option>
                <option value="kn">ಕನ್ನಡ (Kannada)</option>
                <option value="ml">മലയാളം (Malayalam)</option>
                <option value="hi">हिन्दी (Hindi)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => navigateTo('notifications')}
              className="relative rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              aria-label={t('nav.notifications')}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateTo('scanner')}
              className="hidden items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 md:inline-flex"
            >
              <QrCode className="h-3.5 w-3.5" />
              {t('topbar.quickScan')}
            </button>

            <button
              type="button"
              onClick={() => openAddModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('topbar.quickAdd')}</span>
            </button>
          </div>
        </header>

        {/* Explicit Sync Failure Banner (Never silently falls back to local-only) */}
        {syncError && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-6 py-3 text-sm text-rose-800">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{t('status.syncErrorBanner', { error: syncError })}</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('status.retrySync')}
            </button>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {loading ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">
              <RefreshCw className="mr-2 h-4 w-4 animate-spin text-emerald-600" />
              Loading FreshGuard...
            </div>
          ) : (
            <>
              {route === 'dashboard' && (
                <DashboardView
                  products={products}
                  report={report}
                  notifications={notifications}
                  onNavigate={navigateTo}
                  onOpenAddProduct={() => openAddModal()}
                  onViewProduct={setDetailProduct}
                />
              )}

              {route === 'inventory' && (
                <InventoryView
                  products={products}
                  onAdd={() => openAddModal()}
                  onEdit={openEditModal}
                  onView={setDetailProduct}
                  onDelete={handleDeleteProduct}
                  onConsume={(p) => handleLogAction(p, 'consume')}
                  onWaste={(p) => handleLogAction(p, 'waste')}
                />
              )}

              {route === 'scanner' && (
                <ScannerView
                  onAddProductWithBarcode={(code, prefill) =>
                    openAddModal(code, prefill)
                  }
                  onViewProduct={setDetailProduct}
                  onProductSaved={() => refreshAll()}
                />
              )}

              {route === 'predictions' && (
                <PredictionsView
                  products={products}
                  onViewProduct={setDetailProduct}
                />
              )}

              {route === 'recommendations' && (
                <RecommendationsView
                  recommendations={recommendations}
                  onViewProduct={setDetailProduct}
                />
              )}

              {route === 'reports' && (
                <ReportsView
                  report={report}
                  history={history}
                  onApplyDateFilter={async (s, e) => {
                    await refreshAll(s, e);
                  }}
                />
              )}

              {route === 'notifications' && (
                <NotificationsView
                  notifications={notifications}
                  onMarkRead={handleMarkRead}
                  onMarkAllRead={handleMarkAllRead}
                />
              )}

              {route === 'settings' && (
                <SettingsView
                  settings={settings}
                  health={health}
                  onSaveSettings={handleSaveSettings}
                  onRefreshHealth={() => refreshAll()}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Add / Edit Product Modal */}
      <ProductFormModal
        isOpen={formModalOpen}
        initialProduct={editingProduct}
        initialBarcode={prefillBarcode}
        prefillData={prefillProduct}
        onClose={() => setFormModalOpen(false)}
        onSave={handleSaveProduct}
      />

      {/* Product Detail Modal */}
      <ProductDetailModal
        product={detailProduct}
        onClose={() => setDetailProduct(null)}
        onEdit={openEditModal}
        onConsume={(p) => void handleLogAction(p, 'consume')}
        onWaste={(p) => void handleLogAction(p, 'waste')}
      />
    </div>
  );
};

export function App() {
  return (
    <LanguageProvider>
      <MainShell />
    </LanguageProvider>
  );
}

export default App;
