import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Clock,
  IndianRupee,
  Leaf,
  Package,
  Plus,
  QrCode,
  ShieldAlert,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatINR } from '../../shared/domain.js';
import type {
  AnalyticsReport,
  NotificationItem,
  ProductWithMeta,
} from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';
import { ExpiryStatusBadge } from './StatusBadge.js';

export type AppRoute =
  | 'dashboard'
  | 'inventory'
  | 'scanner'
  | 'predictions'
  | 'recommendations'
  | 'reports'
  | 'notifications'
  | 'settings';

interface DashboardViewProps {
  products: ProductWithMeta[];
  report: AnalyticsReport | null;
  notifications: NotificationItem[];
  onNavigate: (route: AppRoute) => void;
  onOpenAddProduct: () => void;
  onViewProduct: (product: ProductWithMeta) => void;
}

const PIE_COLORS = [
  '#059669',
  '#10b981',
  '#34d399',
  '#0ea5e9',
  '#f59e0b',
  '#f97316',
  '#8b5cf6',
  '#64748b',
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  products,
  report,
  notifications,
  onNavigate,
  onOpenAddProduct,
  onViewProduct,
}) => {
  const { t } = useTranslation();

  const summary = report?.summary;
  const nearingCount =
    (summary?.expiringSoonCount ?? 0) + (summary?.nearExpiryCount ?? 0);

  const recentlyAdded = [...products]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  const urgentAlerts = notifications
    .filter((n) => n.severity === 'critical' || n.severity === 'warning')
    .slice(0, 5);

  const categoryChartData = (report?.categoryDistribution ?? [])
    .filter((c) => c.count > 0)
    .map((c) => ({
      name: t(`cat.${c.category}`),
      value: c.count,
      valueInr: c.valueInr,
    }));

  const expiryTrendData = (report?.expiryTrends ?? []).map((b) => ({
    label: t(`bucket.${b.bucketKey}`),
    count: b.count,
    valueInr: b.valueInr,
  }));

  const consumptionComparisonData = [
    {
      name: t('chart.purchased'),
      valueInr: summary?.totalPurchasedValueInr ?? 0,
      count: summary?.totalPurchasedCount ?? 0,
    },
    {
      name: t('chart.consumed'),
      valueInr: summary?.totalConsumedValueInr ?? 0,
      count: summary?.totalConsumedCount ?? 0,
    },
    {
      name: t('chart.wasted'),
      valueInr: summary?.totalWastedValueInr ?? 0,
      count: summary?.totalWastedCount ?? 0,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t('dash.title')}
          </h1>
          <p className="mt-1 text-sm text-slate-500">{t('dash.subtitle')}</p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onOpenAddProduct}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            {t('dash.action.addProduct')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('scanner')}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-700 shadow-2xs transition hover:bg-emerald-50"
          >
            <QrCode className="h-4 w-4" />
            {t('dash.action.scanBarcode')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('predictions')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Sparkles className="h-4 w-4 text-emerald-600" />
            {t('dash.action.checkPredictions')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <BarChart3 className="h-4 w-4 text-emerald-600" />
            {t('dash.action.viewReports')}
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">
              {t('dash.kpi.totalProducts')}
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Package className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {summary?.totalProductsInInventory ?? products.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {t('dash.kpi.inventoryValue')}:{' '}
            <span className="font-semibold text-slate-700">
              {formatINR(summary?.inventoryValueInr ?? 0)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">
              {t('dash.kpi.nearingExpiry')}
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Clock className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold text-amber-600">
            {nearingCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {t('dash.kpi.fresh')}:{' '}
            <span className="font-semibold text-emerald-700">
              {summary?.freshCount ?? 0}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">
              {t('dash.kpi.expired')}
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold text-rose-600">
            {summary?.expiredCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {t('dash.kpi.totalWaste')}:{' '}
            <span className="font-semibold text-rose-700">
              {formatINR(summary?.totalWastedValueInr ?? 0)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-emerald-900">
              {t('dash.kpi.moneySaved')}
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <IndianRupee className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-bold text-emerald-700">
            {formatINR(summary?.estimatedMoneySavedInr ?? 0)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-emerald-800">
            <TrendingDown className="h-3.5 w-3.5" />
            <span>
              {t('dash.kpi.wasteReduction')}:{' '}
              <strong>{summary?.wasteReductionRatePct ?? 100}%</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Charts Row 1: Monthly Waste vs Consumed + Money Saved Over Time */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            {t('dash.chart.monthlyWaste')}
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report?.monthlyMetrics ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number) => formatINR(value)}
                  contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                />
                <Legend />
                <Bar
                  dataKey="consumedValueInr"
                  name={t('chart.consumed')}
                  fill="#059669"
                  radius={[6, 6, 0, 0]}
                />
                <Bar
                  dataKey="wastedValueInr"
                  name={t('chart.wasted')}
                  fill="#f43f5e"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            {t('dash.chart.moneySaved')}
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={report?.monthlyMetrics ?? []}>
                <defs>
                  <linearGradient id="savedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number) => formatINR(value)}
                  contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                />
                <Area
                  type="monotone"
                  dataKey="moneySavedInr"
                  name={t('chart.moneySaved')}
                  stroke="#059669"
                  strokeWidth={2.5}
                  fill="url(#savedGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2: Expiry Trends, Category Distribution, Consumption Stats */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            {t('dash.chart.expiryTrends')}
          </h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={expiryTrendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                />
                <Bar
                  dataKey="count"
                  name={t('chart.items')}
                  radius={[6, 6, 0, 0]}
                >
                  {expiryTrendData.map((_, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        idx === 0
                          ? '#f43f5e'
                          : idx === 1
                            ? '#f97316'
                            : idx === 2
                              ? '#f59e0b'
                              : '#10b981'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            {t('dash.chart.categoryDist')}
          </h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categoryChartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {categoryChartData.map((_, idx) => (
                    <Cell
                      key={idx}
                      fill={PIE_COLORS[idx % PIE_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            {t('dash.chart.consumptionStats')}
          </h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={consumptionComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number) => formatINR(value)}
                  contentStyle={{ borderRadius: '12px', borderColor: '#e2e8f0' }}
                />
                <Bar dataKey="valueInr" name="INR ₹" radius={[6, 6, 0, 0]}>
                  <Cell fill="#0ea5e9" />
                  <Cell fill="#059669" />
                  <Cell fill="#f43f5e" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Row: Expiry Alerts & Recently Added Products */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-semibold text-slate-900">
                {t('dash.expiryAlerts')}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
            >
              {t('dash.viewAll')}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {urgentAlerts.length === 0 ? (
            <div className="rounded-xl bg-emerald-50/50 p-4 text-sm text-emerald-800">
              {t('dash.noAlerts')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {urgentAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`flex items-start gap-3 rounded-xl border p-3 ${
                    alert.severity === 'critical'
                      ? 'border-rose-200 bg-rose-50/50'
                      : 'border-amber-200 bg-amber-50/50'
                  }`}
                >
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      alert.severity === 'critical'
                        ? 'text-rose-600'
                        : 'text-amber-600'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900">
                      {t(alert.titleKey)}
                    </div>
                    <div className="text-xs text-slate-600">
                      {t(alert.messageKey, alert.params)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Leaf className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-semibold text-slate-900">
                {t('dash.recentProducts')}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
            >
              {t('dash.viewAll')}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {recentlyAdded.map((item) => (
              <div
                key={item.id}
                onClick={() => onViewProduct(item)}
                className="flex cursor-pointer items-center justify-between gap-3 py-2.5 transition hover:bg-slate-50/70"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900">
                    {item.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {t(`cat.${item.category}`)} · {item.quantity} {item.unit} ·{' '}
                    {formatINR(item.purchasePrice)}
                  </div>
                </div>
                <ExpiryStatusBadge status={item.expiryStatus} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
