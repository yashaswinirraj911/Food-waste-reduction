import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { FOOD_CATEGORIES, STORAGE_CONDITIONS, formatINR } from '../../shared/domain.js';
import type {
  ExpiryStatus,
  FoodCategory,
  ProductWithMeta,
  StorageCondition,
} from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';
import { ExpiryStatusBadge } from './StatusBadge.js';

interface InventoryViewProps {
  products: ProductWithMeta[];
  onAdd: () => void;
  onEdit: (p: ProductWithMeta) => void;
  onView: (p: ProductWithMeta) => void;
  onDelete: (p: ProductWithMeta) => Promise<void>;
  onConsume: (p: ProductWithMeta) => Promise<void>;
  onWaste: (p: ProductWithMeta) => Promise<void>;
}

const EXPIRY_STATUSES: ExpiryStatus[] = [
  'Fresh',
  'Expiring Soon',
  'Near Expiry',
  'Expired',
];

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  onAdd,
  onEdit,
  onView,
  onDelete,
  onConsume,
  onWaste,
}) => {
  const { t } = useTranslation();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FoodCategory | 'all'>(
    'all',
  );
  const [statusFilter, setStatusFilter] = useState<ExpiryStatus | 'all'>('all');
  const [storageFilter, setStorageFilter] = useState<StorageCondition | 'all'>(
    'all',
  );
  const [sortBy, setSortBy] = useState<'expiry' | 'price' | 'name'>('expiry');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (categoryFilter !== 'all' && p.category !== categoryFilter)
          return false;
        if (statusFilter !== 'all' && p.expiryStatus !== statusFilter)
          return false;
        if (storageFilter !== 'all' && p.storageCondition !== storageFilter)
          return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.barcode ?? '').toLowerCase().includes(q) ||
          (p.notes ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'price') return b.purchasePrice - a.purchasePrice;
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        return a.daysRemaining - b.daysRemaining;
      });
  }, [products, search, categoryFilter, statusFilter, storageFilter, sortBy]);

  const formatDaysBadge = (days: number) => {
    if (days < 0) return t('inv.expiredAgo', { days: Math.abs(days) });
    if (days === 0) return t('inv.expiresToday');
    return t('inv.daysLeft', { days });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t('inv.title')}
          </h1>
          <p className="mt-1 text-sm text-slate-500">{t('inv.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          {t('inv.addBtn')}
        </button>
      </div>

      {/* Filters Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs md:grid-cols-2 xl:grid-cols-5">
        <div className="relative xl:col-span-2">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('inv.searchPlaceholder')}
            className="w-full rounded-xl border border-slate-200 py-2 pr-3.5 pl-10 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) =>
            setCategoryFilter(e.target.value as FoodCategory | 'all')
          }
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
        >
          <option value="all">{t('inv.filterCategory')}</option>
          {FOOD_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {t(`cat.${cat}`)}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as ExpiryStatus | 'all')
          }
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
        >
          <option value="all">{t('inv.filterStatus')}</option>
          {EXPIRY_STATUSES.map((st) => (
            <option key={st} value={st}>
              {t(`expiry.${st}`)}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <select
            value={storageFilter}
            onChange={(e) =>
              setStorageFilter(e.target.value as StorageCondition | 'all')
            }
            className="w-1/2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">{t('inv.filterStorage')}</option>
            {STORAGE_CONDITIONS.map((sc) => (
              <option key={sc} value={sc}>
                {t(`storage.${sc}`)}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'expiry' | 'price' | 'name')
            }
            className="w-1/2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          >
            <option value="expiry">{t('inv.sortExpiry')}</option>
            <option value="price">{t('inv.sortPrice')}</option>
            <option value="name">{t('inv.sortName')}</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {t('inv.empty')}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3.5">{t('inv.col.product')}</th>
                    <th className="px-4 py-3.5">{t('inv.col.category')}</th>
                    <th className="px-4 py-3.5">{t('inv.col.qty')}</th>
                    <th className="px-4 py-3.5">{t('inv.col.purchaseDate')}</th>
                    <th className="px-4 py-3.5">{t('inv.col.expiryDate')}</th>
                    <th className="px-4 py-3.5">{t('inv.col.price')}</th>
                    <th className="px-4 py-3.5">{t('inv.col.status')}</th>
                    <th className="px-4 py-3.5 text-right">
                      {t('inv.col.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => (
                    <tr
                      key={item.id}
                      className="transition hover:bg-emerald-50/20"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-900">
                          {item.name}
                        </div>
                        <div className="text-xs text-slate-400">
                          {t(`storage.${item.storageCondition}`)}
                          {item.barcode ? ` · ${item.barcode}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {t(`cat.${item.category}`)}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-800">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {item.purchaseDate}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="text-slate-800">{item.expiryDate}</div>
                        <div className="text-xs text-slate-400">
                          {formatDaysBadge(item.daysRemaining)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-900">
                        {formatINR(item.purchasePrice)}
                      </td>
                      <td className="px-4 py-3.5">
                        <ExpiryStatusBadge status={item.expiryStatus} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onView(item)}
                            title={t('inv.btn.view')}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onConsume(item)}
                            title={t('inv.btn.consume')}
                            className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onWaste(item)}
                            title={t('inv.btn.waste')}
                            className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50"
                          >
                            <XCircle className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(item)}
                            title={t('inv.btn.edit')}
                            className="rounded-lg p-1.5 text-sky-600 hover:bg-sky-50"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(item)}
                            title={t('inv.btn.delete')}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:hidden">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      {item.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {t(`cat.${item.category}`)} ·{' '}
                      {t(`storage.${item.storageCondition}`)}
                    </p>
                  </div>
                  <ExpiryStatusBadge status={item.expiryStatus} />
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                  <div>
                    <div className="text-slate-400">{t('inv.col.qty')}</div>
                    <div className="font-semibold text-slate-800">
                      {item.quantity} {item.unit}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">{t('inv.col.price')}</div>
                    <div className="font-semibold text-emerald-700">
                      {formatINR(item.purchasePrice)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">
                      {t('inv.col.expiryDate')}
                    </div>
                    <div className="font-semibold text-slate-800">
                      {item.expiryDate}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onView(item)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  >
                    {t('inv.btn.view')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onConsume(item)}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    {t('inv.btn.consume')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onWaste(item)}
                    className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-700"
                  >
                    {t('inv.btn.waste')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(item)}
                    className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  >
                    {t('inv.btn.edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item)}
                    className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700"
                  >
                    {t('inv.btn.delete')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
