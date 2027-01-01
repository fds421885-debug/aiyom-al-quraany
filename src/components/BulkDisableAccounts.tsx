import React, { useEffect, useState } from 'react';
import {
  bulkDisableConfirmText,
  fetchBulkDisableLinkUrl,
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
 * Yawm disables NOTHING in-platform: confirming requests a
 * bulk-disable-link from القاعدة الأساسية and opens its themed
 * disable page listing the selected individuals; pressing «تعطيل»
 * there disables in the mother, sync removes the accounts from Yawm
 * for good (they remain only in the mother), and return_url returns
 * to this exact tab. On link failure the REAL error shows, the blank
 * tab closes, the selection stays for retry — no silent local
 * fallback. Returning to this tab re-syncs so disabled accounts
 * disappear promptly.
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
  // A multi-role person selected from several lists is ONE entry.
  const uniqueSelectedAccounts = [
    ...new Map(
      selectedAccounts.map((a) => [
        String(a.motherPersonId ?? '').trim() || String(a.id ?? '').trim(),
        a,
      ]),
    ).values(),
  ];
  const count = uniqueSelectedAccounts.length;

  // Back on this tab after the mother disable page: re-sync + reload
  // so accounts disabled there disappear from Yawm right away.
  useEffect(() => {
    const onFocus = () => {
      void runMotherSync(true).catch(() => undefined);
      void onRefresh?.();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [onRefresh]);

  const handleConfirm = async () => {
    if (busy || count === 0) return;
    // Open synchronously inside the click gesture so popup blockers
    // allow it, then navigate ONLY to the mother bulk-disable page.
    const win = window.open('', '_blank');
    setBusy(true);
    try {
      const stored = readMotherCreator(creatorScope);
      const creator =
        !stored.role && creatorRoleFallback
          ? { ...stored, role: creatorRoleFallback }
          : stored;
      const url = await fetchBulkDisableLinkUrl(creator, uniqueSelectedAccounts, {
        returnUrl: window.location.href,
      });
      if (win) {
        win.opener = null;
        win.location.href = url;
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      setConfirmOpen(false);
      onShowToast({
        type: 'success',
        text: 'فُتحت صفحة تعطيل الحسابات المحددة في القاعدة الأساسية — اضغط «تعطيل» هناك لإتمام التعطيل.',
      });
    } catch (e) {
      // Link failure: nothing was disabled anywhere; close the blank
      // tab, keep the selection for retry, show the real error.
      win?.close();
      onShowToast({
        type: 'error',
        text:
          e instanceof Error && e.message
            ? e.message
            : 'تعذّر إنشاء رابط تعطيل الحسابات المحددة من القاعدة الأساسية.',
      });
      setConfirmOpen(false);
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
            <span>{busy ? 'جارٍ فتح صفحة التعطيل…' : `تعطيل المحدد${count ? ` (${count})` : ''}`}</span>
          </button>
        </div>
      </div>

      <ConfirmModal
        open={confirmOpen}
        title="تأكيد تعطيل الحسابات المحددة"
        description={bulkDisableConfirmText(uniqueSelectedAccounts)}
        confirmLabel="تعطيل"
        isBusy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirm()}
      />
    </>
  );
};
