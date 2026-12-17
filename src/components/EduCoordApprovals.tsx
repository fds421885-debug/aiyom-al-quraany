import React, { useMemo, useState } from 'react';
import { approveOrRejectStudentPlan } from '../services/platformService';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { ModalShell } from './ModalShell';
import { NoTeacherBadge } from './NoTeacherBadge';

interface EduCoordApprovalsProps {
  mosque: MosqueRecord;
  mosqueHalaqat: HalqaRecord[];
  mosqueUsers: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const EduCoordApprovals: React.FC<EduCoordApprovalsProps> = ({
  mosque,
  mosqueHalaqat,
  mosqueUsers,
  onRefresh,
  onShowToast,
}) => {
  const [selectedHalqaId, setSelectedHalqaId] = useState<string>('');
  const [rejectStudent, setRejectStudent] = useState<UserProfile | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const mosqueStudents = useMemo(
    () => mosqueUsers.filter((u) => u.role === 'student'),
    [mosqueUsers]
  );
  const teacherById = useMemo(
    () => new Map(mosqueUsers.filter((u) => u.role === 'teacher').map((t) => [t.id, t])),
    [mosqueUsers]
  );

  const halqaGroups = useMemo(() => {
    const groups = mosqueHalaqat.map((h) => {
      const students = mosqueStudents.filter(
        (s) => s.halqaId === h.id || s.halqaName === h.name
      );
      const pendingCount = students.filter(
        (s) => s.planApprovalStatus === 'pending'
      ).length;
      const teacher =
        (h.teacherId && teacherById.get(h.teacherId)) ||
        Array.from(teacherById.values()).find((t) => t.halqaId === h.id) ||
        null;
      return {
        halqa: h,
        teacherName: teacher?.name || null,
        hasTeacher: Boolean(teacher),
        isUnassigned: false,
        students,
        pendingCount,
      };
    });

    // Include unassigned students of this mosque if any
    const assignedIds = new Set(groups.flatMap((g) => g.students.map((s) => s.id)));
    const unassigned = mosqueStudents.filter((s) => !assignedIds.has(s.id));
    if (unassigned.length > 0) {
      groups.push({
        halqa: {
          id: '__unassigned__',
          complexId: mosque.complexId,
          mosqueId: mosque.id,
          name: 'طلاب بدون حلقة مسندة',
          createdAt: '',
        },
        teacherName: '—',
        hasTeacher: false,
        isUnassigned: true,
        students: unassigned,
        pendingCount: unassigned.filter((s) => s.planApprovalStatus === 'pending').length,
      });
    }
    return groups;
  }, [mosqueHalaqat, mosqueStudents, teacherById, mosque]);

  const activeGroup =
    halqaGroups.find((g) => g.halqa.id === selectedHalqaId) || halqaGroups[0] || null;

  const formatTrackBadge = (s: UserProfile) => {
    const raw = (s.track || 'لم يحدد المسار').trim();
    const isPages = s.planMode
      ? s.planMode === 'pages'
      : /وجه|أوجه|وجها|صفح|تحت جزء/.test(raw) && !/جزء/.test(raw);
    return {
      isPages,
      text: isPages ? `تحت جزء / أوجه: ${raw}` : `أجزاء كاملة: ${raw}`,
    };
  };

  const handleApprove = async (s: UserProfile) => {
    setBusyId(s.id);
    const res = await approveOrRejectStudentPlan({
      studentId: s.id,
      decision: 'approved',
    });
    setBusyId(null);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تمت الموافقة على «${s.name}» ونزل تلقائياً في قائمة المشاركين لدى الإداري.`,
    });
  };

  const handleConfirmReject = async () => {
    if (!rejectStudent) return;
    setBusyId(rejectStudent.id);
    const res = await approveOrRejectStudentPlan({
      studentId: rejectStudent.id,
      decision: 'rejected',
      rejectionNote: rejectNote,
    });
    setBusyId(null);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    const name = rejectStudent.name;
    setRejectStudent(null);
    setRejectNote('');
    await onRefresh();
    onShowToast({
      type: 'warning',
      text: `أُعيد «${name}» إلى معلمه لإعادة اختيار المسار.`,
    });
  };

  if (halqaGroups.length === 0) {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
        <span className="material-symbols-outlined text-[38px] text-light-primary">fact_check</span>
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          لا توجد خطط مرفوعة من حلقات {mosque.name} بعد
        </h2>
        <p className="text-body-md text-light-on-surface-variant max-w-md">
          عند رفع المعلمين لأسماء طلابهم ومساراتهم في اليوم القرآني، ستظهر هنا للموافقة أو الرفض مع ملاحظة.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Halqa submission cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {halqaGroups.map((g) => {
          const isActive = activeGroup?.halqa.id === g.halqa.id;
          return (
            <button
              key={g.halqa.id}
              type="button"
              onClick={() => setSelectedHalqaId(g.halqa.id)}
              className={`text-right border rounded-md p-4 flex items-center justify-between gap-3 transition-colors ${
                isActive
                  ? 'border-light-primary bg-info-container/25'
                  : 'border-light-outline-variant bg-light-surface-container-lowest/95 hover:border-light-primary/60'
              }`}
            >
              <div className="min-w-0">
                <strong className="font-headline text-title-md text-light-on-surface block truncate">
                  {g.halqa.name}
                </strong>
                {g.isUnassigned ? (
                  <span className="text-body-sm text-light-on-surface-variant block truncate mt-0.5">
                    غير مندرجين تحت حلقة
                  </span>
                ) : g.hasTeacher && g.teacherName ? (
                  <span className="text-body-sm text-light-on-surface-variant block truncate mt-0.5">
                    {g.teacherName}
                  </span>
                ) : (
                  <NoTeacherBadge compact className="mt-1" />
                )}
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="px-3 py-1 rounded-full bg-info-container text-on-info-container font-label text-label-md tabular-nums">
                  رفعت {g.students.length} طلاب
                </span>
                {g.pendingCount > 0 && (
                  <span className="text-[11px] font-label text-warning tabular-nums">
                    {g.pendingCount} بانتظار الموافقة
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </section>

      {/* Active halqa student approvals list */}
      {activeGroup && (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-title-md text-light-on-surface">
              طلاب {activeGroup.halqa.name}
            </h2>
            <span className="text-body-sm text-light-on-surface-variant">
              اضغط موافقة لينزل للإداري أو رفض وإعادة الاختيار للمعلم
            </span>
          </div>

          {activeGroup.students.length === 0 ? (
            <div className="p-8 text-center text-body-md text-light-on-surface-variant">
              لم ترفع هذه الحلقة أسماء طلاب بعد.
            </div>
          ) : (
            <div className="divide-y divide-light-outline-variant">
              {activeGroup.students.map((s) => {
                const trackInfo = formatTrackBadge(s);
                const status = s.planApprovalStatus || (s.tripApproved === false ? 'rejected' : 'approved');
                const isBusy = busyId === s.id;

                return (
                  <div
                    key={s.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <strong className="font-title text-body-lg text-light-on-surface block">
                        {s.name}{' '}
                        {s.age ? (
                          <span className="text-body-sm text-light-on-surface-variant font-normal">
                            ({s.age} سنة)
                          </span>
                        ) : null}
                      </strong>
                      <p className="text-body-md text-light-primary mt-0.5">{trackInfo.text}</p>
                      {status === 'rejected' && s.planRejectionNote && (
                        <p className="text-body-sm text-light-error mt-1">
                          ملاحظة الرفض: {s.planRejectionNote}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {status === 'approved' && (
                        <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                          معتمد للإداري
                        </span>
                      )}
                      {status === 'rejected' && (
                        <span className="px-3 py-1 rounded-full bg-light-error/10 text-light-error font-label text-label-md">
                          مرفوض — أُعيد للمعلم
                        </span>
                      )}
                      {status !== 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApprove(s)}
                          className="px-3.5 py-1.5 min-h-[38px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                        >
                          موافقة
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectStudent(s);
                          setRejectNote(s.planRejectionNote || '');
                        }}
                        className="px-3.5 py-1.5 min-h-[38px] rounded-sm bg-light-error/10 text-light-error hover:bg-light-error/20 font-label text-label-md disabled:opacity-60"
                      >
                        رفض وإعادة الاختيار
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Reject Modal with Optional Note */}
      <ModalShell
        open={Boolean(rejectStudent)}
        onClose={() => setRejectStudent(null)}
        title="رفض وإعادة الاختيار للمعلم"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRejectStudent(null)}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={handleConfirmReject}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-error text-light-on-error font-label text-label-md disabled:opacity-60"
            >
              تأكيد الرفض والإعادة
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-body-md font-medium text-light-on-surface">
            الطالب: {rejectStudent?.name}
          </p>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">ملاحظة للمعلم (اختياري)</span>
            <textarea
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="اكتب سبب الرفض أو اتركه فارغاً للإعادة مباشرة..."
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
        </div>
      </ModalShell>
    </div>
  );
};
