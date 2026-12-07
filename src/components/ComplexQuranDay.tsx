import React, { useEffect, useState } from 'react';
import { clearQuranDaySchedule, upsertQuranDaySchedule } from '../services/platformService';
import { MosqueRecord, QuranDayScheduleRecord } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';

export type QuranDayPhase = 'none' | 'upcoming' | 'live' | 'ended';

export interface QuranDayPhaseInfo {
  phase: QuranDayPhase;
  badgeText: string;
  badgeClass: string;
  cardTitle: string;
  cardDesc: string;
  pillText: string;
}

export function computeQuranDayPhase(
  schedule: QuranDayScheduleRecord | null,
  nowMs: number = Date.now()
): QuranDayPhaseInfo {
  if (!schedule) {
    return {
      phase: 'none',
      badgeText: 'لم يتم تعيين يوم قرآني بعد',
      badgeClass: 'bg-light-surface-container-high text-light-on-surface-variant',
      cardTitle: 'لم يتم تعيين يوم قرآني بعد',
      cardDesc: 'حدد تاريخ ووقت البداية والنهاية والمسجد المستضيف ثم اضغط «أدرج اليوم القرآني».',
      pillText: 'غير معيّن',
    };
  }

  const startMs = new Date(schedule.startsAt).getTime();
  const endMs = new Date(schedule.endsAt).getTime();

  const fmt = new Intl.DateTimeFormat('ar-SA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const startLabel = fmt.format(new Date(schedule.startsAt));
  const endLabel = fmt.format(new Date(schedule.endsAt));

  if (nowMs < startMs) {
    const diffMs = startMs - nowMs;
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
      badgeText: 'اليوم القرآني جارٍ الآن',
      badgeClass: 'bg-success-container text-on-success-container',
      cardTitle: 'اليوم القرآني جارٍ الآن',
      cardDesc: `من ${startLabel} حتى ${endLabel} • تم تحويل قوائم الحلقات والطلاب والمعلمين تلقائياً إلى وضع «داخل اليوم القرآني».`,
      pillText: 'نشط الآن',
    };
  }

  return {
    phase: 'ended',
    badgeText: 'انتهى اليوم القرآني',
    badgeClass: 'bg-info-container text-on-info-container',
    cardTitle: 'انتهى وقت اليوم القرآني المحدد',
    cardDesc: `انتهى في ${endLabel}. يمكنك إدراج موعد جديد في أي وقت قادم.`,
    pillText: 'منتهٍ',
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

interface ComplexQuranDayProps {
  complexId: string;
  mosques: MosqueRecord[];
  schedule: QuranDayScheduleRecord | null;
  phaseInfo: QuranDayPhaseInfo;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const ComplexQuranDay: React.FC<ComplexQuranDayProps> = ({
  complexId,
  mosques,
  schedule,
  phaseInfo,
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

    await onRefresh();
    onShowToast({
      type: 'success',
      text: 'تم إدراج موعد اليوم القرآني والمسجد المستضيف بنجاح وتحديث حالة القوائم.',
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
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          إدراج موعد اليوم القرآني والمسجد المستضيف
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md">تاريخ البداية</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md">ساعة البداية</span>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md">تاريخ الانتهاء</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md">ساعة الانتهاء</span>
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>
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
                  تنبيه: هذا المسجد لم يُحدد موقعه على خرائط Google بعد — حدده من قسم المساجد لتفعيل تتبع مسار الباصات إليه.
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
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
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
      </section>
    </div>
  );
};
