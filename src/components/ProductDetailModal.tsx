import React from 'react';
import {
  Barcode,
  Calendar,
  CheckCircle2,
  Package,
  Pencil,
  ShieldAlert,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';
import { formatINR } from '../../shared/domain.js';
import type { ProductWithMeta } from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';
import { ExpiryStatusBadge, RiskBadge } from './StatusBadge.js';

interface ProductDetailModalProps {
  product: ProductWithMeta | null;
  onClose: () => void;
  onEdit: (p: ProductWithMeta) => void;
  onConsume: (p: ProductWithMeta) => void;
  onWaste: (p: ProductWithMeta) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onEdit,
  onConsume,
  onWaste,
}) => {
  const { t } = useTranslation();

  if (!product) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900">
                {product.name}
              </h2>
              <ExpiryStatusBadge status={product.expiryStatus} />
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {t(`cat.${product.category}`)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Package className="h-3.5 w-3.5" />
                {t('inv.col.qty')}
              </div>
              <div className="mt-1 text-base font-semibold text-slate-900">
                {product.quantity} {product.unit}
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="text-xs text-slate-500">{t('inv.col.price')}</div>
              <div className="mt-1 text-base font-semibold text-emerald-700">
                {formatINR(product.purchasePrice)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Calendar className="h-3.5 w-3.5" />
                {t('inv.col.purchaseDate')}
              </div>
              <div className="mt-1 text-sm font-medium text-slate-900">
                {product.purchaseDate}
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Calendar className="h-3.5 w-3.5" />
                {t('inv.col.expiryDate')}
              </div>
              <div className="mt-1 text-sm font-medium text-slate-900">
                {product.expiryDate}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
              <Thermometer className="h-5 w-5 text-emerald-600" />
              <div>
                <div className="text-xs text-slate-500">
                  {t('inv.form.storage')}
                </div>
                <div className="text-sm font-medium text-slate-900">
                  {t(`storage.${product.storageCondition}`)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
              <Barcode className="h-5 w-5 text-slate-500" />
              <div>
                <div className="text-xs text-slate-500">
                  {t('inv.form.barcode')}
                </div>
                <div className="font-mono text-sm font-medium text-slate-900">
                  {product.barcode || '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Explainable Expiry Prediction Breakdown */}
          <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-emerald-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('pred.title')}
                </h3>
              </div>
              <RiskBadge
                risk={product.prediction.riskLevel}
                label={t(`pred.level.${product.prediction.predictedFreshness}`)}
              />
            </div>

            <div className="mt-3 flex items-center gap-4">
              <div className="flex-1">
                <div className="mb-1 flex justify-between text-xs font-medium text-slate-600">
                  <span>{t('pred.score')}</span>
                  <span>{product.prediction.freshnessScore}/100</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full transition-all ${
                      product.prediction.freshnessScore >= 70
                        ? 'bg-emerald-500'
                        : product.prediction.freshnessScore >= 40
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                    style={{ width: `${product.prediction.freshnessScore}%` }}
                  />
                </div>
              </div>
              {product.daysRemaining >= 0 && (
                <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700 shadow-2xs">
                  {t('pred.priorityRank', {
                    rank: product.prediction.consumeFirstPriority,
                  })}
                </span>
              )}
            </div>

            <p className="mt-3 text-xs font-medium text-emerald-900">
              {t(product.prediction.recommendedActionKey)}
            </p>

            <ul className="mt-3 space-y-1.5">
              {product.prediction.factors.map((factor, idx) => (
                <li
                  key={idx}
                  className="rounded-lg bg-white/90 px-3 py-2 text-xs text-slate-700"
                >
                  <span className="font-semibold text-slate-900">
                    {t(factor.factorKey)}:
                  </span>{' '}
                  {t(factor.detailKey, factor.params)}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] text-slate-500">
              {t(product.prediction.modelInfo.disclaimerKey)}
            </p>
          </div>

          {product.notes && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700">
              <span className="font-medium text-slate-900">
                {t('inv.form.notes')}:
              </span>{' '}
              {product.notes}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(product);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Pencil className="h-4 w-4" />
              {t('inv.btn.edit')}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onConsume(product);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              {t('inv.btn.consume')}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onWaste(product);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              {t('inv.btn.waste')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
