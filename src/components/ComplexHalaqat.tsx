import React, { useEffect, useMemo, useState } from 'react';
import {
  createHalqaWithMembers,
  deleteHalqaWithDisposition,
  updateHalqaWithMembers,
} from '../services/platformService';
import {
  HalqaDeleteDisposition,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayMode,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { NoTeacherBadge } from './NoTeacherBadge';

interface ComplexHalaqatProps {
  complexId: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  defaultMode?: QuranDayMode;
  addModalOpen: boolean;
  onOpenAddModal: () => void;
  onCloseAddModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const MOSQUE_THREAD_THEMES = [
  {
    thread: 'border-light-primary',
    dot: 'bg-light-primary',
    badge: 'bg-info-container text-on-info-container',
  },
  {
    thread: 'border-success',
    dot: 'bg-success',
    badge: 'bg-success-container text-on-success-container',
  },
  {
    thread: 'border-brand-terracotta',
    dot: 'bg-brand-terracotta',
    badge: 'bg-light-secondary-container text-light-on-secondary-container',
  },
  {
    thread: 'border-warning',
    dot: 'bg-warning',
    badge: 'bg-warning-container text-on-warning-container',
  },
];

export const ComplexHalaqat: React.FC<ComplexHalaqatProps> = ({
  complexId,
  mosques,
  halaqat,
  committees,
  users,
  defaultMode = 'outside',
  addModalOpen,
  onOpenAddModal,
  onCloseAddModal,
  onRefresh,
  onShowToast,
}) => {
  const [mode, setMode] = useState<QuranDayMode>(defaultMode);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  // Detail modal
  const [detailHalqa, setDetailHalqa] = useState<HalqaRecord | null>(null);
  const [detailCommittee, setDetailCommittee] = useState<QuranCommitteeRecord | null>(null);
  const [inspectedStudent, setInspectedStudent] = useState<UserProfile | null>(null);

  // Add/Edit modal
  const [editingHalqa, setEditingHalqa] = useState<HalqaRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formMosqueId, setFormMosqueId] = useState('');
  const [formTeacherId, setFormTeacherId] = useState('');
  const [formStudentIds, setFormStudentIds] = useState<string[]>([]);

  // Delete modal
  const [deletingHalqa, setDeletingHalqa] = useState<HalqaRecord | null>(null);
  const [delDisposition, setDelDisposition] = useState<HalqaDeleteDisposition>('keep');

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);

  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const groupedOutside = useMemo(() => {
    return mosques
      .map((m, idx) => ({
        mosque: m,
        theme: MOSQUE_THREAD_THEMES[idx % MOSQUE_THREAD_THEMES.length],
        items: halaqat.filter((h) => h.mosqueId === m.id),
      }))
      .filter((g) => g.items.length > 0);
  }, [mosques, halaqat]);

  const groupedInside = useMemo(() => {
    const groups: Array<{
      id: string;
      title: string;
      theme: (typeof MOSQUE_THREAD_THEMES)[0];
      items: QuranCommitteeRecord[];
    }> = mosques
      .map((m, idx) => ({
        id: m.id,
        title: m.name,
        theme: MOSQUE_THREAD_THEMES[idx % MOSQUE_THREAD_THEMES.length],
        items: committees.filter((c) => c.mosqueId === m.id),
      }))
      .filter((g) => g.items.length > 0);

    const general = committees.filter((c) => !c.mosqueId);
    if (general.length > 0) {
      groups.push({
        id: 'general',
        title: 'لجان المجمع العامة',
        theme: MOSQUE_THREAD_THEMES[groups.length % MOSQUE_THREAD_THEMES.length],
        items: general,
      });
    }
    return groups;
  }, [mosques, committees]);

  // Sync open add modal when triggered by header button
  const effectiveFormOpen = addModalOpen || Boolean(editingHalqa);

  const handleOpenEdit = (h: HalqaRecord) => {
    setEditingHalqa(h);
    setFormName(h.name);
    setFormMosqueId(h.mosqueId);
    setFormTeacherId(h.teacherId || '');
    setFormStudentIds(
      students.filter((s) => s.halqaId === h.id).map((s) => s.id)
    );
  };

  const handleCloseForm = () => {
    setEditingHalqa(null);
    setFormName('');
    setFormTeacherId('');
    setFormStudentIds([]);
    onCloseAddModal();
  };

  const handleSaveForm = async () => {
    const targetMosqueId = formMosqueId || mosques[0]?.id || '';
    if (!formName.trim() || !targetMosqueId) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم الحلقة واختيار المسجد.' });
      return;
    }

    setSubmitting(true);
    const res = editingHalqa
      ? await updateHalqaWithMembers(editingHalqa.id, {
          mosqueId: targetMosqueId,
          name: formName,
          teacherId: formTeacherId || null,
          studentIds: formStudentIds,
        })
      : await createHalqaWithMembers({
          complexId,
          mosqueId: targetMosqueId,
          name: formName,
          teacherId: formTeacherId || null,
          studentIds: formStudentIds,
        });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    handleCloseForm();
    await onRefresh();
    onShowToast({
      type: 'success',
      text: editingHalqa ? 'تم حفظ تعديلات الحلقة بنجاح.' : `تمت إضافة الحلقة «${formName.trim()}».`,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deletingHalqa) return;
    setSubmitting(true);
    const res = await deleteHalqaWithDisposition(deletingHalqa.id, delDisposition);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeletingHalqa(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم تنفيذ حذف الحلقة حسب الخيار المحدد.' });
  };

  const detailMembers = useMemo(() => {
    if (detailHalqa) {
      return students.filter((s) => s.halqaId === detailHalqa.id);
    }
    if (detailCommittee) {
      return students.filter((s) => s.quranCommitteeId === detailCommittee.id);
    }
    return [];
  }, [detailHalqa, detailCommittee, students]);

  const detailStats = useMemo(() => {
    const total = detailMembers.length;
    const present = detailMembers.filter((s) => s.attendanceStatus === 'حاضر').length;
    const completedRecite = detailMembers.filter((s) => s.recitationStatus === 'سمّع كاملاً').length;
    const recitePct = total > 0 ? Math.round((completedRecite / total) * 100) : 0;
    const scored = detailMembers.filter((s) => s.examScore !== null && s.examScore !== undefined);
    const examAvg =
      scored.length > 0
        ? (scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length).toFixed(1)
        : '—';
    return {
      attLabel: `${present} / ${total}`,
      reciteLabel: `${recitePct}% مكتمل`,
      examLabel: examAvg === '—' ? '—' : `${examAvg}%`,
    };
  }, [detailMembers]);

  return (
    <div className="flex flex-col gap-6">
      {/* Mode Toggle: Outside vs Inside Quran Day */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode('outside')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
              mode === 'outside'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            حلقات خارج اليوم القرآني (الأساسية)
          </button>
          <button
            type="button"
            onClick={() => setMode('inside')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
              mode === 'inside'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            حلقات داخل اليوم القرآني
          </button>
        </div>
        <span className="text-body-sm text-light-on-surface-variant">
          {mode === 'outside'
            ? 'تظهر حلقات كل مسجد متصلة بخيط لوني مميز'
            : 'عرض توزيع حلقات ولجان اليوم القرآني داخل المساجد'}
        </span>
      </div>

      {/* Grouped Halaqat with Colored Thread Lines */}
      {mode === 'outside' ? (
        groupedOutside.length === 0 ? (
          <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[32px] text-light-primary">
              menu_book
            </span>
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              لا توجد حلقات أساسية مضافة حتى الآن
            </h2>
            <p className="text-body-md text-light-on-surface-variant max-w-md">
              {mosques.length === 0
                ? 'أضف مساجد المجمع أولاً ثم أنشئ حلقاتها وربطها بالمعلمين والطلاب.'
                : 'اضغط على «أضف حلقة» لإنشاء حلقة وربط معلمها وطلابها دون تكرار.'}
            </p>
            {mosques.length > 0 && (
              <button
                type="button"
                onClick={onOpenAddModal}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                <span>أضف حلقة</span>
              </button>
            )}
          </section>
        ) : (
          <section className="flex flex-col gap-6">
            {groupedOutside.map((g) => (
              <div key={g.mosque.id} className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <span className={`w-3 h-3 rounded-full ${g.theme.dot}`} />
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    {g.mosque.name}
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full ${g.theme.badge} text-label-md tabular-nums`}
                  >
                    {g.items.length} حلقات
                  </span>
                </div>
                <div className={`pr-5 mr-1.5 border-r-2 ${g.theme.thread} flex flex-col gap-3`}>
                  {g.items.map((h) => {
                    const teacher = h.teacherId ? userById.get(h.teacherId) : undefined;
                    const hStudents = students.filter((s) => s.halqaId === h.id);
                    const presentCount = hStudents.filter(
                      (s) => s.attendanceStatus === 'حاضر'
                    ).length;

                    return (
                      <article
                        key={h.id}
                        onClick={() => {
                          setDetailCommittee(null);
                          setDetailHalqa(h);
                          setInspectedStudent(null);
                        }}
                        className="relative bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
                      >
                        <span
                          className={`absolute -right-[27px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-light-surface ${g.theme.dot}`}
                        />
                        <div className="min-w-0 flex-1">
                          <strong className="block font-headline text-title-md text-light-on-surface truncate">
                            {h.name}
                          </strong>
                          <div className="text-body-sm sm:text-body-md text-light-on-surface-variant flex flex-wrap items-center gap-1.5 mt-0.5">
                            {teacher ? (
                              <span>
                                المعلم: {teacher.name} • {hStudents.length} طالباً
                              </span>
                            ) : (
                              <>
                                <NoTeacherBadge compact />
                                <span>• {hStudents.length} طالباً</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2.5 sm:gap-3 w-full sm:w-auto">
                          <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-low text-light-on-surface text-label-md tabular-nums">
                            حضور {presentCount} / {hStudents.length}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEdit(h);
                            }}
                            className="px-2 py-1 text-light-primary font-label text-label-md hover:underline"
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDelDisposition('keep');
                              setDeletingHalqa(h);
                            }}
                            className="px-2 py-1 text-light-error font-label text-label-md hover:underline"
                          >
                            حذف
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        )
      ) : groupedInside.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2">
          <span className="material-symbols-outlined text-[32px] text-light-primary">
            groups
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد حلقات أو لجان داخل اليوم القرآني بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant">
            يمكنك إنشاء لجان اليوم القرآني من الرئيسية أو ربط الطلاب والمعلمين باللجان.
          </p>
        </section>
      ) : (
        <section className="flex flex-col gap-6">
          {groupedInside.map((g) => (
            <div key={g.id} className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <span className={`w-3 h-3 rounded-full ${g.theme.dot}`} />
                <h2 className="font-headline text-headline-sm text-light-on-surface">{g.title}</h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full ${g.theme.badge} text-label-md tabular-nums`}
                >
                  {g.items.length} لجان
                </span>
              </div>
              <div className={`pr-5 mr-1.5 border-r-2 ${g.theme.thread} flex flex-col gap-3`}>
                {g.items.map((c) => {
                  const cStudents = students.filter((s) => s.quranCommitteeId === c.id);
                  const present = cStudents.filter((s) => s.attendanceStatus === 'حاضر').length;
                  return (
                    <article
                      key={c.id}
                      onClick={() => {
                        setDetailHalqa(null);
                        setDetailCommittee(c);
                        setInspectedStudent(null);
                      }}
                      className="relative bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
                    >
                      <span
                        className={`absolute -right-[27px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-light-surface ${g.theme.dot}`}
                      />
                      <div>
                        <strong className="block font-headline text-title-md text-light-on-surface">
                          {c.name} (لجنة اليوم القرآني)
                        </strong>
                        <span className="text-body-md text-light-on-surface-variant">
                          المشايخ: {c.sheikhNames || '—'} • {cStudents.length} طالباً
                        </span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-low text-light-on-surface text-label-md tabular-nums">
                        حضور {present} / {cStudents.length}
                      </span>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Halqa / Committee Detail & Single Student Inspection Modal */}
      {(detailHalqa || detailCommittee) && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-2xl w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {detailHalqa?.name || detailCommittee?.name}
                </h2>
                <div className="text-body-sm text-light-on-surface-variant flex flex-wrap items-center gap-1.5 mt-0.5">
                  {detailHalqa ? (
                    <>
                      <span>{mosqueById.get(detailHalqa.mosqueId)?.name || ''}</span>
                      {detailHalqa.teacherId && userById.get(detailHalqa.teacherId)?.name ? (
                        <span>• المعلم: {userById.get(detailHalqa.teacherId)?.name}</span>
                      ) : (
                        <NoTeacherBadge compact />
                      )}
                    </>
                  ) : (
                    <span>
                      {(detailCommittee?.mosqueId && mosqueById.get(detailCommittee.mosqueId)?.name) ||
                        'مقر المجمع'}{' '}
                      • {detailCommittee?.sheikhNames || ''}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailHalqa(null);
                  setDetailCommittee(null);
                }}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  الحضور والغياب
                </span>
                <strong className="font-headline text-title-md text-success tabular-nums">
                  {detailStats.attLabel}
                </strong>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">أداء التسميع</span>
                <strong className="font-headline text-title-md text-light-primary tabular-nums">
                  {detailStats.reciteLabel}
                </strong>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  أداء الاختبارات
                </span>
                <strong className="font-headline text-title-md text-light-primary tabular-nums">
                  {detailStats.examLabel}
                </strong>
              </div>
            </div>

            <div className="border border-light-outline-variant rounded overflow-x-auto">
              <table className="w-full text-right min-w-[440px]">
                <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">الطالب</th>
                    <th className="px-3 py-2.5 font-medium">الحضور</th>
                    <th className="px-3 py-2.5 font-medium">التسميع</th>
                    <th className="px-3 py-2.5 font-medium">درجة الاختبار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant text-body-md">
                  {detailMembers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-3 py-6 text-center text-light-on-surface-variant"
                      >
                        لا يوجد طلاب مسجلون في هذه الحلقة حاليًا.
                      </td>
                    </tr>
                  ) : (
                    detailMembers.map((st) => (
                      <tr
                        key={st.id}
                        onClick={() => setInspectedStudent(st)}
                        className="cursor-pointer hover:bg-light-surface-container-low"
                      >
                        <td className="px-3 py-2.5 font-medium">{st.name}</td>
                        <td className="px-3 py-2.5">{st.attendanceStatus}</td>
                        <td className="px-3 py-2.5">{st.recitationStatus}</td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-success font-semibold">
                          {st.examScore !== null && st.examScore !== undefined ? st.examScore : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {inspectedStudent && (
              <div className="p-3.5 rounded bg-info-container/40 border border-light-outline-variant flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-label text-label-md text-light-primary">
                    إحصائية الطالب المحدد
                  </span>
                  <strong className="block font-headline text-title-md">
                    {inspectedStudent.name}
                  </strong>
                </div>
                <div className="text-body-md text-light-on-surface">
                  الحالة: {inspectedStudent.attendanceStatus} • التسميع:{' '}
                  {inspectedStudent.recitationStatus} • الاختبار:{' '}
                  {inspectedStudent.examScore !== null && inspectedStudent.examScore !== undefined
                    ? inspectedStudent.examScore
                    : 'لم يختبر بعد'}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Halqa Modal */}
      {effectiveFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                {editingHalqa ? 'تعديل الحلقة' : 'إضافة حلقة جديدة'}
              </h2>
              <button
                type="button"
                onClick={handleCloseForm}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">اسم الحلقة</span>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="مثال: حلقة الفجر"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسجد</span>
                <AppSelect
                  value={formMosqueId || mosques[0]?.id || ''}
                  onChange={setFormMosqueId}
                  placeholder="— اختر المسجد —"
                  options={mosques.map((m) => ({ value: m.id, label: m.name, subLabel: m.location }))}
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  المعلم (متاح في هذا المسجد — حد أقصى حلقة واحدة لكل مسجد)
                </span>
                <AppSelect
                  value={formTeacherId}
                  onChange={setFormTeacherId}
                  placeholder="— بدون معلم محدد —"
                  options={[
                    { value: '', label: '— بدون معلم محدد —' },
                    ...teachers.map((t) => {
                      const targetMosqueId = formMosqueId || mosques[0]?.id || '';
                      const takenInMosque = targetMosqueId
                        ? halaqat.find(
                            (h) =>
                              h.mosqueId === targetMosqueId &&
                              h.teacherId === t.id &&
                              h.id !== editingHalqa?.id
                          )
                        : undefined;
                      const otherMosqueHalqa = halaqat.find(
                        (h) => h.mosqueId !== targetMosqueId && h.teacherId === t.id
                      );
                      const takenByOther = Boolean(takenInMosque);
                      return {
                        value: t.id,
                        label: t.name,
                        subLabel: takenByOther
                          ? `ممنوع — مرفق بـ ${takenInMosque?.name || 'حلقة أخرى'} في هذا المسجد`
                          : otherMosqueHalqa
                          ? 'مرتبط بمسجد آخر (متاح هنا)'
                          : 'متاح',
                        disabled: takenByOther,
                      };
                    }),
                  ]}
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  الطلاب المتاحون (يُمنع إدراج طلاب حلقة أخرى)
                </span>
                <div className="border border-light-outline-variant rounded max-h-40 overflow-y-auto divide-y divide-light-outline-variant">
                  {students.length === 0 ? (
                    <p className="p-3 text-body-sm text-light-on-surface-variant">
                      لا يوجد طلاب مسجلون في المجمع بعد.
                    </p>
                  ) : (
                    students.map((st) => {
                      const inOther = Boolean(st.halqaId && st.halqaId !== editingHalqa?.id);
                      const checked = formStudentIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 text-body-sm ${
                            inOther ? 'opacity-50 cursor-not-allowed bg-light-surface-container' : 'cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={inOther}
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setFormStudentIds((prev) => [...prev, st.id]);
                                } else {
                                  setFormStudentIds((prev) => prev.filter((id) => id !== st.id));
                                }
                              }}
                              className="rounded-sm accent-[#004352]"
                            />
                            <span>{st.name}</span>
                          </span>
                          <span className="text-light-on-surface-variant">
                            {inOther
                              ? `مرفق بـ ${(st.halqaId && halqaById.get(st.halqaId)?.name) || 'حلقة أخرى'}`
                              : 'متاح'}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={handleCloseForm}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSaveForm}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                حفظ الحلقة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Halqa Modal with Member Disposition Options */}
      {deletingHalqa && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-light-error/10 text-light-error flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">warning</span>
              </span>
              <div>
                <h2 className="font-headline text-title-md text-light-on-surface">
                  حذف الحلقة وتحديد مصير الأعضاء
                </h2>
                <p className="text-body-sm text-light-on-surface-variant">
                  حذف «{deletingHalqa.name}» — اختر مصير الأعضاء:
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2 text-body-md">
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="del-opt"
                  checked={delDisposition === 'keep'}
                  onChange={() => setDelDisposition('keep')}
                />
                <span>حذف الحلقة فقط وإبقاء حسابات الطلاب والمعلم</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="del-opt"
                  checked={delDisposition === 'students'}
                  onChange={() => setDelDisposition('students')}
                />
                <span>حذف الحلقة مع طلابها فقط</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="del-opt"
                  checked={delDisposition === 'teacher'}
                  onChange={() => setDelDisposition('teacher')}
                />
                <span>حذف الحلقة مع معلمها فقط</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="del-opt"
                  checked={delDisposition === 'all'}
                  onChange={() => setDelDisposition('all')}
                />
                <span>حذف الحلقة مع طلابها ومعلمها</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setDeletingHalqa(null)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md disabled:opacity-60"
              >
                تنفيذ الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
