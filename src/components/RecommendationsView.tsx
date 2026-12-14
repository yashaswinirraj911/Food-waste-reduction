import React from 'react';
import {
  ChefHat,
  Clock,
  Lightbulb,
  Recycle,
  TrendingDown,
} from 'lucide-react';
import { formatINR } from '../../shared/domain.js';
import type {
  ProductWithMeta,
  RecommendationBundle,
} from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';
import { ExpiryStatusBadge } from './StatusBadge.js';

interface RecommendationsViewProps {
  recommendations: RecommendationBundle | null;
  onViewProduct: (product: ProductWithMeta) => void;
}

export const RecommendationsView: React.FC<RecommendationsViewProps> = ({
  recommendations,
  onViewProduct,
}) => {
  const { t } = useTranslation();

  if (!recommendations) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {t('rec.title')}
        </h1>
        <p className="mt-1 text-sm text-slate-500">{t('rec.subtitle')}</p>
      </div>

      {/* Consume First Row */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
          <Clock className="h-5 w-5 text-amber-600" />
          {t('rec.section.consumeFirst')}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {recommendations.consumeFirst.map((item) => (
            <div
              key={item.id}
              onClick={() => onViewProduct(item)}
              className="cursor-pointer rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 transition hover:border-emerald-300"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-slate-900">{item.name}</div>
                <ExpiryStatusBadge status={item.expiryStatus} />
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {item.quantity} {item.unit} · {formatINR(item.purchasePrice)} ·{' '}
                {item.daysRemaining === 0
                  ? t('inv.expiresToday')
                  : t('inv.daysLeft', { days: item.daysRemaining })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recipe Suggestions from Available Ingredients */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
          <ChefHat className="h-5 w-5 text-emerald-600" />
          {t('rec.section.recipes')}
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {recommendations.recipes.map((recipe) => (
            <div
              key={recipe.id}
              className="rounded-xl border border-emerald-100 bg-emerald-50/30 p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-slate-900">
                  {t(recipe.titleKey)}
                </h3>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-emerald-700 shadow-2xs">
                  {t('rec.prepTime', { min: recipe.prepMinutes })}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {t(recipe.descriptionKey)}
              </p>
              <div className="mt-3">
                <div className="mb-1 text-[11px] font-semibold text-emerald-800">
                  {t('rec.matchedIngredients')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {recipe.matchedProducts.map((mp) => (
                    <span
                      key={mp.id}
                      className="rounded-lg border border-emerald-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700"
                    >
                      {mp.name} ({mp.daysRemaining}d)
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Leftover Ideas + Frequently Wasted Categories */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
            <Recycle className="h-5 w-5 text-emerald-600" />
            {t('rec.section.leftovers')}
          </h2>
          <div className="space-y-3">
            {recommendations.leftoverTips.map((tip) => (
              <div
                key={tip.id}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
              >
                <div className="text-sm font-semibold text-slate-900">
                  {t(tip.titleKey)}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {t(tip.detailKey)}
                </p>
                {tip.applicableProducts.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {tip.applicableProducts.map((name) => (
                      <span
                        key={name}
                        className="rounded bg-emerald-100/70 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
              <TrendingDown className="h-5 w-5 text-rose-600" />
              {t('rec.section.wastedCats')}
            </h2>
            <div className="space-y-2.5">
              {recommendations.frequentlyWastedCategories.map((insight) => (
                <div
                  key={insight.category}
                  className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">
                      {t(`cat.${insight.category}`)}
                    </span>
                    <span className="text-xs font-semibold text-rose-700">
                      {t('rec.wastedEvents', {
                        count: insight.wastedCount,
                        amount: formatINR(insight.wastedValueInr),
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {t(insight.suggestionKey)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
              <Lightbulb className="h-5 w-5 text-emerald-600" />
              {t('rec.section.futureTips')}
            </h2>
            <div className="space-y-2.5">
              {recommendations.reductionTips.map((tip) => (
                <div
                  key={tip.id}
                  className="rounded-xl border border-slate-100 p-3"
                >
                  <div className="text-sm font-semibold text-slate-900">
                    {t(tip.titleKey)}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {t(tip.detailKey)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
