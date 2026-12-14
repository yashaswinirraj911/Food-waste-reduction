import React, { useEffect, useState } from 'react';
import { Download, Filter } from 'lucide-react';
import { formatINR } from '../../shared/domain.js';
import type { AnalyticsReport, ConsumptionRecord } from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';

interface ReportsViewProps {
  report: AnalyticsReport | null;
  history: ConsumptionRecord[];
  onApplyDateFilter: (startDate: string, endDate: string) => Promise<void>;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  report,
  history,
  onApplyDateFilter,
}) => {
  const { t } = useTranslation();
  const [startDate, setStartDate] = useState(
    report?.filters.startDate ?? '',
  );
  const [endDate, setEndDate] = useState(report?.filters.endDate ?? '');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!report?.filters) return;
    setStartDate((prev) => prev || report.filters.startDate);
    setEndDate((prev) => prev || report.filters.endDate);
  }, [report?.filters]);

  const handleFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await onApplyDateFilter(startDate, endDate);
    } finally {
      setLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (!report) return;
    const lines: string[] = [];

    lines.push('SECTION,METRIC,VALUE');
    lines.push(
      `Summary,Total Food Purchased (Count),${report.summary.totalPurchasedCount}`,
    );
    lines.push(
      `Summary,Total Food Purchased (INR),${report.summary.totalPurchasedValueInr.toFixed(2)}`,
    );
    lines.push(
      `Summary,Total Food Consumed (Count),${report.summary.totalConsumedCount}`,
    );
    lines.push(
      `Summary,Total Food Consumed (INR),${report.summary.totalConsumedValueInr.toFixed(2)}`,
    );
    lines.push(
      `Summary,Total Food Wasted (Count),${report.summary.totalWastedCount}`,
    );
    lines.push(
      `Summary,Financial Loss Due to Expired/Wasted Food (INR),${report.summary.totalWastedValueInr.toFixed(2)}`,
    );
    lines.push(
      `Summary,Estimated Money Saved (INR),${report.summary.estimatedMoneySavedInr.toFixed(2)}`,
    );
    lines.push(
      `Summary,Waste Reduction Rate (%),${report.summary.wasteReductionRatePct}`,
    );
    lines.push('');

    lines.push(
      'MONTHLY STATISTICS,Month,Purchased (INR),Consumed (INR),Wasted (INR),Money Saved (INR)',
    );
    for (const m of report.monthlyMetrics) {
      lines.push(
        `Monthly,${escapeCsvCell(m.month)},${m.purchasedValueInr.toFixed(2)},${m.consumedValueInr.toFixed(2)},${m.wastedValueInr.toFixed(2)},${m.moneySavedInr.toFixed(2)}`,
      );
    }
    lines.push('');

    lines.push(
      'CATEGORY ANALYSIS,Category,Active Items,Inventory Value (INR),Wasted Value (INR)',
    );
    for (const c of report.categoryDistribution) {
      lines.push(
        `Category,${escapeCsvCell(c.category)},${c.count},${c.valueInr.toFixed(2)},${c.wastedValueInr.toFixed(2)}`,
      );
    }
    lines.push('');

    lines.push(
      'HISTORY LOG,Date,Product,Category,Action,Quantity,Unit,Value (INR),Notes',
    );
    for (const h of history) {
      lines.push(
        `Log,${escapeCsvCell(h.eventDate)},${escapeCsvCell(h.productName)},${escapeCsvCell(h.category)},${escapeCsvCell(h.actionType)},${h.quantity},${escapeCsvCell(h.unit)},${h.valueInr.toFixed(2)},${escapeCsvCell(h.notes)}`,
      );
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `freshguard-report-${report.filters.startDate}-to-${report.filters.endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const s = report?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t('rep.title')}
          </h1>
          <p className="mt-1 text-sm text-slate-500">{t('rep.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={!report}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {t('rep.exportCsv')}
        </button>
      </div>

      {/* Date Filter */}
      <form
        onSubmit={handleFilter}
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs"
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            {t('rep.startDate')}
          </label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            {t('rep.endDate')}
          </label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
        >
          <Filter className="h-4 w-4" />
          {t('rep.applyFilter')}
        </button>
      </form>

      {/* Financial Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            {t('rep.totalPurchased')}
          </div>
          <div className="mt-2 text-xl font-bold text-slate-900">
            {formatINR(s?.totalPurchasedValueInr ?? 0)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {s?.totalPurchasedCount ?? 0} {t('chart.items')}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            {t('rep.totalConsumed')}
          </div>
          <div className="mt-2 text-xl font-bold text-emerald-700">
            {formatINR(s?.totalConsumedValueInr ?? 0)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {s?.totalConsumedCount ?? 0} {t('chart.items')}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            {t('rep.totalWasted')}
          </div>
          <div className="mt-2 text-xl font-bold text-rose-600">
            {s?.totalWastedCount ?? 0} {t('chart.items')}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {s?.totalWastedQuantity ?? 0} units logged
          </div>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4 shadow-xs">
          <div className="text-xs font-medium text-rose-700">
            {t('rep.financialLoss')}
          </div>
          <div className="mt-2 text-xl font-bold text-rose-700">
            {formatINR(s?.totalWastedValueInr ?? 0)}
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs">
          <div className="text-xs font-medium text-emerald-800">
            {t('rep.moneySaved')}
          </div>
          <div className="mt-2 text-xl font-bold text-emerald-700">
            {formatINR(s?.estimatedMoneySavedInr ?? 0)}
          </div>
        </div>
      </div>

      {/* Monthly & Yearly Tables */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-2">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            {t('rep.monthlyStats')}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3">{t('rep.col.month')}</th>
                  <th className="py-2 pr-3">{t('rep.col.purchased')}</th>
                  <th className="py-2 pr-3">{t('rep.col.consumed')}</th>
                  <th className="py-2 pr-3">{t('rep.col.wasted')}</th>
                  <th className="py-2">{t('rep.col.saved')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.monthlyMetrics ?? []).map((m) => (
                  <tr key={m.month}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {m.month}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {formatINR(m.purchasedValueInr)}
                    </td>
                    <td className="py-2.5 pr-3 text-emerald-700">
                      {formatINR(m.consumedValueInr)}
                    </td>
                    <td className="py-2.5 pr-3 text-rose-600">
                      {formatINR(m.wastedValueInr)}
                    </td>
                    <td className="py-2.5 font-semibold text-emerald-700">
                      {formatINR(m.moneySavedInr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            {t('rep.yearlyStats')}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-2">{t('rep.col.year')}</th>
                  <th className="py-2 pr-2">{t('rep.col.wasted')}</th>
                  <th className="py-2">{t('rep.col.saved')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.yearlySummary ?? []).map((y) => (
                  <tr key={y.year}>
                    <td className="py-2.5 pr-2 font-semibold text-slate-900">
                      {y.year}
                    </td>
                    <td className="py-2.5 pr-2 text-rose-600">
                      {formatINR(y.wastedValueInr)}
                    </td>
                    <td className="py-2.5 font-semibold text-emerald-700">
                      {formatINR(y.moneySavedInr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Category-Wise Waste Analysis */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold text-slate-900">
          {t('rep.categoryWaste')}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(report?.categoryDistribution ?? []).map((cat) => (
            <div
              key={cat.category}
              className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
            >
              <div className="text-sm font-semibold text-slate-900">
                {t(`cat.${cat.category}`)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {cat.count} {t('chart.items')} · {formatINR(cat.valueInr)}
              </div>
              <div className="mt-1.5 text-xs font-semibold text-rose-600">
                {t('rep.col.wasted')}: {formatINR(cat.wastedValueInr)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Consumption & Waste History Log */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold text-slate-900">
          {t('rep.historyLog')}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs font-semibold text-slate-500 uppercase">
              <tr>
                <th className="py-2 pr-3">{t('rep.col.date')}</th>
                <th className="py-2 pr-3">{t('inv.col.product')}</th>
                <th className="py-2 pr-3">{t('inv.col.category')}</th>
                <th className="py-2 pr-3">{t('rep.col.action')}</th>
                <th className="py-2 pr-3">{t('inv.col.qty')}</th>
                <th className="py-2">{t('inv.col.price')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.slice(0, 20).map((row) => (
                <tr key={row.id}>
                  <td className="py-2.5 pr-3 text-slate-600">
                    {row.eventDate}
                  </td>
                  <td className="py-2.5 pr-3 font-medium text-slate-900">
                    {row.productName}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">
                    {t(`cat.${row.category}`)}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        row.actionType === 'consumed'
                          ? 'bg-emerald-50 text-emerald-700'
                          : row.actionType === 'wasted'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-sky-50 text-sky-700'
                      }`}
                    >
                      {t(`chart.${row.actionType}`)}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700">
                    {row.quantity} {row.unit}
                  </td>
                  <td className="py-2.5 font-semibold text-slate-900">
                    {formatINR(row.valueInr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
