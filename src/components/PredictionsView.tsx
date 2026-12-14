import React from 'react';
import { AlertTriangle, Cpu, ShieldCheck, Sparkles } from 'lucide-react';
import { formatINR } from '../../shared/domain.js';
import type { ProductWithMeta } from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';
import { ExpiryStatusBadge, RiskBadge } from './StatusBadge.js';

interface PredictionsViewProps {
  products: ProductWithMeta[];
  onViewProduct: (product: ProductWithMeta) => void;
}

export const PredictionsView: React.FC<PredictionsViewProps> = ({
  products,
  onViewProduct,
}) => {
  const { t } = useTranslation();

  const sortedByUrgency = [...products].sort((a, b) => {
    if (a.daysRemaining < 0 && b.daysRemaining >= 0) return 1;
    if (b.daysRemaining < 0 && a.daysRemaining >= 0) return -1;
    return a.prediction.consumeFirstPriority - b.prediction.consumeFirstPriority;
  });

  const earlyWarningCount = products.filter(
    (p) => p.prediction.earlyWarning,
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t('pred.title')}
          </h1>
          <p className="mt-1 text-sm text-slate-500">{t('pred.subtitle')}</p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800">
          <AlertTriangle className="h-4 w-4" />
          {t('pred.earlyWarnings')}: {earlyWarningCount}
        </div>
      </div>

      {/* Explainability & ML-Ready Architecture Banner */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
        <div className="flex items-start gap-3">
          <Cpu className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          <div>
            <h2 className="text-sm font-semibold text-emerald-950">
              {t('pred.mlBannerTitle')}
            </h2>
            <p className="mt-1 text-xs text-emerald-900/90">
              {t('pred.disclaimer')}
            </p>
          </div>
        </div>
      </div>

      {/* Consume-First Priority Cards */}
      <div>
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
          <Sparkles className="h-4 w-4 text-emerald-600" />
          {t('pred.consumeFirstQueue')}
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sortedByUrgency.map((item) => (
            <div
              key={item.id}
              onClick={() => onViewProduct(item)}
              className="cursor-pointer rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition hover:border-emerald-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  {item.daysRemaining >= 0 && (
                    <span className="mb-1.5 inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                      {t('pred.priorityRank', {
                        rank: item.prediction.consumeFirstPriority,
                      })}
                    </span>
                  )}
                  <h3 className="font-semibold text-slate-900">{item.name}</h3>
                  <p className="text-xs text-slate-500">
                    {t(`cat.${item.category}`)} ·{' '}
                    {t(`storage.${item.storageCondition}`)}
                  </p>
                </div>
                <ExpiryStatusBadge status={item.expiryStatus} />
              </div>

              <div className="mt-4">
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600">
                    {t('pred.score')}
                  </span>
                  <RiskBadge
                    risk={item.prediction.riskLevel}
                    label={t(
                      `pred.level.${item.prediction.predictedFreshness}`,
                    )}
                  />
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${
                        item.prediction.freshnessScore >= 70
                          ? 'bg-emerald-500'
                          : item.prediction.freshnessScore >= 40
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                      }`}
                      style={{ width: `${item.prediction.freshnessScore}%` }}
                    />
                  </div>
                  <span className="text-xs font-bold text-slate-700">
                    {item.prediction.freshnessScore}%
                  </span>
                </div>
              </div>

              <div className="mt-3 space-y-1 text-xs text-slate-600">
                <div className="flex items-center gap-1.5 font-medium text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  {t(item.prediction.recommendedActionKey)}
                </div>
                <div className="text-slate-400">
                  {t('pred.effectiveDays', {
                    days: item.prediction.effectiveDaysRemaining,
                  })}{' '}
                  · {formatINR(item.purchasePrice)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
