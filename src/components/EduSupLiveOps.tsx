import React, { useMemo, useState } from 'react';
import {
  buildWhatsAppLink,
  completeStudentHalqaTransfer,
  initiateStudentHalqaTransfer,
} from '../services/platformService';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  StudentTransferRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { ModalShell } from './ModalShell';

interface EduSupLiveOpsProps {
  complexId: string;
  currentUserId: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  transfers: StudentTransferRecord[];
  phaseInfo: QuranDayPhaseInfo;
  nowMs: number;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const DELAY_THRESHOLD_MS = 3 * 60 * 1000;

export const EduSupLiveOps: React.FC<EduSupLiveOpsProps> = ({
  complexId,
  currentUserId,
  mosques,
  halaqat,
  committees,
  users,
  transfers,
  phaseInfo,
  nowMs,
  onRefresh,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<'committees' | 'halaqat'>('halaqat');
  const [transferTargetModal, setTransferTargetModal] = useState<{
    student: UserProfile;
    fromHalqa: HalqaRecord;
  } | null>(null);
  const [destHalqaId, setDestHalqaId] = useState('');
  const [assignedAdminId, setAssignedAdminId] = useState('');
  const [resolveDelayModal, setResolveDelayModal] = useState<StudentTransferRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);
  const adminStaffUsers = useMemo(
    () =>
      users.filter((u) => u.role === 'admin_staff' || u.role === 'admin_supervisor'),
    [users]
  );

  // Latest transfer status per student
  const activeTransferByStudent = useMemo(() => {
    const map = new Map<string, StudentTransferRecord>();
    for (const tr of transfers) {
      if (!map.has(tr.studentId)) {
        map.set(tr.studentId, tr);
      }
    }
    return map;
  }, [transfers]);

  const delayedTransfers = useMemo(() => {
    return transfers.filter((tr) => {
      if (tr.status !== 'transferring') return false;
      const elapsed = nowMs - new Date(tr.requestedAt).getTime();
      return elapsed > DELAY_THRESHOLD_MS;
    });
  }, [transfers, nowMs]);

  if (phaseInfo.phase !== 'live') {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
        <span className="material-symbols-outlined text-[40px] text-light-primary">schedule</span>
        <h2 className="font-headline text-headline-md text-light-on-surface">
          لا يوجد يوم قرآني جارٍ حالياً
        </h2>
        <p className="text-body-md text-light-on-surface-variant max-w-lg">
          {phaseInfo.cardTitle} — {phaseInfo.cardDesc}
        </p>
        <span className={`px-3.5 py-1 rounded-full font-label text-label-md ${phaseInfo.badgeClass}`}>
          {phaseInfo.badgeText}
        </span>
      </section>
    );
  }

  const openTransferModal = (student: UserProfile, fromHalqa: HalqaRecord) => {
    setTransferTargetModal({ student, fromHalqa });
    const otherHalqa = halaqat.find((h) => h.id !== fromHalqa.id);
    setDestHalqaId(otherHalqa?.id || '');
    setAssignedAdminId(adminStaffUsers[0]?.id || '');
  };

