import React, { useMemo, useState } from 'react';
import {
  createQuranCommittee,
  transferOrUpdateStudent,
  updateQuranCommittee,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  ROLE_TO_LABEL,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';

interface ComplexCommitteesProps {
  complexId: string;
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  addModalOpen: boolean;
  onOpenAddModal: () => void;
  onCloseAddModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const ComplexCommittees: React.FC<ComplexCommitteesProps> = ({
  complexId,
  mosques,
  committees,
  users,
  addModalOpen,
  onOpenAddModal,
  onCloseAddModal,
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
    onCloseAddModal();
  };

  const handleSaveCommitteeForm = async () => {
    if (!formName.trim()) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم اللجنة.' });
      return;
    }

    const memberNames = formMemberIds
      .map((id) => userById.get(id)?.name)
      .filter((n): n is string => Boolean(n))
      .join('، ');

    setSubmitting(true);
    const res = editingCommittee
      ? await updateQuranCommittee(editingCommittee.id, {
          name: formName,
          mosqueId: formMosqueId || null,
          memberIds: formMemberIds,
          leadTeacherId: formMemberIds[0] || null,
          sheikhNames: memberNames || editingCommittee.sheikhNames,
        })
      : await createQuranCommittee({
          complexId,
          mosqueId: formMosqueId || null,
          name: formName,
          sheikhNames: memberNames || 'بانتظار التعيين',
          memberIds: formMemberIds,
          leadTeacherId: formMemberIds[0] || null,
          status: 'نشطة',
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
      text: editingCommittee ? 'تم تحديث بيانات اللجنة.' : 'تمت إضافة اللجنة بنجاح.',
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

  const formOpen = addModalOpen || Boolean(editingCommittee);

  return (
    <div className="flex flex-col gap-5">
      {committees.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[34px] text-light-primary">groups</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد لجان اختبار مكوّنة بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            أضف لجان اليوم القرآني واربط المنسقين التعليميين بها؛ ستظهر اللجان المكتملة (منسقان) بالأخضر والناقصة بالأحمر.
          </p>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>إضافة لجنة</span>
          </button>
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
            const missingCount = Math.max(0, 2 - memberCount);
            const cStudents = students.filter((s) => s.quranCommitteeId === c.id);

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
                    ? 'border-success bg-success-container/20 hover:bg-success-container/30'
                    : 'border-light-error bg-light-error/5 hover:bg-light-error/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline text-title-md text-light-on-surface">{c.name}</h2>
                    {c.mosqueId && (
                      <span className="text-body-sm text-light-on-surface-variant">
                        {mosqueById.get(c.mosqueId) || ''}
                      </span>
                    )}
                  </div>
                  {isComplete ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md shrink-0">
                      مكتملة
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-label-md shrink-0">
                      ينقصها {missingCount}
                    </span>
                  )}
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

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant">
                  <span className="font-label text-label-md text-light-primary tabular-nums">
                    الطلاب في اللجنة: {cStudents.length}
                  </span>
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
                    {!isComplete && (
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

      {/* Add / Edit Committee Modal */}
      {formOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4 shadow-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                {editingCommittee ? 'تعديل اللجنة' : 'إضافة لجنة جديدة'}
              </h2>
              <button
                type="button"
                onClick={closeFormModal}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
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

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">مقر اللجنة (اختياري)</span>
                <select
                  value={formMosqueId}
                  onChange={(e) => setFormMosqueId(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-2 pr-3 pl-8 text-body-md"
                >
                  <option value="">مقر المجمع الرئيسي</option>
                  {mosques.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>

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
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={closeFormModal}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSaveCommitteeForm}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                حفظ اللجنة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Complete Missing Coordinator Modal */}
      {completingCommittee && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4 shadow-md">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                إكمال النقص في {completingCommittee.name}
              </h2>
              <button
                type="button"
                onClick={() => setCompletingCommittee(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  اختر من يغطي مكان النقص (منسق تعليمي، معلم، مشرف، إداري، أو طالب)
                </span>
                <select
                  value={coverPersonId}
                  onChange={(e) => setCoverPersonId(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-2 pr-3 pl-8 text-body-md"
                >
                  <option value="">— اختر عضواً —</option>
                  {eligibleCoverPeople.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({ROLE_TO_LABEL[p.role] || p.roleTitle})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setCompletingCommittee(null)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء (تركها كما هي)
              </button>
              <button
                type="button"
                disabled={submitting || !coverPersonId}
                onClick={handleSaveComplete}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                اعتماد الإكمال
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Committee Live Detail & Transfer Modal */}
      {detailCommittee && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-xl w-full p-6 flex flex-col gap-4 shadow-md max-h-[90vh] overflow-y-auto">
            {(() => {
              const members = resolveCommitteeMembers(detailCommittee);
              const cStudents = students.filter((s) => s.quranCommitteeId === detailCommittee.id);
              const recitingStudent = detailCommittee.currentlyRecitingStudentId
                ? userById.get(detailCommittee.currentlyRecitingStudentId)
                : cStudents.find((s) => s.recitationStatus === 'قيد التسميع') || cStudents[0];
              const askerName =
                detailCommittee.currentAskerName ||
                members[0]?.name ||
                detailCommittee.sheikhNames ||
                'غير محدد';

              return (
                <>
                  <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
                    <div>
                      <h2 className="font-headline text-headline-sm text-light-on-surface">
                        {detailCommittee.name}
                      </h2>
                      <span className="text-body-sm text-light-on-surface-variant">
                        الأعضاء:{' '}
                        {members.length > 0
                          ? members.map((m) => m.name).join(' ، ')
                          : detailCommittee.sheikhNames || '—'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDetailCommitteeId(null)}
                      className="p-1 text-light-on-surface-variant"
                      aria-label="إغلاق"
                    >
                      <span className="material-symbols-outlined text-[20px]">close</span>
                    </button>
                  </div>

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

                  {cStudents.length > 0 && (
                    <div className="flex flex-wrap items-end gap-2 p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
                      <label className="flex-1 min-w-[160px] flex flex-col gap-1">
                        <span className="font-label text-label-md">تعيين الطالب المختبر الآن</span>
                        <select
                          defaultValue={recitingStudent?.id || ''}
                          onChange={(e) => handleUpdateLiveReciting(e.target.value, askerName)}
                          className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-sm"
                        >
                          <option value="">— لا أحد —</option>
                          {cStudents.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {members.length > 0 && (
                        <label className="flex-1 min-w-[160px] flex flex-col gap-1">
                          <span className="font-label text-label-md">المختبِر السائل الآن</span>
                          <select
                            defaultValue={askerName}
                            onChange={(e) =>
                              handleUpdateLiveReciting(recitingStudent?.id || '', e.target.value)
                            }
                            className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-sm"
                          >
                            {members.map((m) => (
                              <option key={m.id} value={m.name}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <h3 className="font-headline text-title-md text-light-on-surface">
                      الطلاب في هذه اللجنة ({cStudents.length})
                    </h3>
                    {cStudents.length === 0 ? (
                      <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant text-body-md">
                        لا يوجد طلاب موزعون على هذه اللجنة حتى الآن.
                      </div>
                    ) : (
                      cStudents.map((s) => {
                        const isTransferring = transferStudentId === s.id;
                        return (
                          <div
                            key={s.id}
                            className="p-2.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium">{s.name}</span>
                              {committees.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setTransferStudentId(isTransferring ? null : s.id)}
                                  className="text-light-primary font-label text-label-md hover:underline"
                                >
                                  نقل للجنة أخرى
                                </button>
                              )}
                            </div>
                            {isTransferring && (
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant">
                                <select
                                  value={targetCommitteeId}
                                  onChange={(e) => setTargetCommitteeId(e.target.value)}
                                  className="flex-1 min-w-[160px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1 pr-3 pl-8 text-body-sm"
                                >
                                  {committees
                                    .filter((x) => x.id !== detailCommittee.id)
                                    .map((x) => (
                                      <option key={x.id} value={x.id}>
                                        {x.name}
                                      </option>
                                    ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={submitting || !targetCommitteeId}
                                  onClick={() => handleConfirmTransferStudent(s)}
                                  className="px-3 py-1 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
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
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
