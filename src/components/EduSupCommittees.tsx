import React, { useMemo, useState } from 'react';
import { transferOrUpdateStudent } from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  ROLE_TO_LABEL,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';

interface EduSupCommitteesProps {
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const EduSupCommittees: React.FC<EduSupCommitteesProps> = ({
  mosques,
  committees,
  users,
  onRefresh,
  onShowToast,
}) => {
  const [detailCommitteeId, setDetailCommitteeId] = useState<string | null>(null);
  const [transferStudentId, setTransferStudentId] = useState<string | null>(null);
  const [targetCommitteeId, setTargetCommitteeId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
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

  const resolveWaitingStudents = (c: QuranCommitteeRecord): UserProfile[] => {
    const assigned = students.filter((s) => s.quranCommitteeId === c.id);
    return assigned.filter(
      (s) =>
        !s.hasTested &&
        s.recitationStatus !== 'سمّع كاملاً' &&
        s.id !== c.currentlyRecitingStudentId
    );
  };

  const detailCommittee = useMemo(
    () => (detailCommitteeId ? committees.find((c) => c.id === detailCommitteeId) || null : null),
    [committees, detailCommitteeId]
  );

  const handleConfirmTransfer = async (st: UserProfile) => {
    if (!targetCommitteeId) return;
    const dest = committees.find((c) => c.id === targetCommitteeId);
    if (!dest) return;
    setSubmitting(true);
    const res = await transferOrUpdateStudent(st.id, {
      name: st.name,
      halqaId: st.halqaId || null,
      mosqueId: st.mosqueId || null,
      halqaName: st.halqaName || null,
      quranCommitteeId: dest.id,
      assignedCommittee: dest.name,
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setTransferStudentId(null);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم نقل «${st.name}» إلى «${dest.name}».` });
  };

  return (
    <div className="flex flex-col gap-5">
      {committees.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[36px] text-light-primary">groups</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد لجان مكونة لليوم القرآني بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            عند تشكيل اللجان وتوزيع الطلاب عليها، ستظهر هنا مع عدد الطلاب في الانتظار والتقييم المباشر لكل لجنة.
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
            const isComplete = memberCount >= 2;
            const cStudents = students.filter((s) => s.quranCommitteeId === c.id);
            const waitingStudents = resolveWaitingStudents(c);
            const recitingStudent = c.currentlyRecitingStudentId
              ? userById.get(c.currentlyRecitingStudentId)
              : cStudents.find((s) => s.recitationStatus === 'قيد التسميع');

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
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-warning-container text-on-warning-container font-label text-label-md tabular-nums">
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      hourglass_top
                    </span>
                    <span>في الانتظار: {waitingStudents.length}</span>
                  </span>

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
                      السؤال الحالي: <span className="text-light-on-surface">{c.currentQuestion}</span>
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
            const cStudents = students.filter((s) => s.quranCommitteeId === detailCommittee.id);
            const waitingStudents = resolveWaitingStudents(detailCommittee);
            const recitingStudent = detailCommittee.currentlyRecitingStudentId
              ? userById.get(detailCommittee.currentlyRecitingStudentId)
              : cStudents.find((s) => s.recitationStatus === 'قيد التسميع');
            const askerName =
              detailCommittee.currentAskerName ||
              members[0]?.name ||
              detailCommittee.sheikhNames ||
              'غير محدد';

            return (
              <div className="flex flex-col gap-4">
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
                    <span>{detailCommittee.currentQuestion || 'لم يُسجّل سؤال مطروح حالياً'}</span>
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
                            س{idx + 1}: {q}
                          </span>
                          <span className="text-light-primary">
                            {recitingStudent.examMistakes[idx] || 'مستمر'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Waiting Students Queue + Transfer */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-headline text-title-md text-light-on-surface">
                      الطلاب في الانتظار ({waitingStudents.length})
                    </h3>
                    <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                      إجمالي اللجنة: {cStudents.length}
                    </span>
                  </div>

                  {cStudents.length === 0 ? (
                    <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant text-body-md">
                      لا يوجد طلاب في هذه اللجنة حالياً.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {cStudents.map((s, idx) => {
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
                                    {s.track || 'بدون مسار'} • {isCurrent ? 'يسمّع الآن' : s.recitationStatus}
                                  </span>
                                </div>
                              </div>
                              {committees.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setTransferStudentId(isTransferring ? null : s.id)}
                                  className="px-3 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-primary font-label text-label-md hover:bg-light-surface-container-low"
                                >
                                  نقل للجنة أخرى
                                </button>
                              )}
                            </div>

                            {isTransferring && (
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant">
                                <div className="flex-1 min-w-[180px]">
                                  <AppSelect
                                    value={targetCommitteeId}
                                    onChange={setTargetCommitteeId}
                                    options={committees
                                      .filter((x) => x.id !== detailCommittee.id)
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
              </div>
            );
          })()}
      </ModalShell>
    </div>
  );
};
