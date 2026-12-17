import React, { useMemo, useState } from 'react';
import { normalizeQuranHeading } from '../data/madinahMushafData';
import {
  applyCommitteeSupervisorDecision,
  transferStudentBetweenCommittees,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  ROLE_TO_LABEL,
  UserProfile,
} from '../types';
import { formatUserMosquesLabel, getUserMosqueIds } from '../utils/mosqueHelpers';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { FormattedQuranText } from './StudentEvaluationDetails';

interface EduSupCommitteesProps {
  complexId?: string;
  currentUserId?: string;
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const EduSupCommittees: React.FC<EduSupCommitteesProps> = ({
  complexId,
  currentUserId,
  mosques,
  committees,
  users,
  onRefresh,
  onShowToast,
}) => {
  const [detailCommitteeId, setDetailCommitteeId] = useState<string | null>(null);
  const [transferStudentId, setTransferStudentId] = useState<string | null>(null);
  const [targetCommitteeId, setTargetCommitteeId] = useState('');
  const [partnerUserId, setPartnerUserId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueObjMap = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const resolveCommitteeMembers = (c: QuranCommitteeRecord): UserProfile[] => {
    const idSet = new Set<string>(c.memberIds || []);
    if (c.leadTeacherId) idSet.add(c.leadTeacherId);
    for (const u of users) {
      if (u.quranCommitteeId === c.id && u.role !== 'student') {
        idSet.add(u.id);
      }
    }
    return Array.from(idSet)
      .map((id) => userById.get(id))
      .filter((u): u is UserProfile => Boolean(u));
  };

  const normalizeCommitteeName = (val?: string | null) =>
    (val || '')
      .trim()
      .replace(/^لجنة\s+/u, '')
      .replace(/^لجنه\s+/u, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ')
      .trim();

  const isSoloCommitteeBlockedForStudent = (
    c: QuranCommitteeRecord,
    stu: UserProfile
  ): boolean => {
    const cMembers = resolveCommitteeMembers(c);
    const isSolo = c.supervisorDecision === 'continue_solo' || cMembers.length < 2;
    if (!isSolo) return false;
    const blockedMosques = new Set<string>(
      cMembers.flatMap((m) => getUserMosqueIds(m))
    );
    if (c.mosqueId) blockedMosques.add(c.mosqueId);
    const blockedHalaqat = new Set<string>(
      cMembers.map((m) => m.halqaId).filter((id): id is string => Boolean(id))
    );
    if (stu.mosqueId && blockedMosques.has(stu.mosqueId)) return true;
    if (stu.halqaId && blockedHalaqat.has(stu.halqaId)) return true;
    return false;
  };

  const resolveCommitteeVisibleStudents = (c: QuranCommitteeRecord): UserProfile[] => {
    const commNorm = normalizeCommitteeName(c.name);
    const cMembers = resolveCommitteeMembers(c);
    const isSolo = c.supervisorDecision === 'continue_solo' || cMembers.length < 2;
    return students.filter((s) => {
      if (
        s.isActive === false ||
        s.returnedAt ||
        s.committeeTransferStatus === 'returning' ||
        (s.hasTested && s.failedParts && s.failedParts.length > 0)
      ) {
        return false;
      }
      const matchesComm =
        s.quranCommitteeId === c.id ||
        (!s.quranCommitteeId &&
          Boolean(s.assignedCommittee) &&
          normalizeCommitteeName(s.assignedCommittee) === commNorm);
      if (!matchesComm) return false;
      if (isSolo && isSoloCommitteeBlockedForStudent(c, s)) return false;
      return true;
    });
  };

  const resolveWaitingStudents = (c: QuranCommitteeRecord): UserProfile[] => {
    const assigned = resolveCommitteeVisibleStudents(c);
    return assigned.filter(
      (s) =>
        !s.hasTested &&
        !s.returnedAt &&
        s.id !== c.currentlyRecitingStudentId &&
        s.committeeTransferStatus !== 'transferring'
    );
  };

  const resolveIncomingTransferStudents = (c: QuranCommitteeRecord): UserProfile[] => {
    const assigned = resolveCommitteeVisibleStudents(c);
    return assigned.filter(
      (s) => !s.hasTested && !s.returnedAt && s.committeeTransferStatus === 'transferring'
    );
  };

  const detailCommittee = useMemo(
    () => (detailCommitteeId ? committees.find((c) => c.id === detailCommitteeId) || null : null),
    [committees, detailCommitteeId]
  );

  const handleConfirmTransfer = async (st: UserProfile) => {
    if (st.hasTested || st.committeeTransferStatus === 'returning') {
      onShowToast({ type: 'error', text: 'لا يمكن نقل طالب أنهى اختباره بالفعل.' });
      return;
    }
    if (!targetCommitteeId) return;
    const dest = committees.find((c) => c.id === targetCommitteeId);
    if (!dest) return;
    const requester = currentUserId ? userById.get(currentUserId) : undefined;
    setSubmitting(true);
    const res = await transferStudentBetweenCommittees({
      complexId,
      student: st,
      fromCommitteeId: detailCommittee?.id || st.quranCommitteeId || null,
      fromCommitteeName: detailCommittee?.name || st.assignedCommittee || null,
      toCommittee: dest,
      requestedById: currentUserId || null,
      requestedByName: requester?.name || 'المشرف التعليمي',
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setTransferStudentId(null);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: res.data?.taskCreated
        ? `تم تحويل «${st.name}» إلى «${dest.name}» وإرسال مهمة نقله للإداريين.`
        : `تم نقل «${st.name}» إلى «${dest.name}».`,
    });
  };

  const suspendedCommittees = useMemo(
    () =>
      committees.filter((c) => {
        if (c.supervisorDecision === 'closed' || c.supervisorDecision === 'continue_solo') {
          return false;
        }
        const mCount = resolveCommitteeMembers(c).length;
        return mCount < 2 || c.supervisorDecision === 'pending';
      }),
    [committees, users]
  );

  const allStaffCandidates = useMemo(() => {
    const priority: Record<string, number> = {
      edu_coordinator: 1,
      teacher: 2,
      edu_supervisor: 3,
      admin_supervisor: 4,
      admin_staff: 5,
      student: 6,
    };
    return users
      .filter((u) => u.isActive && u.role !== 'system_admin' && u.role !== 'parent')
      .slice()
      .sort((a, b) => (priority[a.role] || 99) - (priority[b.role] || 99));
  }, [users]);

  const handleSupervisorDecision = async (
    c: QuranCommitteeRecord,
    decision: 'continue_solo' | 'assigned_partner' | 'closed'
  ) => {
    const partner = partnerUserId ? userById.get(partnerUserId) : undefined;
    if (decision === 'assigned_partner' && !partner) {
      onShowToast({ type: 'error', text: 'اختر الكادر البديل أولاً من القائمة.' });
      return;
    }
    setSubmitting(true);
    const res = await applyCommitteeSupervisorDecision({
      committee: c,
      decision,
      partnerUser: partner,
      otherActiveCommittees: committees.filter((x) => x.id !== c.id && x.status !== 'متوقفة'),
      committeeStudents: students.filter((s) => s.quranCommitteeId === c.id),
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setPartnerUserId('');
    await onRefresh();
    if (decision === 'continue_solo') {
      const moved = res.data?.reassignedStudents || 0;
      onShowToast({
        type: 'success',
        text:
          moved > 0
            ? `تم تفعيل «${c.name}» بمنسق واحد، ونقل ${moved} طالب من نفس مسجد المنسق تلقائياً للجان أخرى.`
            : `تم تفعيل «${c.name}» للإكمال بمنسق واحد.`,
      });
    } else if (decision === 'assigned_partner' && partner) {
      onShowToast({ type: 'success', text: `تم تعيين ${partner.name} في «${c.name}» وتفعيلها.` });
    } else {
      onShowToast({
        type: 'success',
        text: `تم إغلاق «${c.name}» وإعادة توزيع ${res.data?.reassignedStudents || 0} طالب/طلاب على اللجان النشطة وتحديث حسبة الوقت.`,
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Direct Alert for Suspended Committees Pending Supervisor Decision */}
      {suspendedCommittees.length > 0 && (
        <section className="bg-warning-container/85 border border-warning/40 rounded-md p-4 flex flex-col gap-2 text-on-warning-container">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[22px]">notification_important</span>
            <h3 className="font-headline text-title-md">
              تنبيه مباشر: {suspendedCommittees.length} لجنة معطلة لنقص منسق ثانٍ — بانتظار قرارك
            </h3>
          </div>
          <p className="text-body-sm">
            اضغط على اللجنة المحددة بالأحمر أدناه لاختيار أحد القرارات: إكمال اللجنة بمنسق واحد، تعيين كادر بديل (معلم/إداري/منسق/مشرف/طالب أو نفسك)، أو إغلاق اللجنة وإعادة حساب أوقات الاختبارات.
          </p>
        </section>
      )}

      {committees.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[36px] text-light-primary">groups</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد لجان مكونة لليوم القرآني بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            عند بدء التوزيع من قسم «التوزيع»، يتم تشكيل اللجان تلقائياً وتظهر هنا مع عدد الطلاب في الانتظار والتقييم المباشر لكل لجنة.
          </p>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {committees.map((c) => {
            const members = resolveCommitteeMembers(c);
            const fallbackSheikhs =
              members.length === 0 && c.sheikhNames
                ? c.sheikhNames
                    .split(/[،,]/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                : [];
            const memberCount = members.length > 0 ? members.length : fallbackSheikhs.length;
            const isComplete = memberCount >= 2 || c.supervisorDecision === 'continue_solo';
            const cStudents = resolveCommitteeVisibleStudents(c);
            const passedStudents = cStudents.filter((s) => s.hasTested);
            const waitingStudents = resolveWaitingStudents(c);
            const incomingStudents = resolveIncomingTransferStudents(c);
            const recitingStudent = c.currentlyRecitingStudentId
              ? userById.get(c.currentlyRecitingStudentId)
              : cStudents.find((s) => !s.hasTested && s.recitationStatus === 'قيد التسميع');

            return (
              <article
                key={c.id}
                onClick={() => {
                  setDetailCommitteeId(c.id);
                  setTransferStudentId(null);
                  const other = committees.find((x) => x.id !== c.id);
                  setTargetCommitteeId(other?.id || '');
                }}
                className={`rounded-md border-2 p-5 flex flex-col gap-3 cursor-pointer transition-colors ${
                  isComplete
                    ? 'border-success bg-light-surface-container-lowest/95 hover:bg-success-container/15'
                    : 'border-light-error bg-light-surface-container-lowest/95 hover:bg-light-error/5'
                }`}
              >
                {/* Top Waiting Count Banner + Status */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-light-outline-variant">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-warning-container text-on-warning-container font-label text-label-md tabular-nums">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        hourglass_top
                      </span>
                      <span>في الانتظار: {waitingStudents.length}</span>
                    </span>
                    {incomingStudents.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-info-container text-on-info-container font-label text-[11px] tabular-nums">
                        جاري نقل: {incomingStudents.length}
                      </span>
                    )}
                    {passedStudents.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-success-container text-on-success-container font-label text-[11px] tabular-nums">
                        اختبر ونجح: {passedStudents.length}
                      </span>
                    )}
                  </div>

                  <span
                    className={`px-2.5 py-0.5 rounded-full font-label text-label-md shrink-0 ${
                      isComplete
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-light-error text-light-on-error'
                    }`}
                  >
                    {isComplete ? 'لجنة مكتملة' : `ينقصها ${Math.max(0, 2 - memberCount)}`}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-headline text-title-md text-light-on-surface">{c.name}</h2>
                    {c.mosqueId && (
                      <span className="text-body-sm text-light-on-surface-variant">
                        {mosqueById.get(c.mosqueId) || ''}
                      </span>
                    )}
                  </div>
                  <span className="px-2.5 py-0.5 rounded-sm bg-info-container/60 text-on-info-container font-label text-label-sm">
                    {c.status}
                  </span>
                </div>

                {/* Members */}
                <div className="flex flex-col gap-1 text-body-sm text-light-on-surface-variant">
                  {members.length > 0 ? (
                    members.map((m) => (
                      <span key={m.id}>
                        • {m.name} ({ROLE_TO_LABEL[m.role] || m.roleTitle})
                      </span>
                    ))
                  ) : fallbackSheikhs.length > 0 ? (
                    fallbackSheikhs.map((name, idx) => <span key={idx}>• {name}</span>)
                  ) : (
                    <span className="text-light-error">لم يُعيّن أعضاء للجنة بعد</span>
                  )}
                </div>

                {/* Live Reciting Snippet */}
                <div className="rounded bg-light-surface-container-low border border-light-outline-variant p-3 text-body-sm flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-light-on-surface-variant">يختبر الآن:</span>
                    <strong className="text-light-primary">
                      {recitingStudent?.name || 'لا يوجد تسميع جارٍ'}
                    </strong>
                  </div>
                  {c.currentQuestion && (
                    <div className="text-light-on-surface-variant truncate">
                      السؤال الحالي:{' '}
                      <span className="text-light-on-surface">
                        {normalizeQuranHeading(c.currentQuestion)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 text-label-md text-light-primary font-label">
                  <span className="tabular-nums">إجمالي طلاب اللجنة: {cStudents.length}</span>
                  <span className="inline-flex items-center gap-1">
                    <span>دخول ومراقبة اللجنة</span>
                    <span className="material-symbols-outlined text-[16px]">chevron_left</span>
                  </span>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Committee Live Monitoring & Transfer Modal */}
      <ModalShell
        open={Boolean(detailCommittee)}
        onClose={() => setDetailCommitteeId(null)}
        title={detailCommittee ? detailCommittee.name : 'مراقبة اللجنة'}
        subtitle={
          detailCommittee
            ? `${(detailCommittee.mosqueId && mosqueById.get(detailCommittee.mosqueId)) || 'مقر المجمع الرئيسي'} • ${detailCommittee.status}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {detailCommittee &&
          (() => {
            const members = resolveCommitteeMembers(detailCommittee);
            const cStudents = resolveCommitteeVisibleStudents(detailCommittee);
            const activeCommitteeStudents = cStudents.filter((s) => !s.hasTested);
            const passedCommitteeStudents = cStudents.filter((s) => s.hasTested);
            const waitingStudents = resolveWaitingStudents(detailCommittee);
            const recitingStudent = detailCommittee.currentlyRecitingStudentId
              ? userById.get(detailCommittee.currentlyRecitingStudentId)
              : activeCommitteeStudents.find((s) => s.recitationStatus === 'قيد التسميع');
            const askerName =
              detailCommittee.currentAskerName ||
              members[0]?.name ||
              detailCommittee.sheikhNames ||
              'غير محدد';

            const needsDecision =
              detailCommittee.supervisorDecision !== 'closed' &&
              detailCommittee.supervisorDecision !== 'continue_solo' &&
              (members.length < 2 || detailCommittee.supervisorDecision === 'pending');

            const availablePartners = allStaffCandidates.filter(
              (u) => !members.some((m) => m.id === u.id)
            );

            return (
              <div className="flex flex-col gap-4">
                {/* Missing Partner Supervisor Decision Panel */}
                {needsDecision && (
                  <div className="p-4 rounded-md bg-warning-container/80 border border-warning/40 text-on-warning-container flex flex-col gap-3">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[22px]">gavel</span>
                      <h3 className="font-headline text-title-md">
                        قرار المشرف التعليمي — اللجنة معطلة لنقص منسق ثانٍ
                      </h3>
                    </div>
                    <p className="text-body-sm">
                      اختر تعيين كادر بديل مع المنسق (منسق آخر، معلم، إداري، مشرف إداري، نفسك، أو طالب متميز)، أو اسمح بإكمال اللجنة بمنسق واحد، أو أغلقها لإعادة الجدولة.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex-1 min-w-[200px] bg-light-surface-container-lowest rounded-sm text-light-on-surface">
                        <AppSelect
                          value={partnerUserId}
                          onChange={setPartnerUserId}
                          searchable
                          placeholder="اختر كادراً بديلاً لتعيينه معه..."
                          options={availablePartners.map((u) => ({
                            value: u.id,
                            label: `${u.name}${u.id === currentUserId ? ' (أنت)' : ''}`,
                            subLabel: (() => {
                              const mLabel = formatUserMosquesLabel(u, mosqueObjMap, undefined, '');
                              return `${ROLE_TO_LABEL[u.role] || u.roleTitle}${
                                mLabel ? ` • ${mLabel}` : ''
                              }`;
                            })(),
                          }))}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={submitting || !partnerUserId}
                        onClick={() => handleSupervisorDecision(detailCommittee, 'assigned_partner')}
                        className="px-3.5 py-2.5 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                      >
                        تعيين الشريك وتفعيل
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSupervisorDecision(detailCommittee, 'continue_solo')}
                        className="px-3.5 py-2 rounded-sm bg-success text-white font-label text-label-md disabled:opacity-50"
                      >
                        إكمال اللجنة بمنسق واحد
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSupervisorDecision(detailCommittee, 'closed')}
                        className="px-3.5 py-2 rounded-sm bg-light-error text-white font-label text-label-md disabled:opacity-50"
                      >
                        إغلاق اللجنة وإعادة الجدولة
                      </button>
                    </div>
                  </div>
                )}

                {detailCommittee.supervisorDecision === 'closed' && (
                  <div className="p-3.5 rounded-md bg-light-error-container text-light-on-error-container text-body-sm font-label">
                    تم إغلاق هذه اللجنة بقرار المشرف التعليمي وإعادة توزيع طلابها على اللجان النشطة.
                  </div>
                )}

                {/* Live Reciting & Questioning Status */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded bg-info-container/40 border border-light-outline-variant">
                    <span className="block text-body-sm text-light-on-surface-variant">
                      الطالب الذي يسمّع الآن
                    </span>
                    <strong className="font-headline text-title-md text-light-primary">
                      {recitingStudent?.name || 'لا يوجد طالب قيد التسميع حالياً'}
                    </strong>
                    {recitingStudent?.track && (
                      <span className="block text-body-sm text-light-on-surface-variant mt-0.5">
                        المسار: {recitingStudent.track}
                      </span>
                    )}
                  </div>
                  <div className="p-3.5 rounded bg-info-container/40 border border-light-outline-variant">
                    <span className="block text-body-sm text-light-on-surface-variant">
                      الشيخ / المنسق الذي يسأله الآن
                    </span>
                    <strong className="font-headline text-title-md text-light-primary">
                      {askerName}
                    </strong>
                  </div>
                </div>

                {/* Live Question & Evaluation So Far */}
                <div className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2">
                  <h3 className="font-headline text-title-md text-light-on-surface flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px] text-light-primary">
                      quiz
                    </span>
                    <span>الأسئلة والتقييم المسجّل حتى اللحظة</span>
                  </h3>
                  <div className="text-body-md">
                    <span className="font-label text-label-md text-light-primary">السؤال الحالي: </span>
                    <span>
                      {detailCommittee.currentQuestion ? (
                        <FormattedQuranText text={detailCommittee.currentQuestion} />
                      ) : (
                        'لم يُسجّل سؤال مطروح حالياً'
                      )}
                    </span>
                  </div>
                  <div className="text-body-md">
                    <span className="font-label text-label-md text-light-primary">ملاحظات وتقييم اللجنة الآن: </span>
                    <span className="text-light-on-surface-variant">
                      {detailCommittee.currentLiveNotes || 'لا توجد ملاحظات فورية مدوّنة بعد'}
                    </span>
                  </div>

                  {recitingStudent && recitingStudent.examQuestions.length > 0 && (
                    <div className="mt-1 pt-2 border-t border-light-outline-variant flex flex-col gap-1.5">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        الأسئلة التي طُرحت على الطالب في هذه الجلسة:
                      </span>
                      {recitingStudent.examQuestions.map((q, idx) => (
                        <div
                          key={idx}
                          className="text-body-sm px-2.5 py-1.5 rounded bg-light-surface-container-lowest border border-light-outline-variant flex flex-wrap justify-between gap-2"
                        >
                          <span>
                            س{idx + 1}: <FormattedQuranText text={q} />
                          </span>
                          <span className="text-light-primary">
                            {recitingStudent.examMistakes[idx] || 'مستمر'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Waiting Students Queue + Transfer (Only unfinished students can be transferred) */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-headline text-title-md text-light-on-surface">
                      الطلاب في الانتظار ({waitingStudents.length})
                    </h3>
                    <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                      في الطابور: {activeCommitteeStudents.length} • اختبر ونجح: {passedCommitteeStudents.length}
                    </span>
                  </div>

                  {activeCommitteeStudents.length === 0 ? (
                    <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant text-body-md">
                      لا يوجد طلاب في قائمة الانتظار بهذه اللجنة حالياً.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {activeCommitteeStudents.map((s, idx) => {
                        const isTransferring = transferStudentId === s.id;
                        const isCurrent = recitingStudent?.id === s.id;
                        return (
                          <div
                            key={s.id}
                            className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-6 h-6 rounded-full bg-light-primary/10 text-light-primary font-mono text-label-sm flex items-center justify-center shrink-0 tabular-nums">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <strong className="font-medium block truncate">{s.name}</strong>
                                  <span className="text-body-sm text-light-on-surface-variant">
                                    {s.track || 'بدون مسار'} •{' '}
                                    {isCurrent
                                      ? 'يختبر الآن'
                                      : s.committeeTransferStatus === 'transferring'
                                        ? `جاري النقل إلى لجنة ${detailCommittee.name}`
                                        : s.committeeTransferStatus === 'arrived'
                                          ? 'وصل للجنة وينتظر الاختبار'
                                          : s.recitationStatus}
                                  </span>
                                </div>
                              </div>
                              {committees.length > 1 && !isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isTransferring) {
                                      setTransferStudentId(null);
                                    } else {
                                      setTransferStudentId(s.id);
                                      const firstEligible = committees.find(
                                        (x) =>
                                          x.id !== detailCommittee.id &&
                                          x.supervisorDecision !== 'closed' &&
                                          !isSoloCommitteeBlockedForStudent(x, s)
                                      );
                                      setTargetCommitteeId(firstEligible?.id || '');
                                    }
                                  }}
                                  className="px-3 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-primary font-label text-label-md hover:bg-light-surface-container-low"
                                >
                                  نقل للجنة أخرى
                                </button>
                              )}
                            </div>

                            {isTransferring && !isCurrent && (
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant">
                                <div className="flex-1 min-w-[180px]">
                                  <AppSelect
                                    value={targetCommitteeId}
                                    onChange={setTargetCommitteeId}
                                    options={committees
                                      .filter(
                                        (x) =>
                                          x.id !== detailCommittee.id &&
                                          x.supervisorDecision !== 'closed' &&
                                          !isSoloCommitteeBlockedForStudent(x, s)
                                      )
                                      .map((x) => ({ value: x.id, label: x.name }))}
                                    placeholder="اختر اللجنة المنقول إليها"
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={submitting || !targetCommitteeId}
                                  onClick={() => handleConfirmTransfer(s)}
                                  className="px-3.5 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
                                >
                                  تأكيد النقل
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Passed & Completed Students ("اختبر ونجح" — No Transfer Allowed) */}
                {passedCommitteeStudents.length > 0 && (
                  <div className="flex flex-col gap-2 pt-3 border-t border-light-outline-variant">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-headline text-title-md text-success flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[20px]">verified</span>
                        <span>اختبر ونجح ({passedCommitteeStudents.length})</span>
                      </h3>
                      <span className="text-[12px] text-light-on-surface-variant">
                        أتمّوا الاختبار ولا يمكن نقلهم
                      </span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {passedCommitteeStudents.map((s, idx) => (
                        <div
                          key={s.id}
                          className="p-3 rounded bg-success-container/35 border border-success/25 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-6 h-6 rounded-full bg-success text-on-success font-mono text-label-sm flex items-center justify-center shrink-0 tabular-nums">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <strong className="font-medium block truncate text-light-on-surface">
                                {s.name}
                              </strong>
                              <span className="text-body-sm text-light-on-surface-variant">
                                {s.track || 'بدون مسار'}
                              </span>
                            </div>
                          </div>
                          <span className="px-3 py-1 rounded-full bg-success text-on-success font-label text-label-sm tabular-nums shrink-0">
                            اختبر ونجح ({s.examScore ?? 0}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
      </ModalShell>
    </div>
  );
};
