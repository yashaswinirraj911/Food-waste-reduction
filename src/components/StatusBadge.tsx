import React from 'react';
import type { ExpiryStatus, PredictionResult } from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';

export const ExpiryStatusBadge: React.FC<{ status: ExpiryStatus }> = ({
  status,
}) => {
  const { t } = useTranslation();

  const styles: Record<ExpiryStatus, string> = {
    Fresh: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    'Expiring Soon': 'bg-amber-50 text-amber-700 border-amber-200',
    'Near Expiry': 'bg-orange-50 text-orange-700 border-orange-200',
    Expired: 'bg-rose-50 text-rose-700 border-rose-200',
  };

  const dots: Record<ExpiryStatus, string> = {
    Fresh: 'bg-emerald-500',
    'Expiring Soon': 'bg-amber-500',
    'Near Expiry': 'bg-orange-500',
    Expired: 'bg-rose-500',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dots[status]}`} />
      {t(`expiry.${status}`)}
    </span>
  );
};

export const RiskBadge: React.FC<{
  risk: PredictionResult['riskLevel'];
  label: string;
}> = ({ risk, label }) => {
  const styles: Record<PredictionResult['riskLevel'], string> = {
    low: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    medium: 'bg-sky-50 text-sky-700 border-sky-200',
    high: 'bg-orange-50 text-orange-700 border-orange-200',
    critical: 'bg-rose-50 text-rose-700 border-rose-200',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${styles[risk]}`}
    >
      {label}
    </span>
  );
};
