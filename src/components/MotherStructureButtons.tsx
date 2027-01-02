import React, { useState } from 'react';
import { readMotherCreator } from './MotherLinkButtons';
import {
  fetchStructureActionUrl,
  type MotherStructureLinkInput,
  type MotherStructureOperation,
} from '../lib/motherStructure';

/**
 * Mosque/circle add/edit/disable — ONLY in القاعدة الأساسية.
 *
 * Pressing one of these opens the mother's themed /structure page via
 * a signed structure-action create-link (return_url = the full current
 * Yawm URL incl. tab, so «رجوع» lands on the exact tab). Nothing is
 * added, renamed or disabled locally; the change arrives back through
 * structure.* sync events and merges into the lists live. On failure
 * the REAL error is shown/reported and nothing opens — no local form
 * fallback.
 */
export async function openMotherStructure(
  input: MotherStructureLinkInput,
  onError?: (message: string) => void,
): Promise<boolean> {
  // Open synchronously so popup blockers allow it, then navigate ONLY
  // to the signed mother URL; close the blank tab on failure.
  const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  try {
    const creator = readMotherCreator({
      complexId: input.complexId ?? null,
      complexName: input.complexName ?? null,
      mosqueId: input.mosqueId ?? null,
      mosqueName: input.mosqueName ?? null,
      circleId: input.circleId ?? null,
      circleName: input.circleName ?? null,
    });
    const url = await fetchStructureActionUrl(creator, {
      ...input,
      returnUrl: input.returnUrl ?? window.location.href,
    });
    if (win) {
      win.opener = null;
      win.location.href = url;
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    return true;
  } catch (e) {
    win?.close();
    const message =
      e instanceof Error && e.message
        ? e.message
        : 'تعذّر فتح صفحة المساجد والحلقات من القاعدة الأساسية.';
    onError?.(message);
    return false;
  }
}

const OPERATION_LABELS: Record<MotherStructureOperation, string> = {
  'add-mosque': 'إضافة مسجد',
  'edit-mosque': 'تعديل',
  'disable-mosque': 'تعطيل',
  'add-circle': 'إضافة حلقة',
  'edit-circle': 'تعديل',
  'disable-circle': 'تعطيل',
};

export const MotherStructureButton: React.FC<{
  operation: MotherStructureOperation;
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  circleId?: string | null;
  circleName?: string | null;
  label?: string;
  className?: string;
  onError?: (message: string) => void;
}> = ({
  operation,
  complexId,
  complexName,
  mosqueId,
  mosqueName,
  circleId,
  circleName,
  label,
  className = '',
  onError,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAdd = operation.startsWith('add-');
  const isDisable = operation.startsWith('disable-');
  const text = label ?? OPERATION_LABELS[operation];
  const place = circleName || mosqueName || complexName;
  return (
    <>
      <button
        type="button"
        disabled={busy}
        title={
          place
            ? `${text} «${place}» في القاعدة الأساسية`
            : `${text} في القاعدة الأساسية`
        }
        onClick={() => {
          if (busy) return;
          setBusy(true);
          setError(null);
          void openMotherStructure(
            { operation, complexId, complexName, mosqueId, mosqueName, circleId, circleName },
            (message) => {
              setError(message);
              onError?.(message);
            },
          ).finally(() => setBusy(false));
        }}
        className={
          className ||
          (isAdd
            ? 'inline-flex min-h-[40px] items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60 touch-manipulation'
            : isDisable
              ? 'inline-flex min-h-[40px] items-center px-1 text-light-error font-label text-label-md hover:underline disabled:opacity-60 touch-manipulation'
              : 'inline-flex min-h-[40px] items-center px-1 text-light-primary font-label text-label-md hover:underline disabled:opacity-60 touch-manipulation')
        }
      >
        {isAdd && (
          <span className="material-symbols-outlined text-[18px] shrink-0">add</span>
        )}
        <span>{busy ? 'جارٍ الفتح…' : text}</span>
      </button>
      {error && (
        <span
          role="alert"
          className="block w-full rounded-sm border border-light-error/40 bg-light-error/10 px-3 py-2 text-body-sm text-light-error"
        >
          {error}
        </span>
      )}
    </>
  );
};
