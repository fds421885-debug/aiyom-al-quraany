import { useEffect, useRef, useState } from 'react';
import { computeQuranDayPhase, QuranDayPhase } from '../components/ComplexQuranDay';
import { QuranDayArchiveRecord, QuranDayScheduleRecord } from '../types';

export interface UseLiveQuranDayClockOptions {
  schedule: QuranDayScheduleRecord | null;
  activeArchive?: QuranDayArchiveRecord | null;
  latestArchive?: QuranDayArchiveRecord | null;
  forceFastTick?: boolean;
  triggerSync?: (title?: string, subtitle?: string) => void;
  completeSync?: (doneTitle?: string, doneSubtitle?: string) => void;
  onAutoTransition?: (nextPhase: QuranDayPhase, prevPhase: QuranDayPhase) => void;
}

/**
 * Purely client-side adaptive clock for Quran Day countdowns & automatic phase transitions.
 * - Uses 10s intervals normally, and automatically switches to 1000ms (1s) inside the final 65 seconds
 *   before start or end so the 60 -> 0 second countdown ticks smoothly with zero DB polling.
 * - Triggers the live sync indicator toast the instant the schedule crosses into 'live' or 'ended'.
 */
export function useLiveQuranDayClock({
  schedule,
  activeArchive = null,
  latestArchive = null,
  forceFastTick = false,
  triggerSync,
  completeSync,
  onAutoTransition,
}: UseLiveQuranDayClockOptions) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevPhaseRef = useRef<QuranDayPhase | null>(null);
  const triggerSyncRef = useRef(triggerSync);
  const completeSyncRef = useRef(completeSync);
  const onAutoTransitionRef = useRef(onAutoTransition);

  triggerSyncRef.current = triggerSync;
  completeSyncRef.current = completeSync;
  onAutoTransitionRef.current = onAutoTransition;

  const phaseInfo = computeQuranDayPhase(schedule, nowMs, {
    activeArchive,
    latestArchive,
  });

  const startMs = schedule ? new Date(schedule.startsAt).getTime() : null;
  const endMs = schedule ? new Date(schedule.endsAt).getTime() : null;
  const nearStart =
    startMs !== null && startMs - nowMs <= 65000 && startMs - nowMs > -2000;
  const nearEnd =
    endMs !== null && endMs - nowMs <= 65000 && endMs - nowMs > -2000;
  const intervalMs = forceFastTick || nearStart || nearEnd ? 1000 : 10000;

  useEffect(() => {
    setNowMs(Date.now());
  }, [schedule?.startsAt, schedule?.endsAt]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    const snapNow = () => {
      if (!document.visibilityState || document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', snapNow);
    window.addEventListener('focus', snapNow);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', snapNow);
      window.removeEventListener('focus', snapNow);
    };
  }, [intervalMs]);

  useEffect(() => {
    const prev = prevPhaseRef.current;
    const next = phaseInfo.phase;
    prevPhaseRef.current = next;

    if (!prev || prev === next) return;

    if (prev === 'upcoming' && next === 'live') {
      triggerSyncRef.current?.(
        'بدأ اليوم القرآني الآن...',
        'جاري التحويل التلقائي لوضع داخل اليوم القرآني'
      );
      completeSyncRef.current?.(
        'تم تفعيل وضع «داخل اليوم القرآني» للجميع',
        'فُتحت أقسام التوزيع والتنفيذ المباشر لحظياً'
      );
      onAutoTransitionRef.current?.(next, prev);
    } else if (prev === 'live' && next === 'ended') {
      triggerSyncRef.current?.(
        'انتهى وقت اليوم القرآني...',
        'جاري تحديث حالة المنصة'
      );
      completeSyncRef.current?.(
        'تم تحديث حالة اليوم القرآني إلى «منتهٍ»',
        'عادت الواجهات إلى الوضع العادي'
      );
      onAutoTransitionRef.current?.(next, prev);
    }
  }, [phaseInfo.phase]);

  return { nowMs, setNowMs, phaseInfo };
}
