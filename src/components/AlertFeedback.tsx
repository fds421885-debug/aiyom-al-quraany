import React, { useEffect, useRef } from 'react';
import { ToastMessage } from './AdminLayout';
import { ModalShell } from './ModalShell';

interface AlertAcknowledgeModalProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export const AlertAcknowledgeModal: React.FC<AlertAcknowledgeModalProps> = ({
  toast,
  onDismiss,
}) => {
  const okButtonRef = useRef<HTMLButtonElement | null>(null);
  const isAlert = Boolean(toast && (toast.type === 'error' || toast.type === 'warning'));
  const isError = toast?.type === 'error';

  useEffect(() => {
    if (!isAlert) return;
    const timer = window.setTimeout(() => {
      okButtonRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isAlert, toast?.text]);

  return (
    <ModalShell
      open={isAlert}
      maxWidthClass="max-w-md"
      zIndexClass="z-[120]"
      closeOnBackdropClick={false}
    >
      {toast && isAlert && (
        <div role="alertdialog" aria-live="assertive" className="p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-start gap-3.5">
            <span
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 border ${
                isError
                  ? 'bg-light-error-container text-light-error border-light-error/25'
                  : 'bg-warning-container text-on-warning-container border-warning/30'
              }`}
            >
              <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                {isError ? 'warning' : 'info'}
              </span>
            </span>

            <div className="min-w-0 flex-1">
              <h2 className="font-headline text-title-md text-light-on-surface">
                {isError ? 'تنبيه — يرجى مراجعة البيانات' : 'تنبيه'}
              </h2>
              <p className="text-body-md text-light-on-surface-variant mt-1.5 leading-relaxed whitespace-pre-line break-words">
                {toast.text}
              </p>
            </div>
          </div>

          <div className="flex justify-end border-t border-light-outline-variant pt-3.5">
            <button
              ref={okButtonRef}
              type="button"
              onClick={onDismiss}
              className={`min-w-[116px] px-5 py-2.5 min-h-[42px] rounded-sm font-label text-label-md font-semibold transition-opacity hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-offset-2 ${
                isError
                  ? 'bg-light-error text-light-on-error focus:ring-light-error/50'
                  : 'bg-light-primary text-light-on-primary focus:ring-light-primary/50'
              }`}
            >
              موافق
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
};

interface ToastFeedbackProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
  floating?: boolean;
}

export const ToastFeedback: React.FC<ToastFeedbackProps> = ({
  toast,
  onDismiss,
  floating = false,
}) => {
  if (!toast) return null;

  if (toast.type === 'error' || toast.type === 'warning') {
    return <AlertAcknowledgeModal toast={toast} onDismiss={onDismiss} />;
  }

  if (floating) {
    return (
      <div className="fixed bottom-4 left-4 right-4 sm:right-auto sm:min-w-[320px] sm:max-w-md z-40">
        <div
          role="status"
          className="px-4 py-3 rounded-md border shadow-md flex items-center justify-between gap-3 bg-success-container text-on-success-container border-success/30"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
              check_circle
            </span>
            <span className="font-label text-label-md">{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-0.5 opacity-80 hover:opacity-100 shrink-0"
            aria-label="إغلاق التنبيه"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 px-4 py-3 rounded border bg-success-container text-on-success-container border-success/20"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
          check_circle
        </span>
        <span className="font-label text-label-md">{toast.text}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="p-1 hover:opacity-75 shrink-0"
        aria-label="إغلاق"
      >
        <span className="material-symbols-outlined text-[18px]">close</span>
      </button>
    </div>
  );
};
