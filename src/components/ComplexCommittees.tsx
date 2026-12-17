import React, { useMemo, useState } from 'react';
import { normalizeQuranHeading } from '../data/madinahMushafData';
import {
  transferStudentBetweenCommittees,
  updateQuranCommittee,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  ROLE_TO_LABEL,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { getUserMosqueIds } from '../utils/mosqueHelpers';

interface ComplexCommitteesProps {
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const ComplexCommittees: React.FC<ComplexCommitteesProps> = ({
  mosques,
  committees,
  users,
  onRefresh,
  onShowToast,
}) => {
  const [submitting, setSubmitting] = useState(false);

  // Add / Edit Committee Modal
  const [editingCommittee, setEditingCommittee] = useState<QuranCommitteeRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formMosqueId, setFormMosqueId] = useState('');
  const [formMemberIds, setFormMemberIds] = useState<string[]>([]);

  // Complete Missing Coordinator Modal
  const [completingCommittee, setCompletingCommittee] = useState<QuranCommitteeRecord | null>(null);
  const [coverPersonId, setCoverPersonId] = useState('');

  // Live Detail & Transfer Modal
  const [detailCommitteeId, setDetailCommitteeId] = useState<string | null>(null);
  const [transferStudentId, setTransferStudentId] = useState<string | null>(null);
  const [targetCommitteeId, setTargetCommitteeId] = useState('');

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  // All eligible people to staff/complete a committee (Coordinators first, then Supervisors, Teachers, Staff, Students)
  const eligibleCoverPeople = useMemo(() => {
    const priority: Record<string, number> = {
      edu_coordinator: 1,
      coordinator: 2,
      teacher: 3,
      edu_supervisor: 4,
      admin_supervisor: 5,
      admin_staff: 6,
      student: 7,
    };
    return users
      .filter((u) => u.role !== 'system_admin' && u.role !== 'parent')
      .slice()
      .sort((a, b) => (priority[a.role] || 99) - (priority[b.role] || 99));
  }, [users]);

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

  const detailCommittee = useMemo(
    () => (detailCommitteeId ? committees.find((c) => c.id === detailCommitteeId) || null : null),
    [committees, detailCommitteeId]
  );

  const openEditModal = (c: QuranCommitteeRecord) => {
    setEditingCommittee(c);
    setFormName(c.name);
    setFormMosqueId(c.mosqueId || '');
    setFormMemberIds(resolveCommitteeMembers(c).map((m) => m.id));
  };

  const closeFormModal = () => {
    setEditingCommittee(null);
    setFormName('');
    setFormMosqueId('');
    setFormMemberIds([]);
  };

  const handleSaveCommitteeForm = async () => {
    if (!editingCommittee || !formName.trim()) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم اللجنة.' });
      return;
    }

    const memberNames = formMemberIds
      .map((id) => userById.get(id)?.name)
      .filter((n): n is string => Boolean(n))
      .join('، ');

    setSubmitting(true);
    const res = await updateQuranCommittee(editingCommittee.id, {
      name: formName,
      mosqueId: formMosqueId || null,
      memberIds: formMemberIds,
      leadTeacherId: formMemberIds[0] || null,
      sheikhNames: memberNames || editingCommittee.sheikhNames,
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    closeFormModal();
    await onRefresh();
    onShowToast({
      type: 'success',
      text: 'تم تحديث بيانات اللجنة.',
    });
  };

  const openCompleteModal = (c: QuranCommitteeRecord) => {
    setCompletingCommittee(c);
    const currentIds = new Set(resolveCommitteeMembers(c).map((m) => m.id));
    const firstAvailable = eligibleCoverPeople.find((p) => !currentIds.has(p.id));
    setCoverPersonId(firstAvailable?.id || '');
  };

  const handleSaveComplete = async () => {
    if (!completingCommittee || !coverPersonId) {
      onShowToast({ type: 'error', text: 'يرجى اختيار الشخص الذي سيغطي النقص.' });
      return;
    }
    const existing = resolveCommitteeMembers(completingCommittee);
    const updatedIds = Array.from(new Set([...existing.map((m) => m.id), coverPersonId]));
    const updatedNames = updatedIds
      .map((id) => userById.get(id)?.name)
      .filter((n): n is string => Boolean(n))
      .join('، ');

    setSubmitting(true);
    const res = await updateQuranCommittee(completingCommittee.id, {
      memberIds: updatedIds,
      sheikhNames: updatedNames || completingCommittee.sheikhNames,
      leadTeacherId: completingCommittee.leadTeacherId || updatedIds[0] || null,
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setCompletingCommittee(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم إكمال اللجنة وتحديث حالتها.' });
  };

  const handleUpdateLiveReciting = async (studentId: string, askerName: string) => {
    if (!detailCommittee) return;
    setSubmitting(true);
    const res = await updateQuranCommittee(detailCommittee.id, {
      currentlyRecitingStudentId: studentId || null,
      currentAskerName: askerName,
      status: studentId ? 'تسميع جارٍ' : 'نشطة',
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم تحديث المختبر الآن في اللجنة.' });
  };

  const handleConfirmTransferStudent = async (st: UserProfile) => {
    if (!targetCommitteeId) return;
    const dest = committees.find((c) => c.id === targetCommitteeId);
    if (!dest) return;
    setSubmitting(true);
    const res = await transferStudentBetweenCommittees({
      complexId: dest.complexId || st.complexId,
      student: st,
      fromCommitteeId: detailCommittee?.id || st.quranCommitteeId || null,
      fromCommitteeName: detailCommittee?.name || st.assignedCommittee || null,
      toCommittee: dest,
      requestedByName: 'إدارة المجمع',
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

  return (
    <div className="flex flex-col gap-5">
      {committees.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[34px] text-light-primary">groups</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد لجان اختبار مكوّنة بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            ستظهر هنا لجان اليوم القرآني تلقائياً عند تشكيلها، مع تمييز اللجان المكتملة بالأخضر والناقصة بالأحمر.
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
            const isClosed = c.supervisorDecision === 'closed';
            const isComplete = memberCount >= 2 || c.supervisorDecision === 'continue_solo';
            const missingCount = Math.max(0, 2 - memberCount);
            const cStudents = students.filter(
              (s) => s.quranCommitteeId === c.id && !s.returnedAt
            );
            const recitingStudent = c.currentlyRecitingStudentId
              ? userById.get(c.currentlyRecitingStudentId)
              : cStudents.find(
                  (s) =>
                    !s.hasTested &&
                    s.committeeTransferStatus !== 'returning' &&
                    s.recitationStatus === 'قيد التسميع'
                );
            const waitingStudents = cStudents.filter(
              (s) =>
                !s.hasTested &&
                s.committeeTransferStatus !== 'returning' &&
                s.id !== recitingStudent?.id &&
                s.committeeTransferStatus !== 'transferring' &&
                (s.committeeTransferStatus === 'arrived' || s.recitationStatus === 'سمّع كاملاً')
            );
            const incomingStudents = cStudents.filter(
              (s) => !s.hasTested && s.committeeTransferStatus === 'transferring'
            );
            const testedCount = Math.max(
              c.testedCount || 0,
              cStudents.filter((s) => s.hasTested).length
            );
            const hasRemainingWork =
              Boolean(recitingStudent) ||
              waitingStudents.length > 0 ||
              incomingStudents.length > 0 ||
              cStudents.some(
                (s) => !s.hasTested && s.committeeTransferStatus !== 'returning'
              );
            const isFinishedAll = !isClosed && !hasRemainingWork && testedCount > 0;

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
                  isClosed
                    ? 'border-light-outline-variant bg-light-surface-container-low/80 opacity-80'
                    : isFinishedAll
                    ? 'border-success bg-success-container/25 hover:bg-success-container/35'
                    : isComplete
                    ? 'border-success/75 bg-light-surface-container-lowest/95 hover:bg-success-container/15'
                    : 'border-light-error bg-light-error/5 hover:bg-light-error/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline text-title-md text-light-on-surface">{c.name}</h2>
                    {c.mosqueId && (
                      <span className="text-body-sm text-light-on-surface-variant">
                        {mosqueById.get(c.mosqueId) || ''}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isClosed ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-high text-light-on-surface-variant font-label text-label-md">
                        مغلقة
                      </span>
                    ) : isFinishedAll ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success text-white font-label text-label-md">
                        <span className="material-symbols-outlined text-[14px]">check_circle</span>
                        <span>منتهية ({testedCount} مختبر)</span>
                      </span>
                    ) : isComplete ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                        {recitingStudent
                          ? 'تسميع جارٍ'
                          : c.supervisorDecision === 'continue_solo'
                          ? 'فردية نشطة'
                          : 'مكتملة'}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-label-md">
                        ينقصها {missingCount}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1 text-body-md text-light-on-surface-variant">
                  {members.length > 0 ? (
                    members.map((m) => (
                      <span key={m.id}>
                        • {m.name} ({ROLE_TO_LABEL[m.role] || m.roleTitle})
                      </span>
                    ))
                  ) : fallbackSheikhs.length > 0 ? (
                    fallbackSheikhs.map((name, idx) => <span key={idx}>• {name}</span>)
                  ) : (
                    <span className="text-light-error">لم يُعيّن منسقون لهذه اللجنة بعد</span>
                  )}
                </div>

                {/* Live / Finished Exam Snippet */}
                <div className="rounded bg-light-surface-container-low border border-light-outline-variant p-3 text-body-sm flex flex-col gap-1">
                  {recitingStudent ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-light-on-surface-variant">يختبر الآن:</span>
                        <strong className="text-light-primary">{recitingStudent.name}</strong>
                      </div>
                      {c.currentQuestion && (
                        <div className="text-light-on-surface-variant truncate">
                          السؤال الحالي:{' '}
                          <span className="text-light-on-surface">
                            {normalizeQuranHeading(c.currentQuestion)}
                          </span>
                        </div>
                      )}
                    </>
                  ) : isFinishedAll ? (
                    <div className="flex items-center justify-between gap-2 text-success font-label">
                      <span>أتمّت اللجنة اختبار جميع طلابها</span>
                      <span className="font-mono tabular-nums">{testedCount} منتهٍ</span>
                    </div>
                  ) : c.liveSession?.finished ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-light-on-surface-variant truncate">
                        آخر اختبار منتهٍ: <strong className="text-light-on-surface">{c.liveSession.studentName}</strong>
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold shrink-0 ${
                          c.liveSession.passedAll ? 'text-success' : 'text-light-error'
                        }`}
                      >
                        {c.liveSession.finalPercent ?? 0}%
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 text-light-on-surface-variant">
                      <span>في انتظار استلام طالب للاختبار</span>
                      <span className="font-mono tabular-nums">تم اختبار: {testedCount}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-label text-label-md text-light-primary tabular-nums">
                      الانتظار: {waitingStudents.length} • المختبرون: {testedCount}
                    </span>
                    {incomingStudents.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-[11px] tabular-nums">
                        جاري نقل: {incomingStudents.length}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(c);
                      }}
                      className="text-light-primary font-label text-label-md hover:underline"
                    >
                      تعديل
                    </button>
                    {!isComplete && !isClosed && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCompleteModal(c);
                        }}
                        className="px-3 py-1.5 rounded-sm bg-light-error text-light-on-error font-label text-label-md"
                      >
                        إكمال النقص
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Edit Committee Modal */}
      <ModalShell
        open={Boolean(editingCommittee)}
        onClose={closeFormModal}
        title="تعديل اللجنة"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={closeFormModal}
              className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSaveCommitteeForm}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              حفظ اللجنة
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">اسم اللجنة</span>
            <input
              type="text"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="مثال: لجنة الفجر (أ)"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">مقر اللجنة (اختياري)</span>
            <AppSelect
              value={formMosqueId}
              onChange={setFormMosqueId}
              options={[
                { value: '', label: 'مقر المجمع الرئيسي' },
                ...mosques.map((m) => ({ value: m.id, label: m.name })),
              ]}
              placeholder="مقر المجمع الرئيسي"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              أعضاء اللجنة (يُفضّل اختيار منسقَين تعليميين)
            </span>
            <div className="border border-light-outline-variant rounded max-h-44 overflow-y-auto divide-y divide-light-outline-variant">
              {eligibleCoverPeople.map((p) => {
                const checked = formMemberIds.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-body-sm cursor-pointer hover:bg-light-surface-container-low"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setFormMemberIds((prev) => [...prev, p.id]);
                          } else {
                            setFormMemberIds((prev) => prev.filter((id) => id !== p.id));
                          }
                        }}
                        className="rounded-sm accent-[#004352]"
                      />
                      <span>{p.name}</span>
                    </span>
                    <span className="text-light-primary">
                      {ROLE_TO_LABEL[p.role] || p.roleTitle}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </ModalShell>

      {/* Complete Missing Coordinator Modal */}
      <ModalShell
        open={Boolean(completingCommittee)}
        onClose={() => setCompletingCommittee(null)}
        title={completingCommittee ? `إكمال النقص في ${completingCommittee.name}` : 'إكمال النقص'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCompletingCommittee(null)}
              className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء (تركها كما هي)
            </button>
            <button
              type="button"
              disabled={submitting || !coverPersonId}
              onClick={handleSaveComplete}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              اعتماد الإكمال
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              اختر من يغطي مكان النقص (منسق تعليمي، معلم، مشرف، إداري، أو طالب)
            </span>
            <AppSelect
              value={coverPersonId}
              onChange={setCoverPersonId}
              searchable
              placeholder="— اختر عضواً —"
              options={[
                { value: '', label: '— اختر عضواً —' },
                ...eligibleCoverPeople.map((p) => ({
                  value: p.id,
                  label: p.name,
                  subLabel: ROLE_TO_LABEL[p.role] || p.roleTitle,
                })),
              ]}
            />
          </div>
        </div>
      </ModalShell>

      {/* Committee Live Detail & Transfer Modal */}
      <ModalShell
        open={Boolean(detailCommittee)}
        onClose={() => setDetailCommitteeId(null)}
        title={detailCommittee ? detailCommittee.name : 'تفاصيل اللجنة'}
        subtitle={
          detailCommittee
            ? `الأعضاء: ${
                resolveCommitteeMembers(detailCommittee).length > 0
                  ? resolveCommitteeMembers(detailCommittee)
                      .map((m) => m.name)
                      .join(' ، ')
                  : detailCommittee.sheikhNames || '—'
              }`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {detailCommittee &&
          (() => {
            const members = resolveCommitteeMembers(detailCommittee);
            const cStudents = students.filter(
              (s) => s.quranCommitteeId === detailCommittee.id && !s.returnedAt
            );
            const recitingStudent = detailCommittee.currentlyRecitingStudentId
              ? userById.get(detailCommittee.currentlyRecitingStudentId)
              : cStudents.find(
                  (s) =>
                    !s.hasTested &&
                    s.committeeTransferStatus !== 'returning' &&
                    s.recitationStatus === 'قيد التسميع'
                );
            const askerName =
              detailCommittee.currentAskerName ||
              members[0]?.name ||
              detailCommittee.sheikhNames ||
              'غير محدد';

            return (
              <div className="flex flex-col gap-4">
                {detailCommittee.liveSession?.finished && !recitingStudent && (
                  <div
                    className={`p-3 rounded-sm border text-body-sm flex flex-wrap items-center justify-between gap-2 ${
                      detailCommittee.liveSession.passedAll
                        ? 'bg-success-container/60 border-success/30 text-on-success-container'
                        : 'bg-warning-container/60 border-warning/30 text-on-warning-container'
                    }`}
                  >
                    <span>
                      تم إنهاء اختبار <strong>{detailCommittee.liveSession.studentName}</strong> —{' '}
                      {detailCommittee.liveSession.passedAll
                        ? 'اجتاز جميع المقرر بنجاح'
                        : `متعثر في (${(detailCommittee.liveSession.failedUnits || []).join('، ')}) وجاري إرجاعه لحلقته`}
                    </span>
                    <strong className="font-mono tabular-nums">
                      {detailCommittee.liveSession.finalPercent ?? 0}%
                    </strong>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded bg-info-container/40 border border-light-outline-variant">
                    <span className="block text-body-sm text-light-on-surface-variant">
                      الطالب الذي يختبر الآن
                    </span>
                    <strong className="font-headline text-title-md text-light-primary">
                      {recitingStudent?.name || 'لا يوجد طالب قيد الاختبار حالياً'}
                    </strong>
                  </div>
                  <div className="p-3 rounded bg-info-container/40 border border-light-outline-variant">
                    <span className="block text-body-sm text-light-on-surface-variant">
                      المنسق / المعلم الذي يسأله الآن
                    </span>
                    <strong className="font-headline text-title-md text-light-primary">
                      {askerName}
                    </strong>
                  </div>
                </div>

                {(detailCommittee.currentQuestion || detailCommittee.currentLiveNotes) && (
                  <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1.5 text-body-sm">
                    {detailCommittee.currentQuestion && (
                      <div>
                        <span className="font-label text-light-primary">السؤال المطروح الآن: </span>
                        <span className="font-medium text-light-on-surface">
                          {normalizeQuranHeading(detailCommittee.currentQuestion)}
                        </span>
                      </div>
                    )}
                    {detailCommittee.currentLiveNotes && (
                      <div>
                        <span className="font-label text-light-primary">التقييم والملاحظات الجارية: </span>
                        <span className="text-light-on-surface-variant">
                          {detailCommittee.currentLiveNotes}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {cStudents.length > 0 && (
                  <div className="flex flex-wrap items-end gap-2 p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
                    <div className="flex-1 min-w-[160px] flex flex-col gap-1">
                      <span className="font-label text-label-md">تعيين الطالب المختبر الآن</span>
                      <AppSelect
                        value={recitingStudent?.id || ''}
                        onChange={(val) => handleUpdateLiveReciting(val, askerName)}
                        options={[
                          { value: '', label: '— لا أحد —' },
                          ...cStudents.map((st) => ({ value: st.id, label: st.name })),
                        ]}
                        placeholder="— لا أحد —"
                      />
                    </div>
                    {members.length > 0 && (
                      <div className="flex-1 min-w-[160px] flex flex-col gap-1">
                        <span className="font-label text-label-md">المختبِر السائل الآن</span>
                        <AppSelect
                          value={askerName}
                          onChange={(val) =>
                            handleUpdateLiveReciting(recitingStudent?.id || '', val)
                          }
                          searchable={false}
                          options={members.map((m) => ({ value: m.name, label: m.name }))}
                          placeholder={askerName}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <h3 className="font-headline text-title-md text-light-on-surface">
                    الطلاب في هذه اللجنة ({cStudents.length})
                  </h3>
                  {cStudents.length === 0 ? (
                    <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant text-body-md">
                      لا يوجد طلاب موزعون على هذه اللجنة حالياً.
                    </div>
                  ) : (
                    cStudents.map((s) => {
                      const isTransferring = transferStudentId === s.id;
                      const isCurrent = recitingStudent?.id === s.id;
                      const statusLabel = isCurrent
                        ? 'يختبر الآن'
                        : s.committeeTransferStatus === 'returning'
                          ? `لم يجتز — جاري النقل إلى ${s.assignedCommittee || 'حلقته'}`
                          : s.hasTested
                            ? `أتم الاختبار (${s.examScore ?? 0}%)`
                            : s.committeeTransferStatus === 'transferring'
                              ? 'جاري النقل إلى اللجنة...'
                              : s.committeeTransferStatus === 'arrived'
                                ? 'وصل للجنة وينتظر الاختبار'
                                : s.recitationStatus;
                      return (
                        <div
                          key={s.id}
                          className="p-2.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-medium block truncate">{s.name}</span>
                              <span className="text-[12px] text-light-on-surface-variant">
                                {s.track || 'بدون مسار'} • {statusLabel}
                              </span>
                            </div>
                            {committees.length > 1 && (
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
                                className="text-light-primary font-label text-label-md hover:underline min-h-[36px] px-2 shrink-0"
                              >
                                نقل للجنة أخرى
                              </button>
                            )}
                          </div>
                          {isTransferring && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant">
                              <div className="flex-1 min-w-[160px]">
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
                                  placeholder="اختر اللجنة"
                                />
                              </div>
                              <button
                                type="button"
                                disabled={submitting || !targetCommitteeId}
                                onClick={() => handleConfirmTransferStudent(s)}
                                className="px-3 py-2 min-h-[40px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
                              >
                                تأكيد النقل
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}
      </ModalShell>
    </div>
  );
};
