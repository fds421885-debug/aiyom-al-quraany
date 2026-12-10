import { useCallback, useEffect, useRef } from 'react';

export interface UseAutoRefreshOnReturnOptions {
  enabled?: boolean;
  onRefresh: () => Promise<void> | void;
  triggerSync?: (title?: string, subtitle?: string) => void;
  completeSync?: (doneTitle?: string, doneSubtitle?: string) => void;
  syncTitle?: string;
  syncSubtitle?: string;
  doneTitle?: string;
  doneSubtitle?: string;
  minCooldownMs?: number;
}

/**
 * Automatically refreshes data from the database with the LiveSyncToast loading indicator
 * whenever the user switches back to this browser tab (visibilitychange), returns focus
 * to the window (focus), or reconnects to the internet (online).
 */
export function useAutoRefreshOnReturn({
  enabled = true,
  onRefresh,
  triggerSync,
  completeSync,
  syncTitle = 'جاري تحديث أحدث البيانات...',
  syncSubtitle = 'مزامنة تلقائية عند العودة للتبويب',
  doneTitle = 'تم تحديث البيانات لحظياً',
  doneSubtitle = 'تمت المزامنة مع قاعدة البيانات بنجاح',
  minCooldownMs = 1200,
}: UseAutoRefreshOnReturnOptions) {
  const onRefreshRef = useRef(onRefresh);
  const triggerSyncRef = useRef(triggerSync);
  const completeSyncRef = useRef(completeSync);
  onRefreshRef.current = onRefresh;
  triggerSyncRef.current = triggerSync;
  completeSyncRef.current = completeSync;

  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);
  const lastSyncAtRef = useRef<number>(Date.now());
  const wasHiddenOrBlurredRef = useRef(false);

  const runSyncRefresh = useCallback(
    async (customTitle?: string, customSubtitle?: string) => {
      if (!enabled) return;
      if (inFlightRef.current) {
        queuedRef.current = true;
        return;
      }

      inFlightRef.current = true;
      lastSyncAtRef.current = Date.now();
      triggerSyncRef.current?.(customTitle || syncTitle, customSubtitle || syncSubtitle);

      try {
        await onRefreshRef.current();
      } catch {
        // Ignore transient fetch errors; completeSync will clear the spinner cleanly
      } finally {
        completeSyncRef.current?.(doneTitle, doneSubtitle);
        inFlightRef.current = false;
        lastSyncAtRef.current = Date.now();

        if (queuedRef.current) {
          queuedRef.current = false;
          window.setTimeout(() => {
            void runSyncRefresh(customTitle, customSubtitle);
          }, 150);
        }
      }
    },
    [enabled, syncTitle, syncSubtitle, doneTitle, doneSubtitle]
  );

  useEffect(() => {
    if (!enabled) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasHiddenOrBlurredRef.current = true;
        return;
      }
      if (document.visibilityState === 'visible') {
        const elapsed = Date.now() - lastSyncAtRef.current;
        if (wasHiddenOrBlurredRef.current || elapsed >= minCooldownMs) {
          wasHiddenOrBlurredRef.current = false;
          void runSyncRefresh(syncTitle, syncSubtitle);
        }
      }
    };

    const handleBlur = () => {
      wasHiddenOrBlurredRef.current = true;
    };

    const handleFocus = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      const elapsed = Date.now() - lastSyncAtRef.current;
      if (wasHiddenOrBlurredRef.current && elapsed >= minCooldownMs) {
        wasHiddenOrBlurredRef.current = false;
        void runSyncRefresh(syncTitle, syncSubtitle);
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || Date.now() - lastSyncAtRef.current >= minCooldownMs) {
        wasHiddenOrBlurredRef.current = false;
        void runSyncRefresh(syncTitle, syncSubtitle);
      }
    };

    const handleOnline = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void runSyncRefresh('استعادة الاتصال بالشبكة...', 'جاري مزامنة أحدث البيانات من قاعدة البيانات');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
    };
  }, [enabled, minCooldownMs, runSyncRefresh, syncTitle, syncSubtitle]);

  return { runSyncRefresh };
}
