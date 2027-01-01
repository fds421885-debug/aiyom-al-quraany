import React, { useMemo, useState } from 'react';
import {
  buildTelLink,
} from '../services/platformService';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';
import { PhoneInput } from './PhoneInput';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';
import { MotherLinkButtons, MotherStatusBadge, RegistrationLinksPanel } from './MotherLinkButtons';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
import { peopleInRole } from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

interface TeacherStudentsProps {
  complexId: string;
  mosque: MosqueRecord | null;
  originalHalqa: HalqaRecord | null;
  students: UserProfile[];
  addModalOpen: boolean;
  onCloseAddModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const TeacherStudents: React.FC<TeacherStudentsProps> = ({
  complexId,
  mosque,
  originalHalqa,
  students: localStudents,
  addModalOpen,
  onCloseAddModal,
  onRefresh,
  onShowToast,
}) => {
  const merged = useMergedMotherPeople(localStudents, { complexId, mosqueId: mosque?.id, mosqueName: mosque?.name, mosques: mosque ? [mosque] : [], circleId: originalHalqa?.id, circleName: originalHalqa?.name, circles: originalHalqa ? [originalHalqa] : [] });
  const students = peopleInRole(merged, 'student');
  const [search, setSearch] = useState('');
  const [editingStudent, setEditingStudent] = useState<UserProfile | null>(null);
  const [statsStudent, setStatsStudent] = useState<UserProfile | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<UserProfile | null>(null);
  const [busy, setBusy] = useState(false);

  const [fName, setFName] = useState('');
  const [fAge, setFAge] = useState('');
  const [fNationalId, setFNationalId] = useState('');
  const [fParentPhone, setFParentPhone] = useState('');

  const isFormOpen = addModalOpen || editingStudent !== null;

  const openEdit = (stu: UserProfile) => {
    setEditingStudent(stu);
    setFName(stu.name);
    setFAge(stu.age ? String(stu.age) : '');
    setFNationalId(stu.nationalId || '');
    setFParentPhone(stu.parentPhone || '');
  };

  const closeForm = () => {
    setEditingStudent(null);
    setFName('');
    setFAge('');
    setFNationalId('');
    setFParentPhone('');
    onCloseAddModal();
  };

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.nationalId.includes(q) ||
        (s.track || '').toLowerCase().includes(q)
    );
  }, [students, search]);

  return (
    <div className="flex flex-col gap-4">
      <RegistrationLinksPanel
        section="students"
        complexId={complexId}
        mosqueId={mosque?.id}
        mosqueName={mosque?.name}
        circleId={originalHalqa?.id}
        circleName={originalHalqa?.name}
        roles={['student']}
        onCopied={(_scoped, linkLabel) => onShowToast({ type: 'success', text: `تم نسخ «${linkLabel}».` })}
        onNotice={(text) => onShowToast({ type: 'error', text })}
        onError={() => onShowToast({ type: 'error', text: 'تعذر نسخ رابط التسجيل.' })}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-0 flex-1 basis-[220px] max-w-md">
          <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم الطالب أو رقم الهوية..."
            className="w-full pr-9 pl-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
          />
        </div>
        <span className="text-body-sm text-light-on-surface-variant font-label">
          إجمالي طلاب الحلقة: <strong className="font-mono text-light-primary">{students.length}</strong>
        </span>
      </div>

      {filteredStudents.length === 0 ? (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center text-body-md text-light-on-surface-variant">
          {students.length === 0
            ? 'لا يوجد طلاب مسجلون في حلقتك بعد. استخدم «رابط الطلاب» في الأعلى.'
            : 'لا توجد نتائج مطابقة للبحث.'}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredStudents.map((stu) => {
            const scoreLabel =
              typeof stu.examScore === 'number'
                ? `${stu.examScore}% — ${stu.hasTested ? 'اختبر' : 'مسجّل'}`
                : typeof stu.outsideExamScore === 'number'
                ? `${stu.outsideExamScore}% (تقييم سابق)`
                : 'لم يختبر بعد';

            return (
              <article
                key={stu.id}
                onClick={() => setStatsStudent(stu)}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div className="min-w-0">
                  <strong className="font-title text-title-md text-light-on-surface block truncate">
                    {stu.name}{' '}
                    <MotherStatusBadge motherStatus={stu.motherStatus} fromMother={stu.fromMother} />{' '}
                    {stu.age ? (
                      <span className="text-body-sm font-normal text-light-on-surface-variant">
                        ({stu.age} سنة)
                      </span>
                    ) : null}
                  </strong>
                  <AlsoRolesNote user={stu} currentRole="student" />
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm mt-0.5">
                    <span className="text-light-primary font-label">{scoreLabel}</span>
                    {stu.track && (
                      <span className="text-light-on-surface-variant truncate max-w-[280px]">
                        • {stu.track}
                      </span>
                    )}
                    <span className="text-light-on-surface-variant">
                      • الحضور: {stu.attendanceStatus}
                    </span>
                  </div>
                </div>

                <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto sm:gap-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStatsStudent(stu);
                    }}
                    className="inline-flex min-h-[40px] items-center px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-label text-label-sm hover:border-light-primary"
                  >
                    الإحصائيات
                  </button>
                  <span onClick={(e) => e.stopPropagation()}>
                    <MotherLinkButtons personId={stu.motherPersonId} nationalId={stu.nationalId} phone={stu.phone} personName={stu.name} hideCreate showPersonActions editLabel="تعديل" disableLabel="تعطيل" />
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full Student Statistics & Evaluations Modal */}
      <ModalShell
        open={statsStudent !== null}
        onClose={() => setStatsStudent(null)}
        title={statsStudent?.name || 'بيانات الطالب'}
        subtitle={
          statsStudent
            ? `الهوية: ${statsStudent.nationalId} • العمر: ${
                statsStudent.age ? `${statsStudent.age} سنة` : 'غير مسجّل'
              }`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {statsStudent && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-body-sm">
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">العمر</span>
                <strong className="font-mono text-title-md text-light-on-surface">
                  {statsStudent.age ? `${statsStudent.age} سنة` : '—'}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">الحضور</span>
                <strong className="text-title-md text-light-primary">
                  {statsStudent.attendanceStatus}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">آخر نتيجة</span>
                <strong className="font-mono text-title-md text-success">
                  {typeof statsStudent.examScore === 'number'
                    ? `${statsStudent.examScore}%`
                    : typeof statsStudent.outsideExamScore === 'number'
                    ? `${statsStudent.outsideExamScore}%`
                    : '—'}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">جوال ولي الأمر</span>
                {buildTelLink(statsStudent.parentPhone) ? (
                  <a
                    href={buildTelLink(statsStudent.parentPhone)}
                    dir="ltr"
                    className="font-mono text-body-sm text-light-primary underline tabular-nums inline-block"
                  >
                    {statsStudent.parentPhone}
                  </a>
                ) : (
                  <strong className="text-body-sm text-light-on-surface-variant">—</strong>
                )}
              </div>
            </div>

            {statsStudent.track && (
              <div className="p-3 rounded-sm bg-info-container/40 border border-light-primary/20 text-body-sm">
                <span className="font-label text-light-primary">المقرر / المسار الحالي: </span>
                <span className="text-light-on-surface">{statsStudent.track}</span>
              </div>
            )}

            <StudentEvaluationDetails student={statsStudent} />
          </div>
        )}
      </ModalShell>

    </div>
  );
};
