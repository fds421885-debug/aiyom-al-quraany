import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

export interface LiveSyncState {
  phase: 'syncing' | 'done';
  title: string;
  subtitle?: string;
}

const MIN_SPINNER_MS = 420;
const DONE_VISIBLE_MS = 1450;

/**
 * Coordinates the bottom-right database sync indicator so every real-time DB
 * event smoothly shows a brief animated loading spinner and then transitions
 * to a "تم التحديث" confirmation without ever reloading the page.
 */
export function useLiveSyncIndicator() {
  const [syncState, setSyncState] = useState<LiveSyncState | null>(null);
  const startedAtRef = useRef<number>(0);
  const completeTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (completeTimerRef.current !== null) {
      window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const triggerSync = useCallback(
    (title = 'تحديث جديد من قاعدة البيانات...', subtitle = 'جاري مزامنة البيانات لحظياً') => {
      clearTimers();
      startedAtRef.current = Date.now();
      setSyncState({ phase: 'syncing', title, subtitle });
      safetyTimerRef.current = window.setTimeout(() => {
        safetyTimerRef.current = null;
        setSyncState((prev) => (prev?.phase === 'syncing' ? null : prev));
      }, 12000);
    },
    [clearTimers]
  );

  const completeSync = useCallback(
    (doneTitle = 'تم التحديث لحظياً', doneSubtitle = 'تم جلب أحدث البيانات بدون تحديث الصفحة') => {
      if (completeTimerRef.current !== null) {
        window.clearTimeout(completeTimerRef.current);
        completeTimerRef.current = null;
      }
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }

      const elapsed = Date.now() - startedAtRef.current;
      const remaining = Math.max(0, MIN_SPINNER_MS - elapsed);

      const showDone = () => {
        setSyncState({ phase: 'done', title: doneTitle, subtitle: doneSubtitle });
        hideTimerRef.current = window.setTimeout(() => {
          setSyncState(null);
          hideTimerRef.current = null;
        }, DONE_VISIBLE_MS);
      };

      if (remaining > 0) {
        completeTimerRef.current = window.setTimeout(() => {
          completeTimerRef.current = null;
          showDone();
        }, remaining);
      } else {
        showDone();
      }
    },
    []
  );

  return { syncState, triggerSync, completeSync };
}

interface LiveSyncToastProps {
  state: LiveSyncState | null;
}

export const LiveSyncToast: React.FC<LiveSyncToastProps> = ({ state }) => {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir="rtl"
      aria-live="polite"
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[9999] pointer-events-none select-none max-w-[calc(100vw-2rem)]"
    >
      <AnimatePresence mode="wait">
        {state && (
          <motion.div
            key={state.phase}
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={`relative overflow-hidden rounded-2xl bg-light-surface-container-lowest/95 backdrop-blur-md border shadow-[0_14px_34px_-10px_rgba(6,95,70,0.28)] px-4 py-3 min-w-[240px] max-w-[340px] flex items-center gap-3 ${
              state.phase === 'syncing'
                ? 'border-light-primary/35'
                : 'border-success/40'
            }`}
          >
            {state.phase === 'syncing' ? (
              <div className="relative w-10 h-10 rounded-full bg-light-primary/10 flex items-center justify-center shrink-0">
                <span className="absolute inset-0 rounded-full bg-light-primary/15 animate-ping" />
                <svg
                  className="w-5 h-5 text-light-primary animate-spin relative z-10"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="9"
                    stroke="currentColor"
                    strokeWidth="3"
                  />
                  <path
                    className="opacity-95"
                    fill="currentColor"
                    d="M12 3a9 9 0 0 1 9 9h-3a6 6 0 0 0-6-6V3Z"
                  />
                </svg>
              </div>
            ) : (
              <motion.div
                initial={{ scale: 0.65, rotate: -12 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                className="w-10 h-10 rounded-full bg-success-container text-success flex items-center justify-center shrink-0"
              >
                <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                  check_circle
                </span>
              </motion.div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    state.phase === 'syncing'
                      ? 'bg-light-primary animate-pulse'
                      : 'bg-success'
                  }`}
                />
                <strong className="font-headline text-label-md text-light-on-surface truncate block">
                  {state.title}
                </strong>
              </div>
              {state.subtitle && (
                <span className="text-[11.5px] text-light-on-surface-variant block truncate mt-0.5">
                  {state.subtitle}
                </span>
              )}
            </div>

            {/* Bottom accent / animated loading progress bar */}
            <div className="absolute bottom-0 inset-x-0 h-[3px] bg-light-surface-container-high/70 overflow-hidden">
              {state.phase === 'syncing' ? (
                <motion.div
                  className="h-full w-1/2 rounded-full bg-light-primary"
                  initial={{ x: '120%' }}
                  animate={{ x: '-160%' }}
                  transition={{
                    repeat: Infinity,
                    duration: 0.85,
                    ease: 'easeInOut',
                  }}
                />
              ) : (
                <motion.div
                  className="h-full bg-success"
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
};
