import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Database, RefreshCw, Save, WifiOff } from 'lucide-react';
import type {
  HealthStatus,
  Language,
  OrganizationType,
  UserSettings,
} from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';

interface SettingsViewProps {
  settings: UserSettings | null;
  health: HealthStatus | null;
  onSaveSettings: (
    partial: Partial<Omit<UserSettings, 'id' | 'updatedAt'>>,
  ) => Promise<void>;
  onRefreshHealth: () => Promise<void>;
}

function parseThreshold(raw: string, min: number, fallback: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? Math.max(min, Math.trunc(parsed)) : fallback;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  health,
  onSaveSettings,
  onRefreshHealth,
}) => {
  const { t, language } = useTranslation();

  const [orgName, setOrgName] = useState(settings?.organizationName ?? '');
  const [orgType, setOrgType] = useState<OrganizationType>(
    settings?.organizationType ?? 'household',
  );
  const [selectedLang, setSelectedLang] = useState<Language>(language);
  const [expiringSoonDays, setExpiringSoonDays] = useState(
    String(settings?.expiringSoonDays ?? 5),
  );
  const [nearExpiryDays, setNearExpiryDays] = useState(
    String(settings?.nearExpiryDays ?? 2),
  );
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(settings?.lowStockThreshold ?? 2),
  );
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setOrgName(settings.organizationName);
    setOrgType(settings.organizationType);
    setSelectedLang(settings.language);
    setExpiringSoonDays(String(settings.expiringSoonDays));
    setNearExpiryDays(String(settings.nearExpiryDays));
    setLowStockThreshold(String(settings.lowStockThreshold));
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(false);
    try {
      await onSaveSettings({
        organizationName: orgName,
        organizationType: orgType,
        language: selectedLang,
        expiringSoonDays: parseThreshold(expiringSoonDays, 1, 5),
        nearExpiryDays: parseThreshold(nearExpiryDays, 0, 2),
        lowStockThreshold: parseThreshold(lowStockThreshold, 1, 2),
      });
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {t('set.title')}
        </h1>
        <p className="mt-1 text-sm text-slate-500">{t('set.subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Settings Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-7"
        >
          {savedMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              {t('set.savedToast')}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              {t('set.orgName')}
            </label>
            <input
              type="text"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('set.orgType')}
              </label>
              <select
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as OrganizationType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                <option value="household">Household</option>
                <option value="grocery">Grocery Store</option>
                <option value="supermarket">Supermarket</option>
                <option value="restaurant">Restaurant</option>
                <option value="food_business">Food Business</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('set.language')}
              </label>
              <select
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value as Language)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                <option value="en">English</option>
                <option value="ta">தமிழ் (Tamil)</option>
                <option value="te">తెలుగు (Telugu)</option>
                <option value="kn">ಕನ್ನಡ (Kannada)</option>
                <option value="ml">മലയാളം (Malayalam)</option>
                <option value="hi">हिन्दी (Hindi)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                {t('set.expiringSoonDays')}
              </label>
              <input
                type="number"
                min="1"
                value={expiringSoonDays}
                onChange={(e) => setExpiringSoonDays(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                {t('set.nearExpiryDays')}
              </label>
              <input
                type="number"
                min="0"
                value={nearExpiryDays}
                onChange={(e) => setNearExpiryDays(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                {t('set.lowStock')}
              </label>
              <input
                type="number"
                min="1"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {t('set.save')}
            </button>
          </div>
        </form>

        {/* Database & Cloud Sync Panel */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              {health?.storageMode === 'supabase' ? (
                <Cloud className="h-5 w-5 text-emerald-600" />
              ) : (
                <Database className="h-5 w-5 text-emerald-600" />
              )}
              {t('set.dbCardTitle')}
            </h2>
            <button
              type="button"
              onClick={() => void onRefreshHealth()}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              title={t('status.retrySync')}
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-500">{t('set.dbMode')}</span>
              <span className="font-semibold text-slate-900 uppercase">
                {health?.storageMode ?? 'unknown'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-500">{t('set.dbTarget')}</span>
              <span className="text-right font-medium text-slate-800">
                {health?.databaseName ?? '—'}
              </span>
            </div>

            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs ${
                health?.status === 'connected'
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {health?.status === 'connected' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <div className="font-semibold">{health?.message}</div>
                {health?.error && <div className="mt-1">{health.error}</div>}
              </div>
            </div>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            {t('set.dbInstructions')}
          </p>
        </div>
      </div>
    </div>
  );
};
