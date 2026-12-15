import React, { useEffect, useState } from 'react';
import {
  clearQuranDaySchedule,
  endQuranDayNow,
  extendQuranDaySchedule,
  upsertQuranDaySchedule,
} from '../services/platformService';
import { MosqueRecord, QuranDayArchiveRecord, QuranDayScheduleRecord } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';

export type QuranDayPhase = 'none' | 'upcoming' | 'live' | 'ended';

export interface QuranDayPhaseInfo {
  phase: QuranDayPhase;
  badgeText: string;
  badgeClass: string;
  cardTitle: string;
  cardDesc: string;
  pillText: string;
  isLastMinute?: boolean;
  secondsRemaining?: number;
  isRestoredArchive?: boolean;
}

export function formatQuranDayBadgeDate(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('ar-SA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function computeQuranDayPhase(
  schedule: QuranDayScheduleRecord | null,
  nowMs: number = Date.now(),
  options?: {
    activeArchive?: QuranDayArchiveRecord | null;
    latestArchive?: QuranDayArchiveRecord | null;
  }
): QuranDayPhaseInfo {
  const activeArchive = options?.activeArchive || null;
  const latestArchive = options?.latestArchive || null;

  if (activeArchive) {
    const archDate = formatQuranDayBadgeDate(activeArchive.startsAt);
    const badgeText = archDate
      ? `يوم قرآني بتاريخ ${archDate}`
      : activeArchive.title;
    return {
      phase: 'ended',
      badgeText,
      badgeClass: 'bg-info-container text-on-info-container',
      cardTitle: `بيانات مُسترجعة للجميع — ${activeArchive.title}`,
      cardDesc: archDate
        ? `تظهر الآن بيانات اليوم القرآني بتاريخ ${archDate} في جميع واجهات المنصة حتى العودة لبيانات آخر يوم أو بدء يوم جديد.`
        : 'تظهر الآن بيانات اليوم القرآني المُسترجع في جميع واجهات المنصة.',
      pillText: archDate ? `بتاريخ ${archDate}` : 'مُسترجع',
      isRestoredArchive: true,
    };
  }

  if (!schedule) {
    if (latestArchive) {
      const lastDate = formatQuranDayBadgeDate(latestArchive.startsAt);
      return {
        phase: 'none',
        badgeText: lastDate ? `يوم قرآني بتاريخ ${lastDate}` : 'لم يتم تعيين يوم قرآني بعد',
        badgeClass: 'bg-info-container text-on-info-container',
        cardTitle: lastDate ? `آخر يوم قرآني بتاريخ ${lastDate}` : 'لم يتم تعيين يوم قرآني بعد',
        cardDesc:
          'تبقى بيانات آخر يوم قرآني محفوظة ومعروضة للجميع حتى يتم إدراج موعد ليوم قرآني جديد.',
        pillText: lastDate ? `بتاريخ ${lastDate}` : 'محفوظ',
      };
    }

    return {
      phase: 'none',
      badgeText: 'لم يتم تعيين يوم قرآني بعد',
      badgeClass: 'bg-light-surface-container-high text-light-on-surface-variant',
      cardTitle: 'لم يتم تعيين يوم قرآني بعد',
      cardDesc: 'حدد تاريخ ووقت البداية والنهاية والمسجد المستضيف ثم اضغط «أدرج اليوم القرآني».',
      pillText: 'غير معيّن',
    };
  }

  const startDate = new Date(schedule.startsAt);
  const endDate = new Date(schedule.endsAt);
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return {
      phase: 'none',
      badgeText: 'لم يتم تعيين يوم قرآني بعد',
      badgeClass: 'bg-light-surface-container-high text-light-on-surface-variant',
      cardTitle: 'لم يتم تعيين يوم قرآني بعد',
      cardDesc: 'حدد تاريخ ووقت البداية والنهاية والمسجد المستضيف ثم اضغط «أدرج اليوم القرآني».',
      pillText: 'غير معيّن',
    };
  }

  let startLabel = '';
  let endLabel = '';
  try {
    const fmt = new Intl.DateTimeFormat('ar-SA', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    startLabel = fmt.format(startDate);
    endLabel = fmt.format(endDate);
  } catch {
    startLabel = schedule.startsAt || '';
    endLabel = schedule.endsAt || '';
  }

  if (nowMs < startMs) {
    const diffMs = startMs - nowMs;
    if (diffMs <= 60000) {
      const secs = Math.max(0, Math.ceil(diffMs / 1000));
      const remainingText = `متبقي ${secs} ثانية على البدء`;
      return {
        phase: 'upcoming',
        badgeText: remainingText,
        badgeClass: 'bg-light-error text-light-on-error animate-pulse font-mono tabular-nums',
        cardTitle: `ينطلق اليوم القرآني الآن — ${remainingText}`,
        cardDesc: `من ${startLabel} حتى ${endLabel} • سيتم تحويل جميع الواجهات تلقائياً إلى «داخل اليوم القرآني» عند الصفر.`,
        pillText: `${secs} ث`,
        isLastMinute: true,
        secondsRemaining: secs,
      };
    }

    const totalMins = Math.max(1, Math.ceil(diffMs / 60000));
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    const remainingText =
      hours >= 1
        ? `متبقي ${hours} ساعة${mins > 0 && hours < 24 ? ` و${mins} دقيقة` : ''} على البدء`
        : `متبقي ${totalMins} دقيقة على البدء`;

    return {
      phase: 'upcoming',
      badgeText: remainingText,
      badgeClass: 'bg-warning-container text-on-warning-container',
      cardTitle: `مجدول — ${remainingText}`,
      cardDesc: `من ${startLabel} حتى ${endLabel} • القوائم حالياً على «خارج اليوم القرآني» وتتحول تلقائياً عند دخول الوقت.`,
      pillText: 'بانتظار البدء',
    };
  }

  if (nowMs >= startMs && nowMs <= endMs) {
    return {
      phase: 'live',
      badgeText: 'داخل اليوم القرآني — جارٍ الآن',
      badgeClass: 'bg-success-container text-on-success-container',
      cardTitle: 'اليوم القرآني جارٍ الآن',
      cardDesc: `من ${startLabel} حتى ${endLabel} • تم تحويل قوائم الحلقات والطلاب والمعلمين تلقائياً إلى وضع «داخل اليوم القرآني».`,
      pillText: 'داخل اليوم القرآني',
    };
  }

  const dayDate = formatQuranDayBadgeDate(schedule.startsAt);
  return {
    phase: 'ended',
    badgeText: dayDate ? `يوم قرآني بتاريخ ${dayDate}` : 'انتهى اليوم القرآني',
    badgeClass: 'bg-info-container text-on-info-container',
    cardTitle: dayDate
      ? `يوم قرآني بتاريخ ${dayDate} (منتهٍ ومحفوظ)`
      : 'انتهى وقت اليوم القرآني المحدد',
    cardDesc: `انتهى في ${endLabel}. تبقى جميع بيانات ونتائج هذا اليوم محفوظة ومعروضة للجميع حتى إدراج يوم قرآني جديد.`,
    pillText: dayDate ? `بتاريخ ${dayDate}` : 'منتهٍ',
  };
}

function toLocalDateStr(iso?: string): string {
  if (!iso) {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  }
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function toLocalTimeStr(iso?: string, fallback = '07:30'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const WEEKDAY_SHORT = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

function formatDisplayDate(yyyyMmDd: string): string {
  if (!yyyyMmDd) return 'اختر التاريخ';
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  if (!y || !m || !d) return yyyyMmDd;
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('ar-SA', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

function formatDisplayTime12(hhMm: string): string {
  if (!hhMm || !hhMm.includes(':')) return 'اختر الوقت';
  const [hStr, mStr] = hhMm.split(':');
  const h24 = Number(hStr);
  const mins = Number(mStr);
  if (!Number.isFinite(h24) || !Number.isFinite(mins)) return hhMm;
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${period}`;
}

interface ThemedDatePickerProps {
  label: string;
  value: string;
  onChange: (val: string) => void;
}

const ThemedDatePicker: React.FC<ThemedDatePickerProps> = ({ label, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const parsed = React.useMemo(() => {
    const [y, m, d] = value.split('-').map(Number);
    if (y && m && d) return { year: y, month: m - 1, day: d };
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  }, [value]);

  const [viewYear, setViewYear] = useState(parsed.year);
  const [viewMonth, setViewMonth] = useState(parsed.month);

  useEffect(() => {
    if (open) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
  }, [open, parsed.year, parsed.month]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const todayStr = toLocalDateStr();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOffset = new Date(viewYear, viewMonth, 1).getDay();

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  return (
    <div ref={containerRef} className="relative flex flex-col gap-1.5">
      <span className="font-label text-label-md text-light-on-surface">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 rounded-sm border px-3 py-2.5 text-right transition-colors ${
          open
            ? 'border-light-primary bg-light-surface-container-low ring-1 ring-light-primary/25'
            : 'border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary/60'
        }`}
      >
        <span className="font-body text-body-md text-light-on-surface truncate">
          {formatDisplayDate(value)}
        </span>
        <span className="material-symbols-outlined text-[19px] text-light-primary shrink-0">
          calendar_month
        </span>
      </button>

      {open && (
        <div className="absolute top-full right-0 mt-1.5 z-40 w-[300px] rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-lg p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-light-outline-variant">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-sm hover:bg-light-surface-container text-light-on-surface"
              aria-label="الشهر السابق"
            >
              <span className="material-symbols-outlined text-[18px]">chevron_right</span>
            </button>
            <div className="flex items-center gap-2">
              <span className="font-title text-label-lg text-light-on-surface">
                {ARABIC_MONTHS[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={() => {
                  onChange(todayStr);
                  setOpen(false);
                }}
                className="px-2 py-0.5 rounded-sm bg-light-surface-container text-[11px] font-label text-light-primary hover:bg-light-primary-container/30"
              >
                اليوم
              </button>
            </div>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-sm hover:bg-light-surface-container text-light-on-surface"
              aria-label="الشهر التالي"
            >
              <span className="material-symbols-outlined text-[18px]">chevron_left</span>
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_SHORT.map((wd) => (
              <span
                key={wd}
                className="text-[11px] font-label text-light-on-surface-variant py-1"
              >
                {wd}
              </span>
            ))}
            {Array.from({ length: firstDayOffset }).map((_, i) => (
              <span key={`empty-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
              const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(
                dayNum
              ).padStart(2, '0')}`;
              const isSelected = iso === value;
              const isToday = iso === todayStr;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={`h-8 rounded-sm font-mono text-body-sm tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-light-primary text-light-on-primary font-semibold'
                      : isToday
                        ? 'border border-light-primary text-light-primary hover:bg-light-surface-container'
                        : 'text-light-on-surface hover:bg-light-surface-container'
                  }`}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface ThemedTimePickerProps {
  label: string;
  value: string;
  onChange: (val: string) => void;
}

const ThemedTimePicker: React.FC<ThemedTimePickerProps> = ({ label, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const [h24, mins] = React.useMemo(() => {
    const parts = value.split(':').map(Number);
    const h = Number.isFinite(parts[0]) ? Math.max(0, Math.min(23, parts[0])) : 7;
    const m = Number.isFinite(parts[1]) ? Math.max(0, Math.min(59, parts[1])) : 30;
    return [h, m];
  }, [value]);

  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const updateTime = (nextH12: number, nextMin: number, nextIsPm: boolean) => {
    const safeMin = ((nextMin % 60) + 60) % 60;
    let nextH24 = nextH12 % 12;
    if (nextIsPm) nextH24 += 12;
    onChange(`${String(nextH24).padStart(2, '0')}:${String(safeMin).padStart(2, '0')}`);
  };

  const presets = [
    { label: '07:00 ص', val: '07:00' },
    { label: '07:30 ص', val: '07:30' },
    { label: '08:00 ص', val: '08:00' },
    { label: '12:30 م', val: '12:30' },
    { label: '02:00 م', val: '14:00' },
    { label: '04:00 م', val: '16:00' },
  ];

  return (
    <div ref={containerRef} className="relative flex flex-col gap-1.5">
      <span className="font-label text-label-md text-light-on-surface">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 rounded-sm border px-3 py-2.5 text-right transition-colors ${
          open
            ? 'border-light-primary bg-light-surface-container-low ring-1 ring-light-primary/25'
            : 'border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary/60'
        }`}
      >
        <span className="font-mono text-body-md text-light-on-surface tabular-nums">
          {formatDisplayTime12(value)}
        </span>
        <span className="material-symbols-outlined text-[19px] text-light-primary shrink-0">
          schedule
        </span>
      </button>

      {open && (
        <div className="absolute top-full right-0 mt-1.5 z-40 w-[308px] rounded-md border border-light-outline-variant bg-light-surface-container-lowest shadow-lg p-3.5 flex flex-col gap-3">
          {/* Header & Period Switch */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-light-outline-variant">
            <span className="font-mono text-title-md text-light-primary tabular-nums">
              {formatDisplayTime12(value)}
            </span>
            <div className="inline-flex rounded-sm border border-light-outline-variant overflow-hidden">
              <button
                type="button"
                onClick={() => updateTime(h12, mins, false)}
                className={`px-2.5 py-1 text-[11px] font-label transition-colors ${
                  !isPm
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container'
                }`}
              >
                صباحاً (ص)
              </button>
              <button
                type="button"
                onClick={() => updateTime(h12, mins, true)}
                className={`px-2.5 py-1 text-[11px] font-label transition-colors ${
                  isPm
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container'
                }`}
              >
                مساءً (م)
              </button>
            </div>
          </div>

          {/* Quick Presets */}
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button
                key={p.val}
                type="button"
                onClick={() => {
                  onChange(p.val);
                  setOpen(false);
                }}
                className={`px-2 py-1 rounded-sm text-[11px] font-mono tabular-nums border transition-colors ${
                  value === p.val
                    ? 'border-light-primary bg-light-primary text-light-on-primary'
                    : 'border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary/60'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Hour grid */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-label text-light-on-surface-variant">الساعة</span>
            <div className="grid grid-cols-6 gap-1">
              {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((hr) => (
                <button
                  key={hr}
                  type="button"
                  onClick={() => updateTime(hr, mins, isPm)}
                  className={`py-1.5 rounded-sm font-mono text-body-sm tabular-nums transition-colors ${
                    h12 === hr
                      ? 'bg-light-primary text-light-on-primary font-semibold'
                      : 'bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container'
                  }`}
                >
                  {String(hr).padStart(2, '0')}
                </button>
              ))}
            </div>
          </div>

          {/* Minutes grid + fine adjust */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-label text-light-on-surface-variant">الدقيقة</span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateTime(h12, mins - 1, isPm)}
                  className="w-6 h-6 rounded-sm border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container font-mono text-body-sm"
                  aria-label="إنقاص دقيقة"
                >
                  -
                </button>
                <span className="font-mono text-body-sm tabular-nums px-1 text-light-on-surface">
                  {String(mins).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  onClick={() => updateTime(h12, mins + 1, isPm)}
                  className="w-6 h-6 rounded-sm border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container font-mono text-body-sm"
                  aria-label="زيادة دقيقة"
                >
                  +
                </button>
              </div>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((mVal) => (
                <button
                  key={mVal}
                  type="button"
                  onClick={() => updateTime(h12, mVal, isPm)}
                  className={`py-1.5 rounded-sm font-mono text-body-sm tabular-nums transition-colors ${
                    mins === mVal
                      ? 'bg-light-primary text-light-on-primary font-semibold'
                      : 'bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container'
                  }`}
                >
                  {String(mVal).padStart(2, '0')}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-full py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            تأكيد الوقت
          </button>
        </div>
      )}
    </div>
  );
};

interface ComplexQuranDayProps {
  complexId: string;
  mosques: MosqueRecord[];
  schedule: QuranDayScheduleRecord | null;
  phaseInfo: QuranDayPhaseInfo;
  archives?: QuranDayArchiveRecord[];
  selectedArchiveId?: string | null;
  archiveSwitching?: boolean;
  onSelectArchive?: (archiveId: string | null) => void | Promise<void>;
  onOpenAllDaysSummary?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const ComplexQuranDay: React.FC<ComplexQuranDayProps> = ({
  complexId,
  mosques,
  schedule,
  phaseInfo,
  archives = [],
  selectedArchiveId = null,
  archiveSwitching = false,
  onSelectArchive,
  onOpenAllDaysSummary,
  onRefresh,
  onShowToast,
}) => {
  const defaultMainMosque =
    mosques.find((m) => m.mosqueType === 'مسجد رئيسي')?.id || mosques[0]?.id || '';

  const [startDate, setStartDate] = useState(() => toLocalDateStr(schedule?.startsAt));
  const [startTime, setStartTime] = useState(() => toLocalTimeStr(schedule?.startsAt, '07:30'));
  const [endDate, setEndDate] = useState(() => toLocalDateStr(schedule?.endsAt));
  const [endTime, setEndTime] = useState(() => toLocalTimeStr(schedule?.endsAt, '14:00'));
  const [hostMosqueId, setHostMosqueId] = useState<string>(
    () => schedule?.hostMosqueId || defaultMainMosque
  );
  const [submitting, setSubmitting] = useState(false);
  const [customExtendMins, setCustomExtendMins] = useState('30');
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  useEffect(() => {
    if (schedule) {
      setStartDate(toLocalDateStr(schedule.startsAt));
      setStartTime(toLocalTimeStr(schedule.startsAt, '07:30'));
      setEndDate(toLocalDateStr(schedule.endsAt));
      setEndTime(toLocalTimeStr(schedule.endsAt, '14:00'));
      setHostMosqueId(schedule.hostMosqueId || defaultMainMosque);
    } else if (!hostMosqueId && defaultMainMosque) {
      setHostMosqueId(defaultMainMosque);
    }
  }, [schedule, defaultMainMosque, hostMosqueId]);

  const handleSchedule = async () => {
    if (!startDate || !startTime || !endDate || !endTime) {
      onShowToast({ type: 'error', text: 'يرجى تحديد تاريخ وساعة البداية والنهاية كاملة.' });
      return;
    }

    const startLocal = new Date(`${startDate}T${startTime}:00`);
    const endLocal = new Date(`${endDate}T${endTime}:00`);
    if (Number.isNaN(startLocal.getTime()) || Number.isNaN(endLocal.getTime())) {
      onShowToast({ type: 'error', text: 'صيغة التاريخ أو الوقت غير صالحة.' });
      return;
    }
    if (endLocal.getTime() <= startLocal.getTime()) {
      onShowToast({ type: 'error', text: 'يجب أن يكون موعد الانتهاء بعد موعد البداية.' });
      return;
    }

    setSubmitting(true);
    const res = await upsertQuranDaySchedule(
      complexId,
      startLocal.toISOString(),
      endLocal.toISOString(),
      hostMosqueId || null
    );
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    if (res.startedFreshDay) {
      onSelectArchive?.(null);
    }
    await onRefresh();
    onShowToast({
      type: 'success',
      text: res.startedFreshDay
        ? 'تم أرشفة اليوم السابق وتصفير السجلات وبدء يوم قرآني جديد.'
        : 'تم إدراج موعد اليوم القرآني والمسجد المستضيف بنجاح وتحديث حالة القوائم.',
    });
  };

  const handleStartFreshDayNow = async () => {
    const startNow = new Date();
    const endLater = new Date(startNow.getTime() + 6 * 60 * 60 * 1000);
    setSubmitting(true);
    const res = await upsertQuranDaySchedule(
      complexId,
      startNow.toISOString(),
      endLater.toISOString(),
      hostMosqueId || schedule?.hostMosqueId || null,
      { forceFreshDay: true }
    );
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    onSelectArchive?.(null);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: 'تم أرشفة اليوم السابق وتصفير الحضور والتسميع والنتائج وبدء يوم قرآني جديد الآن.',
    });
  };

  const handleClear = async () => {
    setSubmitting(true);
    const res = await clearQuranDaySchedule(complexId);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم إلغاء موعد اليوم القرآني المجدول.' });
  };

  const handleExtend = async (mins: number) => {
    if (!schedule) return;
    const safe = Math.round(mins);
    if (!Number.isFinite(safe) || safe < 1 || safe > 720) {
      onShowToast({ type: 'error', text: 'يرجى إدخال مدة تمديد بين 1 و 720 دقيقة.' });
      return;
    }
    setSubmitting(true);
    const res = await extendQuranDaySchedule(complexId, schedule.endsAt, safe);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تم تمديد وقت اليوم القرآني بمقدار ${safe} دقيقة بنجاح.`,
    });
  };

  const handleEndNow = async () => {
    setSubmitting(true);
    const res = await endQuranDayNow(complexId);
    setSubmitting(false);
    setConfirmEndOpen(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({
      type: 'success',
      text: 'تم إنهاء اليوم القرآني الآن وأرشفته في سجل الأيام السابقة. عند إدراج موعد جديد سيبدأ الحساب ليوم جديد.',
    });
  };

  const selectedHostMosque = hostMosqueId
    ? mosques.find((m) => m.id === hostMosqueId) || null
    : null;
  const activeHostMosque = schedule?.hostMosqueId
    ? mosques.find((m) => m.id === schedule.hostMosqueId) || null
    : null;

  return (
    <div className="max-w-4xl flex flex-col gap-6">
      {/* Schedule Form */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            إدراج موعد اليوم القرآني والمسجد المستضيف
          </h2>
          {archives.length > 0 && (
            <span className="px-3 py-1 rounded-full bg-info-container text-on-info-container font-label text-label-sm tabular-nums">
              أيام مؤرشفة: {archives.length}
            </span>
          )}
        </div>

        {(phaseInfo.phase === 'ended' || (!schedule && archives.length > 0)) &&
          !phaseInfo.isRestoredArchive && (
          <div className="p-3.5 rounded-sm bg-info-container/45 border border-light-primary/25 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0 mt-0.5">
                restart_alt
              </span>
              <div className="text-body-sm text-light-on-surface">
                <strong>بدء يوم قرآني جديد:</strong> تبقى بيانات اليوم الأخير ظاهرة حالياً للجميع. عند تحديد موعد جديد والضغط على «أدرج اليوم القرآني» أو «بدء يوم جديد الآن»، سيتم تصفير السجلات تلقائياً لتسجيل اليوم الجديد مع حفظ اليوم السابق في الأرشيف أدناه.
              </div>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleStartFreshDayNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container disabled:opacity-60 shrink-0"
            >
              <span className="material-symbols-outlined text-[17px]">play_circle</span>
              <span>بدء يوم جديد الآن (تصفير السجلات)</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ThemedDatePicker label="تاريخ البداية" value={startDate} onChange={setStartDate} />
          <ThemedTimePicker label="ساعة البداية" value={startTime} onChange={setStartTime} />
          <ThemedDatePicker label="تاريخ الانتهاء" value={endDate} onChange={setEndDate} />
          <ThemedTimePicker label="ساعة الانتهاء" value={endTime} onChange={setEndTime} />
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="font-label text-label-md">
              المسجد المستضيف لليوم القرآني (وجهة الباصات والمشاركين على الخريطة)
            </span>
            <AppSelect
              value={hostMosqueId}
              onChange={setHostMosqueId}
              placeholder="— اختر المسجد المستضيف —"
              searchPlaceholder="ابحث باسم المسجد..."
              options={[
                { value: '', label: '— اختر المسجد المستضيف —' },
                ...mosques.map((m) => {
                  const hasPin =
                    m.latitude !== null &&
                    m.latitude !== undefined &&
                    m.longitude !== null &&
                    m.longitude !== undefined;
                  return {
                    value: m.id,
                    label: `${m.name} (${m.mosqueType})`,
                    subLabel: hasPin ? 'موقع الخريطة محدد' : 'بدون إحداثيات خريطة',
                  };
                }),
              ]}
            />
            {selectedHostMosque &&
              (selectedHostMosque.latitude === null || selectedHostMosque.latitude === undefined) && (
                <span className="text-body-sm text-warning">
                  تنبيه: هذا المسجد لم يُحدد موقعه على خرائط Google بعد — حدده من قسم المساجد لتفعيل عرض مسار الباصات إليه على الخريطة.
                </span>
              )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-light-outline-variant">
          <p className="text-body-sm text-light-on-surface-variant">
            عند الإدراج، يُفعّل التنبيه للمعلمين لتحديد مسارات الطلاب وتُربط وجهة الباصات بالمسجد المستضيف.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {schedule && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleClear}
                className="px-4 py-2.5 rounded-sm border border-light-outline-variant text-light-error font-label text-label-md hover:bg-light-error-container/30 disabled:opacity-60"
              >
                إلغاء الموعد
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={handleSchedule}
              className="px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              {submitting ? 'جاري الحفظ...' : 'أدرج اليوم القرآني'}
            </button>
          </div>
        </div>
      </section>

      {/* Current Status Summary Card */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface-variant">
              حالة اليوم القرآني الحالية
            </span>
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              {phaseInfo.cardTitle}
            </h3>
            <p className="text-body-md text-light-on-surface-variant">{phaseInfo.cardDesc}</p>
            {activeHostMosque && (
              <span className="inline-flex items-center gap-1.5 text-body-sm text-light-primary font-medium mt-1">
                <span className="material-symbols-outlined text-[16px]">mosque</span>
                <span>المسجد المستضيف: {activeHostMosque.name}</span>
              </span>
            )}
          </div>
          <span
            className={`px-3.5 py-1.5 rounded-full font-label text-label-md shrink-0 ${phaseInfo.badgeClass}`}
          >
            {phaseInfo.pillText}
          </span>
        </div>

        {/* Live / Active Day Quick Controls: Extend or End Immediately */}
        {!phaseInfo.isRestoredArchive &&
          schedule &&
          (phaseInfo.phase === 'live' || phaseInfo.phase === 'ended') && (
          <div className="pt-4 border-t border-light-outline-variant flex flex-col gap-3">
            <span className="font-label text-label-md text-light-on-surface">
              إدارة اليوم القرآني الجاري (تمديد الوقت أو الإنهاء الفوري)
            </span>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleExtend(15)}
                  className="px-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:border-light-primary disabled:opacity-60"
                >
                  +15 دقيقة
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleExtend(30)}
                  className="px-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:border-light-primary disabled:opacity-60"
                >
                  +30 دقيقة
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleExtend(60)}
                  className="px-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:border-light-primary disabled:opacity-60"
                >
                  +60 دقيقة
                </button>
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={customExtendMins}
                    onChange={(e) => setCustomExtendMins(e.target.value)}
                    aria-label="دقائق التمديد"
                    className="w-20 rounded-sm border border-light-outline-variant px-2.5 py-2 font-mono text-body-sm"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleExtend(Number(customExtendMins))}
                    className="px-3 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90 disabled:opacity-60"
                  >
                    تمديد (دقيقة)
                  </button>
                </div>
              </div>

              {phaseInfo.phase === 'live' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmEndOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-95 disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]">stop_circle</span>
                  <span>إنهاء اليوم القرآني الآن</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Archived Previous Quran Days */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant pb-3">
          <div>
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              الأيام القرآنية السابقة (الأرشيف)
            </h3>
            <p className="text-body-sm text-light-on-surface-variant">
              يمكنك إرجاع بيانات أي يوم قرآني سابق لتظهر عند جميع مستخدمي المجمع (المشرفين والمعلمين والطلاب وأولياء الأمور) دون حذف بيانات آخر يوم
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenAllDaysSummary && (
              <button
                type="button"
                onClick={onOpenAllDaysSummary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-info-container text-on-info-container font-label text-label-sm hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[16px]">analytics</span>
                <span>إحصائية جميع الأيام القرآنية</span>
              </button>
            )}
            <span className="px-3 py-1 rounded-full bg-light-surface-container-high text-light-on-surface-variant font-label text-label-sm tabular-nums">
              {archives.length} {archives.length === 1 ? 'يوم' : 'أيام'}
            </span>
          </div>
        </div>

        {archives.length === 0 ? (
          <div className="p-6 rounded-sm bg-light-surface-container-low border border-light-outline-variant/70 text-center text-body-sm text-light-on-surface-variant">
            لا توجد أيام قرآنية مؤرشفة بعد. عند إنهاء اليوم القرآني أو بدء يوم جديد، يتم حفظ نسخة كاملة من اليوم السابق هنا تلقائياً.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {archives.map((arch) => {
              const isSelected = selectedArchiveId === arch.id;
              const fmt = new Intl.DateTimeFormat('ar-SA', {
                dateStyle: 'medium',
                timeStyle: 'short',
              });
              return (
                <article
                  key={arch.id}
                  className={`p-4 rounded-sm border flex flex-col gap-3 transition-colors ${
                    isSelected
                      ? 'border-light-primary bg-info-container/25 ring-1 ring-light-primary/30'
                      : 'border-light-outline-variant bg-light-surface-container-low'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-light-primary text-light-on-primary font-label text-[11px] tabular-nums">
                          اليوم {arch.dayNumber}
                        </span>
                        <h4 className="font-title text-title-md text-light-on-surface">
                          {arch.title}
                        </h4>
                        {isSelected && (
                          <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[11px] font-semibold">
                            مفعّل ومُسترجع عند الجميع الآن
                          </span>
                        )}
                      </div>
                      <span className="text-body-sm text-light-on-surface-variant">
                        من {fmt.format(new Date(arch.startsAt))} إلى {fmt.format(new Date(arch.endsAt))}
                        {arch.hostMosqueName ? ` • المسجد المستضيف: ${arch.hostMosqueName}` : ''}
                      </span>
                    </div>

                    {onSelectArchive && (
                      <button
                        type="button"
                        disabled={archiveSwitching}
                        onClick={() => onSelectArchive(isSelected ? null : arch.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm font-label text-label-sm shrink-0 disabled:opacity-60 ${
                          isSelected
                            ? 'border border-light-primary bg-light-surface-container-lowest text-light-primary hover:bg-light-surface-container'
                            : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[17px]">
                          {isSelected ? 'today' : 'history'}
                        </span>
                        <span>
                          {isSelected
                            ? 'العودة لبيانات آخر يوم عند الجميع'
                            : 'إرجاع بيانات هذا اليوم عند الجميع'}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-label-sm font-label">
                    <span className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant tabular-nums">
                      الحضور: {arch.summary.presentStudents} / {arch.summary.totalStudents} طالب
                    </span>
                    <span className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant tabular-nums">
                      المختبرون: {arch.summary.testedStudents}
                    </span>
                    <span className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant tabular-nums">
                      المتوسط: {arch.summary.avgScore !== null ? `${arch.summary.avgScore}%` : '—'}
                    </span>
                    <span className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant tabular-nums">
                      المعلمون الحاضرون: {arch.summary.presentTeachers}
                    </span>
                    <span className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant tabular-nums">
                      الحلقات: {arch.halaqat.length}
                    </span>
                    <span className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant tabular-nums">
                      اللجان: {arch.summary.committeesCount}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmModal
        open={confirmEndOpen}
        title="إنهاء اليوم القرآني الآن؟"
        description="سيتم إنهاء اليوم القرآني الجاري وأرشفته في سجل الأيام السابقة مع بقاء جميع بيانات ونتائج هذا اليوم ظاهرة للجميع حتى تعيين يوم قرآني جديد."
        confirmLabel="نعم، إنهاء وأرشفة اليوم"
        isBusy={submitting}
        onCancel={() => setConfirmEndOpen(false)}
        onConfirm={handleEndNow}
      />
    </div>
  );
};

export const RestoredArchiveBanner: React.FC<{ archive: QuranDayArchiveRecord | null }> = ({
  archive,
}) => {
  if (!archive) return null;
  const archDate = formatQuranDayBadgeDate(archive.startsAt);
  return (
    <div
      role="status"
      className="rounded-md border border-light-primary/35 bg-info-container/45 text-on-info-container px-4 py-3 flex flex-wrap items-center justify-between gap-2.5"
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0">
          history
        </span>
        <div className="text-body-sm">
          <strong>استعراض يوم قرآني مُسترجع:</strong>{' '}
          <span>
            تظهر الآن بيانات{' '}
            {archDate ? `يوم قرآني بتاريخ ${archDate}` : archive.title} (
            {archive.title}) بناءً على إرجاع مدير المجمع — للعرض والقراءة فقط.
          </span>
        </div>
      </div>
      <span className="px-2.5 py-0.5 rounded-full bg-light-primary text-light-on-primary font-label text-[11px] shrink-0">
        وضع الاستعراض
      </span>
    </div>
  );
};
