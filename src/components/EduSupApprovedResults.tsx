import React, { useMemo, useState } from 'react';
import { updateStudentApprovedScore } from '../services/platformService';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';
import { peopleInRole } from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

interface EduSupApprovedResultsProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const EduSupApprovedResults: React.FC<EduSupApprovedResultsProps> = ({
  mosques,
  halaqat,
  committees,
  users,
  onRefresh,
  onShowToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMosqueId, setFilterMosqueId] = useState('');
  const [filterHalqaId, setFilterHalqaId] = useState('');
  const [filterSheikhKey, setFilterSheikhKey] = useState('');

  const [selectedStudent, setSelectedStudent] = useState<UserProfile | null>(null);
  const [editScore, setEditScore] = useState('');
  const [editOverallNote, setEditOverallNote] = useState('');
  const [saving, setSaving] = useState(false);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const committeeById = useMemo(() => new Map(committees.map((c) => [c.id, c])), [committees]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const students = useMemo(() => peopleInRole(users, 'student', halaqat), [users, halaqat]);

  const resolveStudentMosqueId = (s: UserProfile): string => {
    if (s.mosqueId) return s.mosqueId;
    if (s.halqaId) return halqaById.get(s.halqaId)?.mosqueId || '';
    return '';
  };

  const resolveExaminerNames = (s: UserProfile): string[] => {
    const names = new Set<string>();
    const c = s.quranCommitteeId ? committeeById.get(s.quranCommitteeId) : undefined;
    if (c) {
      if (c.leadTeacherId && userById.get(c.leadTeacherId)) {
        names.add(userById.get(c.leadTeacherId)!.name);
      }
      for (const id of c.memberIds || []) {
        const u = userById.get(id);
        if (u) names.add(u.name);
      }
      if (names.size === 0 && c.sheikhNames) {
        c.sheikhNames
          .split(/[،,]/)
          .map((x) => x.trim())
          .filter(Boolean)
          .forEach((n) => names.add(n));
      }
    }
    for (const ev of s.examEvaluations || []) {
      if (ev.evaluator1Name) names.add(ev.evaluator1Name);
      if (ev.evaluator2Name) names.add(ev.evaluator2Name);
    }
    return Array.from(names);
  };

  const sheikhOptions = useMemo(() => {
    const names = new Set<string>();
    for (const s of students) {
      resolveExaminerNames(s).forEach((n) => names.add(n));
    }
    for (const u of users) {
      // Committee evaluators are teachers/supervisors/coordinators.
      if (['edu_coordinator', 'teacher', 'coordinator', 'edu_supervisor', 'supervisor'].includes(u.role)) {
        names.add(u.name);
      }
    }
    return Array.from(names)
      .sort((a, b) => a.localeCompare(b, 'ar'))
      .map((n) => ({ value: n, label: n }));
  }, [students, users, committeeById, userById]);

  const filteredHalaqat = useMemo(() => {
    if (!filterMosqueId) return halaqat;
    return halaqat.filter((h) => h.mosqueId === filterMosqueId);
  }, [halaqat, filterMosqueId]);

  const approvedStudents = useMemo(() => {
    const q = searchQuery.trim();
    return students
      .filter((s) => s.hasTested || (s.examScore !== null && s.examScore !== undefined))
      .filter((s) => {
        if (q && !s.name.includes(q) && !s.nationalId.includes(q) && !(s.phone || '').includes(q)) {
          return false;
        }
        if (filterMosqueId && resolveStudentMosqueId(s) !== filterMosqueId) {
          return false;
        }
        if (filterHalqaId && s.halqaId !== filterHalqaId) {
          return false;
        }
        if (filterSheikhKey) {
          const ex = resolveExaminerNames(s);
          if (!ex.includes(filterSheikhKey)) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => (b.examScore ?? -1) - (a.examScore ?? -1));
  }, [
    students,
    searchQuery,
    filterMosqueId,
    filterHalqaId,
    filterSheikhKey,
    halqaById,
    committeeById,
    userById,
  ]);

  const openStudentModal = (s: UserProfile) => {
    setSelectedStudent(s);
    setEditScore(s.examScore !== null && s.examScore !== undefined ? String(s.examScore) : '');
    setEditOverallNote(s.examOverallNote || '');
  };

  const handleSaveScore = async () => {
    if (!selectedStudent) return;
    const numeric = Number(editScore);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100) {
      onShowToast({ type: 'error', text: 'يرجى إدخال درجة معتمدة صالحة بين 0 و 100.' });
      return;
    }
    setSaving(true);
    const res = await updateStudentApprovedScore(selectedStudent.id, numeric, editOverallNote);
    setSaving(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setSelectedStudent(null);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم اعتماد وتحديث درجة «${selectedStudent.name}» بنجاح.` });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Top Filters */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">بحث</span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="اسم الطالب أو الهوية..."
            className="min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
          />
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">المسجد</span>
          <AppSelect
            value={filterMosqueId}
            onChange={(val) => {
              setFilterMosqueId(val);
              setFilterHalqaId('');
            }}
            placeholder="جميع المساجد"
            options={[
              { value: '', label: 'جميع المساجد' },
              ...mosques.map((m) => ({ value: m.id, label: m.name })),
            ]}
          />
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">الحلقة</span>
          <AppSelect
            value={filterHalqaId}
            onChange={setFilterHalqaId}
            searchable
            placeholder="جميع الحلقات"
            options={[
              { value: '', label: 'جميع الحلقات' },
              ...filteredHalaqat.map((h) => ({
                value: h.id,
                label: h.name,
                subLabel: mosqueById.get(h.mosqueId)?.name || '',
              })),
            ]}
          />
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">الشيخ المختبِر</span>
          <AppSelect
            value={filterSheikhKey}
            onChange={setFilterSheikhKey}
            searchable
            placeholder="جميع المشايخ"
            options={[{ value: '', label: 'جميع المشايخ' }, ...sheikhOptions]}
          />
        </div>
      </section>

      {/* Results List */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-light-outline-variant flex items-center justify-between gap-2">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            كشف النتائج المعتمدة
          </h2>
          <span className="font-label text-label-md text-light-primary tabular-nums">
            {approvedStudents.length} طالباً
          </span>
        </div>

        {approvedStudents.length === 0 ? (
          <div className="p-10 text-center text-light-on-surface-variant">
            لا توجد نتائج معتمدة مطابقة لمعايير التصفية الحالية.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-right">
                <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                  <tr>
                    <th className="px-4 py-3 font-medium">اسم الطالب</th>
                    <th className="px-4 py-3 font-medium">رقم الهوية</th>
                    <th className="px-4 py-3 font-medium">رقم الهاتف</th>
                    <th className="px-4 py-3 font-medium">المسجد والحلقة</th>
                    <th className="px-4 py-3 font-medium">المختبِرون</th>
                    <th className="px-4 py-3 font-medium">الدرجة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant text-body-md">
                  {approvedStudents.map((s) => {
                    const mId = resolveStudentMosqueId(s);
                    const mName = (mId && mosqueById.get(mId)?.name) || '—';
                    const hName = (s.halqaId && halqaById.get(s.halqaId)?.name) || s.halqaName || '—';
                    const examiners = resolveExaminerNames(s);

                    return (
                      <tr
                        key={s.id}
                        onClick={() => openStudentModal(s)}
                        className="cursor-pointer hover:bg-light-surface-container-low/70 transition-colors"
                      >
                        <td className="px-4 py-3 font-medium text-light-on-surface">
                          {s.name}
                          <AlsoRolesNote user={s} currentRole="student" halaqat={halaqat} />
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                          {s.nationalId}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                          {s.phone || '—'}
                        </td>
                        <td className="px-4 py-3 text-light-on-surface-variant">
                          {mName} — {hName}
                        </td>
                        <td className="px-4 py-3 text-body-sm text-light-on-surface-variant">
                          {examiners.length > 0 ? examiners.join('، ') : '—'}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums font-semibold text-success">
                          {s.examScore !== null && s.examScore !== undefined ? `${s.examScore}%` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-light-outline-variant">
              {approvedStudents.map((s) => {
                const mId = resolveStudentMosqueId(s);
                const mName = (mId && mosqueById.get(mId)?.name) || '—';
                const hName = (s.halqaId && halqaById.get(s.halqaId)?.name) || s.halqaName || '—';
                return (
                  <article
                    key={s.id}
                    onClick={() => openStudentModal(s)}
                    className="p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-light-surface-container-low/60"
                  >
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <strong className="font-medium text-light-on-surface truncate">{s.name}</strong>
                      <AlsoRolesNote user={s} currentRole="student" halaqat={halaqat} />
                      <span className="text-body-sm text-light-on-surface-variant font-mono tabular-nums">
                        {s.nationalId} {s.phone ? `• ${s.phone}` : ''}
                      </span>
                      <span className="text-body-sm text-light-on-surface-variant truncate">
                        {mName} — {hName}
                      </span>
                    </div>
                    <strong className="font-mono text-title-md text-success tabular-nums shrink-0">
                      {s.examScore !== null && s.examScore !== undefined ? `${s.examScore}%` : '—'}
                    </strong>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Student Exam Details & Editable Approved Grade Modal */}
      <ModalShell
        open={Boolean(selectedStudent)}
        onClose={() => setSelectedStudent(null)}
        title={selectedStudent?.name || ''}
        subtitle={
          selectedStudent
            ? `رقم الهوية: ${selectedStudent.nationalId} ${selectedStudent.phone ? `• الهاتف: ${selectedStudent.phone}` : ''}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSelectedStudent(null)}
              className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إغلاق
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveScore}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {saving ? 'جارٍ الحفظ...' : 'حفظ الدرجة المعتمدة'}
            </button>
          </>
        }
      >
        {selectedStudent && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-md">
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  المشايخ المختبِرون
                </span>
                <strong className="font-medium">
                  {resolveExaminerNames(selectedStudent).join('، ') || 'غير محدد'}
                </strong>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  المسار / الجزء
                </span>
                <strong className="font-medium">{selectedStudent.track || 'غير محدد'}</strong>
              </div>
            </div>

            <StudentEvaluationDetails student={selectedStudent} showEvaluatorNames={true} />

            {/* Editable Approved Final Score */}
            <div className="p-4 rounded-md bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-3">
              <h3 className="font-headline text-title-md text-light-on-surface">
                اعتماد وتعديل الدرجة النهائية
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">الدرجة النهائية (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={editScore}
                    onChange={(e) => setEditScore(e.target.value)}
                    placeholder="0 - 100"
                    className="min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">ملاحظة المشرف (اختياري)</span>
                  <input
                    type="text"
                    value={editOverallNote}
                    onChange={(e) => setEditOverallNote(e.target.value)}
                    placeholder="ملاحظة عامة عن الأداء..."
                    className="min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
};
