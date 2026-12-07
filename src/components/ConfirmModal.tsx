import React from 'react';
import { ModalShell } from './ModalShell';

interface ConfirmModalProps {
  open: boolean;
  title?: string;
  description: string;
  confirmLabel?: string;
  isBusy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title = 'تأكيد الحذف',
  description,
  confirmLabel = 'تأكيد الحذف',
  isBusy = false,
  onCancel,
  onConfirm,
}) => {
  return (
    <ModalShell
      open={open}
      onClose={isBusy ? undefined : onCancel}
      maxWidthClass="max-w-md"
      zIndexClass="z-[70]"
    >
      <div className="p-6 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-light-error/10 text-light-error flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              warning
            </span>
          </span>
          <div className="min-w-0">
            <h2 className="font-headline text-title-md text-light-on-surface">{title}</h2>
            <p className="text-body-sm text-light-on-surface-variant mt-0.5">{description}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md hover:bg-light-surface-container-low disabled:opacity-60"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            className="px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-90 disabled:opacity-60"
          >
            {isBusy ? 'جاري التنفيذ...' : confirmLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