  const handleStartTransfer = async () => {
    if (!transferTargetModal) return;
    const targetHalqa = destHalqaId ? halqaById.get(destHalqaId) : undefined;
    setSubmitting(true);
    const res = await initiateStudentHalqaTransfer({
      complexId,
      studentId: transferTargetModal.student.id,
      studentName: transferTargetModal.student.name,
      fromHalqaId: transferTargetModal.fromHalqa.id,
      fromHalqaName: transferTargetModal.fromHalqa.name,
      toHalqaId: targetHalqa?.id || null,
      toHalqaName: targetHalqa?.name || 'حلقة / لجنة أخرى',
      teacherId: transferTargetModal.fromHalqa.teacherId || null,
      adminStaffId: assignedAdminId || null,
      createdById: currentUserId,
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setTransferTargetModal(null);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تم إرسال طلب نقل «${transferTargetModal.student.name}» وإشعار الإداري والمعلم (جاري النقل).`,
    });
  };

  const handleCompleteTransfer = async (transferId: string, studentName?: string) => {
    setSubmitting(true);
    const res = await completeStudentHalqaTransfer(transferId);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setResolveDelayModal(null);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: studentName ? `تم تأكيد نقل «${studentName}» بنجاح.` : 'تم تأكيد إتمام النقل.',
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* >3 Minute Delayed Transfer Alert Banner */}
      {delayedTransfers.map((tr) => {
        const student = userById.get(tr.studentId);
        const mins = Math.max(4, Math.floor((nowMs - new Date(tr.requestedAt).getTime()) / 60000));
        return (
          <div
            key={tr.id}
            role="alert"
            className="rounded-md bg-light-error-container border border-light-error/30 text-light-on-error-container px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[22px] text-light-error shrink-0">
                notification_important
              </span>
              <span className="font-label text-label-md">
                تنبيه إشعارات: استغرق نقل الطالب «{student?.name || 'طالب'}» إلى «
                {(tr.toHalqaId && halqaById.get(tr.toHalqaId)?.name) || 'الحلقة الهدف'}» أكثر من 3 دقائق ({mins} دقيقة).
              </span>
            </div>
            <button
              type="button"
              onClick={() => setResolveDelayModal(tr)}
              className="px-3.5 py-2 min-h-[40px] rounded-sm bg-light-error text-light-on-error font-label text-label-md shrink-0"
            >
              حل المشكلة
            </button>
          </div>
        );
      })}

      {/* Live Ops Sub-tabs */}
      <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('halaqat')}
            className={`px-4 py-2 min-h-[42px] rounded-sm font-label text-label-md transition-colors ${
              subTab === 'halaqat'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            الحلقات والنقل المباشر ({halaqat.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('committees')}
            className={`px-4 py-2 min-h-[42px] rounded-sm font-label text-label-md transition-colors ${
              subTab === 'committees'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            اللجان ({committees.length})
          </button>
        </div>

        <span className={`px-3 py-1 rounded-full font-label text-label-md ${phaseInfo.badgeClass}`}>
          {phaseInfo.badgeText}
        </span>
      </div>

      {subTab === 'committees' ? (
        committees.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
            لا توجد لجان نشطة حالياً.
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {committees.map((c) => {
              const cStudents = students.filter((s) => s.quranCommitteeId === c.id);
              const waiting = cStudents.filter(
                (s) => !s.hasTested && s.id !== c.currentlyRecitingStudentId
              );
              const reciting = c.currentlyRecitingStudentId
                ? userById.get(c.currentlyRecitingStudentId)
                : cStudents.find((s) => s.recitationStatus === 'قيد التسميع');
              return (
                <article
                  key={c.id}
                  className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-headline text-title-md text-light-on-surface">{c.name}</h3>
                      <span className="text-body-sm text-light-on-surface-variant">
                        {(c.mosqueId && mosqueById.get(c.mosqueId)?.name) || 'مقر المجمع الرئيسي'}
                      </span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-md tabular-nums">
                      في الانتظار: {waiting.length}
                    </span>
                  </div>
                  <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm flex flex-col gap-1">
                    <div>
                      <span className="text-light-on-surface-variant">يختبر الآن: </span>
                      <strong className="text-light-primary">
                        {reciting?.name || 'بانتظار طالب'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-light-on-surface-variant">المشايخ: </span>
                      <span>{c.sheikhNames || '—'}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )
      ) : halaqat.length === 0 ? (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
          لا توجد حلقات مسجلة في المجمع.
        </div>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {halaqat.map((h) => {
            const hStudents = students.filter((s) => s.halqaId === h.id);
            const scored = hStudents.filter((s) => s.examScore !== null && s.examScore !== undefined);
            const perf =
              scored.length > 0
                ? `${(scored.reduce((a, b) => a + (b.examScore || 0), 0) / scored.length).toFixed(1)}%`
                : '—';
            const teacher = h.teacherId ? userById.get(h.teacherId) : null;
            const mosque = mosqueById.get(h.mosqueId);

            return (
              <article
                key={h.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col"
              >
                <div className="px-4 py-3.5 bg-light-surface-container-low border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-headline text-title-md text-light-on-surface">{h.name}</h3>
                    <span className="text-body-sm text-light-on-surface-variant">
                      {mosque?.name || '—'} • المعلم: {teacher?.name || 'غير معين'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-mono text-label-md tabular-nums">
                      الأداء: {perf}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-sm bg-info-container text-on-info-container font-mono text-label-md tabular-nums">
                      {hStudents.length} طلاب
                    </span>
                  </div>
                </div>

                <div className="p-4 flex flex-col gap-2">
                  {hStudents.length === 0 ? (
                    <span className="text-body-sm text-light-on-surface-variant">
                      لا يوجد طلاب في هذه الحلقة.
                    </span>
                  ) : (
                    hStudents.map((st, idx) => {
                      const tr = activeTransferByStudent.get(st.id);
                      const isTransferring = tr?.status === 'transferring';
                      const isCompleted = tr?.status === 'completed';

                      return (
                        <div
                          key={st.id}
                          className="p-3 rounded bg-light-surface-container-low/70 border border-light-outline-variant flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-light-primary/10 text-light-primary font-mono text-label-sm flex items-center justify-center shrink-0 tabular-nums">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <strong className="font-medium block truncate">{st.name}</strong>
                              <span className="text-body-sm text-light-on-surface-variant">
                                {st.recitationStatus}
                                {tr?.toHalqaId
                                  ? ` • إلى: ${halqaById.get(tr.toHalqaId)?.name || 'حلقة أخرى'}`
                                  : ''}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {isTransferring ? (
                              <>
                                <span className="px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                                  جاري النقل
                                </span>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleCompleteTransfer(tr.id, st.name)}
                                  className="px-3 py-1.5 min-h-[38px] rounded-sm bg-success text-white font-label text-label-sm"
                                >
                                  تم النقل
                                </button>
                              </>
                            ) : isCompleted ? (
                              <>
                                <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                                  تم النقل
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openTransferModal(st, h)}
                                  className="px-3 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant text-light-primary font-label text-label-sm hover:bg-light-surface-container-lowest"
                                >
                                  نقل لحلقة أخرى
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openTransferModal(st, h)}
                                className="px-3 py-1.5 min-h-[38px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
                              >
                                نقل لحلقة أخرى
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Initiate Halqa Transfer Modal */}
      <ModalShell
        open={Boolean(transferTargetModal)}
        onClose={() => setTransferTargetModal(null)}
        title={
          transferTargetModal
            ? `نقل الطالب: ${transferTargetModal.student.name}`
            : 'نقل لحلقة أخرى'
        }
        subtitle={
          transferTargetModal
            ? `الحلقة الحالية: ${transferTargetModal.fromHalqa.name}`
            : undefined
        }
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTransferTargetModal(null)}
              className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleStartTransfer}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {submitting ? 'جارٍ الإرسال...' : 'بدء النقل وإشعار الإداري'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الحلقة المنقول إليها</span>
            <AppSelect
              value={destHalqaId}
              onChange={setDestHalqaId}
              searchable
              placeholder="اختر الحلقة"
              options={[
                { value: '', label: 'حلقة / لجنة أخرى' },
                ...halaqat
                  .filter((h) => h.id !== transferTargetModal?.fromHalqa.id)
                  .map((h) => ({
                    value: h.id,
                    label: h.name,
                    subLabel: mosqueById.get(h.mosqueId)?.name || '',
                  })),
              ]}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الإداري المكلف بالتنفيذ</span>
            <AppSelect
              value={assignedAdminId}
              onChange={setAssignedAdminId}
              searchable
              placeholder="تعيين تلقائي لأحد الإداريين"
              options={[
                { value: '', label: 'تعيين تلقائي لأحد الإداريين' },
                ...adminStaffUsers.map((a) => ({
                  value: a.id,
                  label: a.name,
                  subLabel: (a.mosqueId && mosqueById.get(a.mosqueId)?.name) || '',
                })),
              ]}
            />
          </div>

          <p className="text-body-sm text-light-on-surface-variant bg-info-container/40 p-3 rounded border border-light-outline-variant">
            عند بدء النقل ستتحول الحالة إلى «جاري النقل»، وتصل مهمة فورية للإداري وإشعار للمعلم، وبمجرد تأكيد الإداري أو الضغط على «تم النقل» تكتمل العملية.
          </p>
        </div>
      </ModalShell>

      {/* Delayed Transfer Resolution Modal (> 3 mins) */}
      <ModalShell
        open={Boolean(resolveDelayModal)}
        onClose={() => setResolveDelayModal(null)}
        title="معالجة تأخر نقل الطالب"
        subtitle="تجاوزت عملية النقل 3 دقائق وما زالت بانتظار التأكيد"
        maxWidthClass="max-w-md"
        footer={
          resolveDelayModal && (
            <>
              <button
                type="button"
                onClick={() => setResolveDelayModal(null)}
                className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إغلاق
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  handleCompleteTransfer(
                    resolveDelayModal.id,
                    userById.get(resolveDelayModal.studentId)?.name
                  )
                }
                className="px-4 py-2 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md disabled:opacity-60"
              >
                تم النقل
              </button>
            </>
          )
        }
      >
        {resolveDelayModal &&
          (() => {
            const student = userById.get(resolveDelayModal.studentId);
            const adminUser = resolveDelayModal.adminStaffId
              ? userById.get(resolveDelayModal.adminStaffId)
              : adminStaffUsers[0];
            const teacherUser = resolveDelayModal.teacherId
              ? userById.get(resolveDelayModal.teacherId)
              : null;

            const renderContactCard = (title: string, person: UserProfile | null | undefined) => (
              <div className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-primary">{title}</span>
                  <strong className="font-medium text-light-on-surface">
                    {person?.name || 'غير معين'}
                  </strong>
                </div>
                {person?.phone ? (
                  <div className="flex flex-wrap gap-2">
                    {buildWhatsAppLink(person.phone) && (
                      <a
                        href={buildWhatsAppLink(person.phone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-sm bg-success text-white font-label text-label-sm"
                      >
                        <span className="material-symbols-outlined text-[16px]">chat</span>
                        <span>واتساب</span>
                      </a>
                    )}
                    <a
                      href={`tel:${person.phone}`}
                      className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
                    >
                      <span className="material-symbols-outlined text-[16px]">call</span>
                      <span>اتصال ({person.phone})</span>
                    </a>
                  </div>
                ) : (
                  <span className="text-body-sm text-light-on-surface-variant">
                    لا يوجد رقم هاتف مسجل للتواصل المباشر.
                  </span>
                )}
              </div>
            );

            return (
              <div className="flex flex-col gap-3">
                <div className="p-3 rounded bg-light-error-container/60 text-light-on-error-container text-body-md">
                  الطالب: <strong>{student?.name || '—'}</strong> • الوجهة:{' '}
                  <strong>
                    {(resolveDelayModal.toHalqaId && halqaById.get(resolveDelayModal.toHalqaId)?.name) ||
                      'حلقة / لجنة أخرى'}
                  </strong>
                </div>
                {renderContactCard('الإداري المكلف بالنقل', adminUser)}
                {renderContactCard('المعلم المختص بالحلقة', teacherUser)}
              </div>
            );
          })()}
      </ModalShell>
    </div>
  );
};
