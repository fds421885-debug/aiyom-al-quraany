import React, { useEffect, useState } from 'react';
import {
  dispatchLateStudentTaskToAdmins,
  LateArrivalBatchSummary,
  LateStudentArrivalResult,
  markStudentDeliveredToHalqa,
} from '../services/platformService';
import { UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { ModalShell } from './ModalShell';

interface LateArrivalResultModalProps {
  summary: LateArrivalBatchSummary | null;
  complexId?: string;
  markerRole?: UserRole;
  markerUserId?: string;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const LateArrivalResultModal: React.FC<LateArrivalResultModalProps> = ({
  summary,
  complexId,
  markerRole,
  markerUserId,
  onClose,
  onRefresh,
  onShowToast,
}) => {
  const [handledStudentIds, setHandledStudentIds] = useState<Record<string, 'delivered' | 'task'>>({});
  const [busyStudentId, setBusyStudentId] = useState<string | null>(null);
  const [closingBusy, setClosingBusy] = useState(false);

  useEffect(() => {
    setHandledStudentIds({});
    setBusyStudentId(null);
    setClosingBusy(false);
  }, [summary]);

  const isOpen =
    Boolean(summary) &&
    ((summary?.teachers.length || 0) > 0 ||
      (summary?.coordinators.length || 0) > 0 ||
      (summary?.students.length || 0) > 0);

  const isAdminStaff = markerRole === 'admin_staff';

  const unhandledNonAdminStudents: LateStudentArrivalResult[] =
    !summary || isAdminStaff
      ? []
      : summary.students.filter((s) => !handledStudentIds[s.studentId]);

  const handleDeliverStudent = async (s: LateStudentArrivalResult) => {
    setBusyStudentId(s.studentId);
    const res = await markStudentDeliveredToHalqa(s.studentId);
    setBusyStudentId(null);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setHandledStudentIds((prev) => ({ ...prev, [s.studentId]: 'delivered' }));
    onShowToast({
      type: 'success',
      text: `تم تأكيد نقل «${s.studentName}» إلى حلقة ${s.sahabaName} (الشيخ ${s.teacherName}).`,
    });
    await onRefresh();
  };

  const handleSendToAdmins = async (s: LateStudentArrivalResult) => {
    if (!complexId) return;
    setBusyStudentId(s.studentId);
    const res = await dispatchLateStudentTaskToAdmins({
      complexId,
      studentId: s.studentId,
      studentName: s.studentName,
      sahabaName: s.sahabaName,
      teacherId: s.teacherId,
      teacherName: s.teacherName,
      createdById: markerUserId || null,
    });
    setBusyStudentId(null);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setHandledStudentIds((prev) => ({ ...prev, [s.studentId]: 'task' }));
    onShowToast({
      type: 'success',
      text: `أُرسلت مهمة نقل «${s.studentName}» إلى حلقة ${s.sahabaName} لقائمة الإداريين.`,
    });
    await onRefresh();
  };

  const handleCloseAndDispatchRemaining = async () => {
    if (!summary) {
      onClose();
      return;
    }
    if (!isAdminStaff && complexId && unhandledNonAdminStudents.length > 0) {
      setClosingBusy(true);
      await Promise.all(
        unhandledNonAdminStudents.map((s) =>
          dispatchLateStudentTaskToAdmins({
            complexId,
            studentId: s.studentId,
            studentName: s.studentName,
            sahabaName: s.sahabaName,
            teacherId: s.teacherId,
            teacherName: s.teacherName,
            createdById: markerUserId || null,
          })
        )
      );
      setClosingBusy(false);
      onShowToast({
        type: 'success',
        text: `نزلت مهام نقل ${unhandledNonAdminStudents.length} طالب في قائمة الإداريين الميدانيين.`,
      });
      await onRefresh();
    }
    onClose();
  };

  return (
    <ModalShell
      open={isOpen}
      onClose={closingBusy ? undefined : () => void handleCloseAndDispatchRemaining()}
      maxWidthClass="max-w-xl"
      title="تحديث تلقائي — التوجيه اللحظي للحضور"
      subtitle="تم إعادة التوازن وتوزيع القادمين فوراً على الحلقات واللجان"
      footer={
        <button
          type="button"
          disabled={closingBusy || busyStudentId !== null}
          onClick={() => void handleCloseAndDispatchRemaining()}
          className="px-5 py-2.5 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
        >
          {closingBusy
            ? 'جاري التنفيذ...'
            : unhandledNonAdminStudents.length > 0
            ? 'إغلاق وإرسال المهام للإداريين'
            : 'تم'}
        </button>
      }
    >
      {summary && (
        <div className="flex flex-col gap-4">
          {/* Newly arrived Teachers */}
          {summary.teachers.map((t) => (
            <div
              key={t.teacherId}
              className="rounded-md border border-success/30 bg-success-container/35 p-4 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-label-sm font-label text-success block">
                    تفعيل حلقة معلم قادم
                  </span>
                  <strong className="font-headline text-title-md text-light-on-surface">
                    الشيخ «{t.teacherName}» ← حلقة «{t.sahabaName}»
                  </strong>
                </div>
                <span className="material-symbols-outlined text-[24px] text-success shrink-0">
                  cast_for_education
                </span>
              </div>

              {t.error ? (
                <p className="text-body-sm text-light-error">{t.error}</p>
              ) : (
                <>
                  <p className="text-body-sm text-light-on-surface tabular-nums">
                    تم سحب <strong>{t.movedCount}</strong>{' '}
                    {t.movedCount === 1 ? 'طالب' : 'طلاب'} من الحلقات الأقل إنجازاً (
                    {t.totalJuz} جزء) ونزلت مهام النقل للإداريين الميدانيين.
                  </p>
                  {t.studentNames.length > 0 && (
                    <div className="text-body-sm text-light-on-surface-variant bg-light-surface-container-lowest/90 border border-light-outline-variant rounded-sm px-3 py-2">
                      الطلاب المنقولون: {t.studentNames.join('، ')}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}

          {/* Newly arrived Educational Coordinators */}
          {summary.coordinators.map((c) => (
            <div
              key={c.coordinatorId}
              className="rounded-md border border-light-primary/30 bg-info-container/40 p-4 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-label-sm font-label text-light-primary block">
                    توزيع منسق تعليمي قادم
                  </span>
                  <strong className="font-headline text-title-md text-light-on-surface">
                    المنسق «{c.coordinatorName}» ← {c.committeeName}
                  </strong>
                </div>
                <span className="material-symbols-outlined text-[24px] text-light-primary shrink-0">
                  groups
                </span>
              </div>

              {c.error ? (
                <p className="text-body-sm text-light-error">{c.error}</p>
              ) : (
                <>
                  <p className="text-body-sm text-light-on-surface tabular-nums">
                    {c.mode === 'solo'
                      ? 'لجنة فردية (سؤال واحد لكل وحدة بدون طلاب مسجده أو حلقته).'
                      : 'انضم للجنة ثنائية قائمة.'}{' '}
                    تم تخفيف الضغط عن اللجان الأكثر ازدحاماً بنقل{' '}
                    <strong>{c.movedStudents}</strong> طالب.
                  </p>
                  {c.studentNames.length > 0 && (
                    <div className="text-body-sm text-light-on-surface-variant bg-light-surface-container-lowest/90 border border-light-outline-variant rounded-sm px-3 py-2">
                      الطلاب الموجهون للجنة: {c.studentNames.join('، ')}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}

          {/* Newly arrived Late Students */}
          {summary.students.map((s) => {
            const state = handledStudentIds[s.studentId];
            const isBusy = busyStudentId === s.studentId;
            return (
              <div
                key={s.studentId}
                className="rounded-md border border-warning/35 bg-warning-container/25 p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-label-sm font-label text-warning block">
                      توجيه طالب قادم متأخر
                    </span>
                    <strong className="font-headline text-title-md text-light-on-surface">
                      الطالب «{s.studentName}» ← حلقة «{s.sahabaName}»
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant block">
                      المعلم المسؤول: الشيخ {s.teacherName}
                    </span>
                  </div>
                  <span className="material-symbols-outlined text-[24px] text-warning shrink-0">
                    school
                  </span>
                </div>

                {isAdminStaff ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-body-sm text-success font-medium">
                      {state === 'delivered'
                        ? 'تم تسليم الطالب للحلقة بنجاح ✓'
                        : `تم تعيين حلقته مباشرة: حلقة ${s.sahabaName}`}
                    </span>
                    {!state && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeliverStudent(s)}
                        className="px-3.5 py-2 min-h-[38px] rounded-sm bg-success text-white font-label text-label-sm hover:opacity-95 disabled:opacity-50"
                      >
                        {isBusy ? 'جاري التأكيد...' : 'تأكيد التسليم للشيخ'}
                      </button>
                    )}
                  </div>
                ) : state ? (
                  <div className="text-body-sm font-medium text-success">
                    {state === 'delivered'
                      ? 'تم تسجيل نقل الطالب للشيخ بنجاح ✓'
                      : 'تم إرسال مهمة النقل لقائمة الإداريين الميدانيين ✓'}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDeliverStudent(s)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-sm bg-success text-white font-label text-label-sm hover:opacity-95 disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[17px]">check_circle</span>
                      <span>{isBusy ? 'جاري النقل...' : 'تم النقل'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSendToAdmins(s)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-sm hover:bg-light-surface-container disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[17px]">close</span>
                      <span>إرسال مهمة للإداريين</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
};
