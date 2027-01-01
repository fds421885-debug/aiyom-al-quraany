import React, { useState } from 'react';
import {
  bulkDisableConfirmText,
  fetchBulkDisable,
  formatBulkDisableResult,
  type BulkDisableAccount,
} from '../lib/motherSync';
import { runMotherSync } from '../hooks/useMotherSync';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { readMotherCreator, type MotherScopeProps } from './MotherLinkButtons';

/**
 * «تعطيل المحدد» toolbar for the accounts sections (platform manager
 * accounts, restricted/scoped accounts, complex staff accounts).
 *
 * The caller owns the selection and passes ONLY the accounts the
 * logged-in user may manage (role ceiling/scope, never himself — see
 * canBulkDisableAccount); ineligible rows render a disabled checkbox.
 * Disabling happens in القاعدة الأساسية only (mother is the source of
 * truth, nothing is disabled locally): one bulk-disable call with the
 * logged-in creator payload, an honest partial-failure message, then
 * the selection clears and the lists refresh (immediate mother sync
 * poll + the screen's own reload) so disabled accounts disappear per
 * the existing rules. No navigation — the exact tab/URL state stays.
 */
interface BulkDisableToolbarProps {
  /** Eligible selected accounts only. */
  selectedAccounts: BulkDisableAccount[];
  /** Screen scope completing the creator payload (complex/mosque). */
  creatorScope?: MotherScopeProps;
  /** Role used only if the session creator snapshot has none. */
  creatorRoleFallback?: string;
  /** Select-all-visible checkbox (eligible filtered accounts). */
  selectAll?: {
    checked: boolean;
    disabled?: boolean;
    onChange: (checked: boolean) => void;
  };
  onClearSelection: () => void;
  onRefresh?: () => Promise<void> | void;
  onShowToast: (toast: ToastMessage) => void;
}

export const BulkDisableToolbar: React.FC<BulkDisableToolbarProps> = ({
  selectedAccounts,
  creatorScope = {},
  creatorRoleFallback,
  selectAll,
  onClearSelection,
  onRefresh,
  onShowToast,
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const count = selectedAccounts.length;

  const refreshLists = async () => {
    // Immediate mother sync (the 20s poll also runs) + screen reload:
    // disabled people drop out of the merged active lists.
    await runMotherSync(true).catch(() => undefined);
    await onRefresh?.();
  };

  const handleConfirm = async () => {
    if (busy || count === 0) return;
    setBusy(true);
    try {
      const stored = readMotherCreator(creatorScope);
      const creator =
        !stored.role && creatorRoleFallback
          ? { ...stored, role: creatorRoleFallback }
          : stored;
      const result = await fetchBulkDisable(creator, selectedAccounts);
      const message = formatBulkDisableResult(result);
      onShowToast({ type: message.type, text: message.text });
      setConfirmOpen(false);
      onClearSelection();
      await refreshLists();
    } catch (e) {
      // Total failure: nothing was disabled locally either; keep the
      // selection so the user can retry, and show the real error.
      onShowToast({
        type: 'error',
        text:
          e instanceof Error && e.message
            ? e.message
            : 'تعذّر تعطيل الحسابات المحددة في القاعدة الأساسية.',
      });
      setConfirmOpen(false);
      await refreshLists();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-low">
        <div className="flex flex-wrap items-center gap-3">
          {selectAll && (
            <label className="inline-flex min-h-[40px] items-center gap-2 font-label text-label-md text-light-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={selectAll.checked}
                disabled={selectAll.disabled || busy}
                onChange={(e) => selectAll.onChange(e.target.checked)}
                aria-label="تحديد كل الحسابات الظاهرة"
                className="rounded-sm accent-[#004352]"
              />
              <span>تحديد الكل الظاهر</span>
            </label>
          )}
          <span className="font-label text-label-md text-light-primary">
            تم تحديد {count} حساب
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || count === 0}
            onClick={onClearSelection}
            className="inline-flex min-h-[40px] items-center px-3 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container font-label text-label-sm disabled:opacity-60"
          >
            إلغاء التحديد
          </button>
          <button
            type="button"
            disabled={busy || count === 0}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 px-4 py-1.5 rounded-sm bg-light-error text-white hover:opacity-90 font-label text-label-md disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">block</span>
            <span>{busy ? 'جارٍ التعطيل…' : `تعطيل المحدد${count ? ` (${count})` : ''}`}</span>
          </button>
        </div>
      </div>

      <ConfirmModal
        open={confirmOpen}
        title="تأكيد تعطيل الحسابات المحددة"
        description={bulkDisableConfirmText(selectedAccounts)}
        confirmLabel="تعطيل"
        isBusy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirm()}
      />
    </>
  );
};
