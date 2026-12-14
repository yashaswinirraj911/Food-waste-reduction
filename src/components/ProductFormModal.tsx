import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { FOOD_CATEGORIES, STORAGE_CONDITIONS, toIsoDate } from '../../shared/domain.js';
import type {
  FoodCategory,
  ProductInput,
  ProductWithMeta,
  StorageCondition,
} from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';

interface ProductFormModalProps {
  isOpen: boolean;
  initialProduct?: ProductWithMeta | null;
  initialBarcode?: string | null;
  prefillData?: Partial<ProductInput> | null;
  onClose: () => void;
  onSave: (input: ProductInput, editId?: string) => Promise<void>;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  initialProduct,
  initialBarcode,
  prefillData,
  onClose,
  onSave,
}) => {
  const { t } = useTranslation();

  const [name, setName] = useState('');
  const [category, setCategory] = useState<FoodCategory>('Vegetables');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('pcs');
  const [purchaseDate, setPurchaseDate] = useState(toIsoDate());
  const [expiryDate, setExpiryDate] = useState(toIsoDate());
  const [purchasePrice, setPurchasePrice] = useState('100');
  const [barcode, setBarcode] = useState('');
  const [storageCondition, setStorageCondition] =
    useState<StorageCondition>('refrigerated');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialProduct) {
      setName(initialProduct.name);
      setCategory(initialProduct.category);
      setQuantity(String(initialProduct.quantity));
      setUnit(initialProduct.unit);
      setPurchaseDate(initialProduct.purchaseDate);
      setExpiryDate(initialProduct.expiryDate);
      setPurchasePrice(String(initialProduct.purchasePrice));
      setBarcode(initialProduct.barcode ?? '');
      setStorageCondition(initialProduct.storageCondition);
      setNotes(initialProduct.notes ?? '');
    } else {
      const today = new Date();
      const plusFive = new Date(today);
      plusFive.setDate(plusFive.getDate() + 5);
      const fromScanner = Boolean(prefillData || initialBarcode);
      setName(prefillData?.name ?? '');
      setCategory(prefillData?.category ?? 'Vegetables');
      setQuantity(
        prefillData?.quantity !== undefined ? String(prefillData.quantity) : '1',
      );
      setUnit(prefillData?.unit ?? 'pcs');
      setPurchaseDate(prefillData?.purchaseDate ?? toIsoDate(today));
      setExpiryDate(
        prefillData?.expiryDate ?? (fromScanner ? '' : toIsoDate(plusFive)),
      );
      setPurchasePrice(
        prefillData?.purchasePrice !== undefined && prefillData.purchasePrice > 0
          ? String(prefillData.purchasePrice)
          : fromScanner
            ? ''
            : '100',
      );
      setBarcode(prefillData?.barcode ?? initialBarcode ?? '');
      setStorageCondition(prefillData?.storageCondition ?? 'refrigerated');
      setNotes(prefillData?.notes ?? '');
    }
  }, [isOpen, initialProduct, initialBarcode, prefillData]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const qtyNum = Number(quantity);
    const priceNum = Number(purchasePrice);
    if (!name.trim()) {
      setError('Product name is required.');
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum < 0) {
      setError('Quantity must be 0 or greater.');
      return;
    }
    if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      setError('Expiry date is required.');
      return;
    }
    if (purchasePrice.trim() === '' || !Number.isFinite(priceNum) || priceNum < 0) {
      setError('Price (INR) must be 0 or greater.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          name: name.trim(),
          category,
          quantity: qtyNum,
          unit: unit.trim() || 'pcs',
          purchaseDate,
          expiryDate,
          purchasePrice: priceNum,
          barcode: barcode.trim() || null,
          storageCondition,
          notes: notes.trim() || null,
        },
        initialProduct?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">
            {initialProduct ? t('inv.modal.editTitle') : t('inv.modal.addTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              {t('inv.form.name')} *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              placeholder="e.g. Nandini Milk / Fresh Tomatoes"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('inv.form.category')}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FoodCategory)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              >
                {FOOD_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t(`cat.${cat}`)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('inv.form.storage')}
              </label>
              <select
                value={storageCondition}
                onChange={(e) =>
                  setStorageCondition(e.target.value as StorageCondition)
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              >
                {STORAGE_CONDITIONS.map((cond) => (
                  <option key={cond} value={cond}>
                    {t(`storage.${cond}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('inv.form.quantity')} *
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('inv.form.unit')}
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
                placeholder="kg, L, pcs"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('inv.form.price')} *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('inv.form.purchaseDate')} *
              </label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {t('inv.form.expiryDate')} *
              </label>
              <input
                type="date"
                required
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              {t('inv.form.barcode')}
            </label>
            <input
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              placeholder="EAN-13 / UPC / QR"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              {t('inv.form.notes')}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {t('inv.form.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? '...' : t('inv.form.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
