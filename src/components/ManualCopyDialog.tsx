import React, { useCallback, useEffect, useRef, useState } from 'react';
import { copyTextRobust } from '../lib/copyText';

/**
 * Themed manual-copy fallback («انسخ يدويًا») + the shared robust-copy
 * hook every copy button in Yawm uses.
 *
 * `useRobustCopy().copy(text, title?)` tries the async clipboard, then
 * hidden-textarea execCommand (see lib/copyText); only when BOTH fail
 * does it open this dialog with the link in a selectable readonly
 * field, so the user can always copy by hand and is never left with
 * «تعذر النسخ إلى الحافظة» and no link. Returns true when the text was
 * actually copied (caller shows its success feedback), false when the
 * manual dialog was shown instead (the dialog IS the feedback — the
 * caller must not also show an error toast).
 *
 * Render `manualCopyDialog` once anywhere inside the component's JSX;
 * it is a fixed overlay in the platform theme and does not navigate,
 * so the exact tab/screen the user is on is preserved.
 */

interface ManualCopyState {
  text: string;
  title: string;
}

export function useRobustCopy(): {
  copy: (text: string, title?: string) => Promise<boolean>;
  manualCopyDialog: React.ReactNode;
} {
  const [manual, setManual] = useState<ManualCopyState | null>(null);

  const copy = useCallback(async (text: string, title = 'انسخ يدويًا') => {
    const result = await copyTextRobust(text);
    if (result.ok) return true;
    setManual({ text: result.text, title });
    return false;
  }, []);

  const manualCopyDialog = manual ? (
    <ManualCopyDialog
      text={manual.text}
      title={manual.title}
      onClose={() => setManual(null)}
    />
  ) : null;

  return { copy, manualCopyDialog };
}

export const ManualCopyDialog: React.FC<{
  text: string;
  title?: string;
  onClose: () => void;
}> = ({ text, title = 'انسخ يدويًا', onClose }) => {
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const selectAll = useCallback(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.focus({ preventScroll: true });
    field.select();
    try {
      field.setSelectionRange(0, text.length);
    } catch {
      /* selection range is best-effort on some mobile browsers */
    }
  }, [text]);

  // Pre-select the whole link so one long-press / Ctrl+C copies it.
  useEffect(() => {
    selectAll();
  }, [selectAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50 p-3 sm:items-center"
      dir="rtl"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[90vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              {title}
            </h3>
            <p className="mt-1 text-body-sm text-light-on-surface-variant">
              تعذّر النسخ التلقائي في هذا المتصفح، لكن الرابط جاهز هنا:
              انسخ يدويًا بتحديد النص ثم الضغط مطولًا واختيار «نسخ»
              (أو Ctrl+C).
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-sm text-light-on-surface-variant hover:bg-light-surface-container-low touch-manipulation"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <textarea
          ref={fieldRef}
          readOnly
          dir="ltr"
          rows={Math.min(6, Math.max(2, Math.ceil(text.length / 48)))}
          value={text}
          aria-label="النص المطلوب نسخه"
          onFocus={selectAll}
          onClick={selectAll}
          className="w-full resize-none break-all rounded-sm border border-light-outline-variant bg-light-surface-container-low px-3 py-2 text-left font-label text-label-md text-light-on-surface outline-none focus:border-light-primary"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selectAll}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-sm bg-light-primary px-4 py-2 font-label text-label-md text-light-on-primary transition-colors hover:bg-light-primary-container touch-manipulation"
          >
            <span className="material-symbols-outlined text-[18px] shrink-0">
              content_copy
            </span>
            <span>تحديد النص للنسخ يدويًا</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-sm border border-light-outline-variant px-4 py-2 font-label text-label-md text-light-on-surface transition-colors hover:bg-light-surface-container-low touch-manipulation"
          >
            <span>إغلاق</span>
          </button>
        </div>
      </div>
    </div>
  );
};
