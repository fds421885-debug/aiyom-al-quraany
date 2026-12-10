import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

interface ModalShellProps {
  open: boolean;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  zIndexClass?: string;
  closeOnBackdropClick?: boolean;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  subtitle,
  footer,
  maxWidthClass = 'max-w-lg',
  zIndexClass = 'z-50',
  closeOnBackdropClick = false,
  children,
}) => {
  useEffect(() => {
    if (!open || !onClose) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  const hasChrome = Boolean(title || footer);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          dir="rtl"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onClick={(e) => {
            if (closeOnBackdropClick && onClose && e.target === e.currentTarget) {
              onClose();
            }
          }}
          className={`fixed inset-0 ${zIndexClass} bg-light-on-surface/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.19, ease: [0.2, 0, 0, 1] }}
            className={`bg-light-surface-container-lowest border border-light-outline-variant rounded-md ${maxWidthClass} w-full shadow-xl max-h-[90dvh] flex flex-col my-auto overflow-hidden`}
          >
            {title && (
              <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-light-outline-variant flex items-start justify-between gap-3 shrink-0 bg-light-surface-container-lowest">
                <div className="min-w-0">
                  <h2 className="font-headline text-headline-sm text-light-on-surface truncate">
                    {title}
                  </h2>
                  {subtitle && (
                    <span className="block text-body-sm text-light-on-surface-variant mt-0.5">
                      {subtitle}
                    </span>
                  )}
                </div>
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-1.5 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container-low shrink-0 min-h-[36px] min-w-[36px] flex items-center justify-center"
                    aria-label="إغلاق"
                  >
                    <span className="material-symbols-outlined text-[20px]">close</span>
                  </button>
                )}
              </div>
            )}

            <div className={hasChrome ? 'p-4 sm:p-6 overflow-y-auto flex-1' : 'overflow-y-auto flex-1'}>
              {children}
            </div>

            {footer && (
              <div className="px-4 sm:px-5 py-3.5 border-t border-light-outline-variant flex flex-wrap justify-end gap-2 shrink-0 bg-light-surface-container-low/60">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
