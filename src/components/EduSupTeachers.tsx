import React, { useEffect, useMemo, useState } from 'react';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  UserProfile,
} from '../types';
import { ModalShell } from './ModalShell';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';
import { TeacherContactModal, TeacherContactTarget } from './TeacherContactModal';
import {
  formatUserMosquesLabel,
  getUserMosqueIds,
  userBelongsToMosque,
} from '../utils/mosqueHelpers';

interface EduSupTeachersProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
}

export const EduSupTeachers: React.FC<EduSupTeachersProps> = ({
  mosques,
  halaqat,
  committees,
  users,
}) => {
  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);

  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [selectedMosqueId, setSelectedMosqueId] = useState<string>('');
  const [scopeTab, setScopeTab] = useState<'inside' | 'outside'>('inside');
  const [modalStudent, setModalStudent] = useState<UserProfile | null>(null);
  const [contactTarget, setContactTarget] = useState<TeacherContactTarget | null>(null);

  useEffect(() => {
    if (!selectedTeacherId && teachers[0]) {
      setSelectedTeacherId(teachers[0].id);
      setSelectedMosqueId(getUserMosqueIds(teachers[0], halaqat)[0] || '');
    }
  }, [teachers, selectedTeacherId, halaqat]);

  const selectedTeacher = teachers.find((t) => t.id === selectedTeacherId) || null;

  const teacherHalaqatMap = useMemo(() => {
    const map = new Map<string, HalqaRecord[]>();
    for (const h of halaqat) {
      if (h.teacherId) {
        const list = map.get(h.teacherId) || [];
        list.push(h);
        map.set(h.teacherId, list);
      }
    }
    return map;
  }, [halaqat]);

  const studentsInScope = useMemo(() => {
    if (!selectedTeacher) return [];
    const allTeacherHalaqat = teacherHalaqatMap.get(selectedTeacher.id) || [];
    const mosqueScopedHalaqat = selectedMosqueId
      ? allTeacherHalaqat.filter((h) => h.mosqueId === selectedMosqueId)
      : allTeacherHalaqat;
    const ownHalqaIds = new Set(mosqueScopedHalaqat.map((h) => h.id));
    if (
      selectedTeacher.halqaId &&
      (!selectedMosqueId ||
        halqaById.get(selectedTeacher.halqaId)?.mosqueId === selectedMosqueId)
    ) {
      ownHalqaIds.add(selectedTeacher.halqaId);
    }

    if (scopeTab === 'outside') {
      // Original halqa students
      return students
        .filter((s) => s.halqaId && ownHalqaIds.has(s.halqaId))
        .map((s) => ({
          student: s,
          score: s.outsideExamScore ?? s.examScore ?? null,
        }))
        .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    }

    // Inside Quran Day: students in committees led/evaluated by this teacher
    const teacherCommitteeIds = new Set(
      committees
        .filter(
          (c) =>
            c.leadTeacherId === selectedTeacher.id ||
            (c.memberIds || []).includes(selectedTeacher.id) ||
            selectedTeacher.quranCommitteeId === c.id
        )
        .map((c) => c.id)
    );

    const matched = students.filter((s) =>
      teacherCommitteeIds.size > 0
        ? s.quranCommitteeId && teacherCommitteeIds.has(s.quranCommitteeId)
        : s.halqaId && ownHalqaIds.has(s.halqaId) && (s.hasTested || s.examScore !== null)
    );

    return matched
      .map((s) => ({
        student: s,
        score: s.examScore ?? null,
      }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }, [selectedTeacher, selectedMosqueId, scopeTab, students, committees, teacherHalaqatMap, halqaById]);

  const metrics = useMemo(() => {
    const scored = studentsInScope.filter((x) => x.score !== null && x.score !== undefined);
    const avg =
      scored.length > 0
        ? (scored.reduce((acc, x) => acc + (x.score || 0), 0) / scored.length).toFixed(1)
        : '—';
    const top =
      scored.length > 0 ? Math.max(...scored.map((x) => x.score || 0)).toFixed(1) : '—';
    return {
      count: studentsInScope.length,
      avg,
      top,
    };
  }, [studentsInScope]);

  if (teachers.length === 0) {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
        <span className="material-symbols-outlined text-[36px] text-light-primary">school</span>
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          لا يوجد معلمون مسجلون في المجمع بعد
        </h2>
        <p className="text-body-md text-light-on-surface-variant max-w-md">
          بعد إضافة المعلمين وربطهم بالحلقات والمساجد، يمكنك استعراض أداء كل معلم وطلابه من هنا.
        </p>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Mosques -> Halaqat & Teachers Selector Tree */}
      <aside className="lg:col-span-4 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-4 h-fit">
        <h2 className="font-headline text-title-md text-light-on-surface border-b border-light-outline-variant pb-2">
          المساجد والحلقات والمعلمون
        </h2>

        <div className="flex flex-col gap-3 max-h-[560px] overflow-y-auto">
          {mosques.map((m) => {
            const mHalaqat = halaqat.filter((h) => h.mosqueId === m.id);
            const mTeachers = teachers.filter((t) => userBelongsToMosque(t, m.id, halaqat));

            return (
              <div
                key={m.id}
                className="rounded border border-light-outline-variant bg-light-surface-container-low/70 p-3 flex flex-col gap-2"
              >
                <div className="flex items-center gap-1.5 font-headline text-label-md text-light-primary">
                  <span className="material-symbols-outlined text-[18px]">mosque</span>
                  <span>{m.name}</span>
                </div>

                {mTeachers.length === 0 && mHalaqat.length === 0 ? (
                  <span className="text-body-sm text-light-on-surface-variant">
                    لا توجد حلقات أو معلمون مسجلون
                  </span>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {mTeachers.map((t) => {
                      const tHalaqat = (teacherHalaqatMap.get(t.id) || []).filter(
                        (h) => h.mosqueId === m.id
                      );
                      const halqaLabel =
                        tHalaqat.map((h) => h.name).join('، ') ||
                        (t.halqaId && halqaById.get(t.halqaId)?.mosqueId === m.id
                          ? halqaById.get(t.halqaId)?.name
                          : '') ||
                        'بدون حلقة';
                      const active =
                        t.id === selectedTeacherId &&
                        (!selectedMosqueId || selectedMosqueId === m.id);

                      return (
                        <button
                          key={`${m.id}:${t.id}`}
                          type="button"
                          onClick={() => {
                            setSelectedTeacherId(t.id);
                            setSelectedMosqueId(m.id);
                          }}
                          className={`w-full text-right px-3 py-2 min-h-[44px] rounded-sm border transition-colors flex flex-col ${
                            active
                              ? 'bg-light-primary text-light-on-primary border-light-primary'
                              : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:border-light-primary'
                          }`}
                        >
                          <span className="font-medium text-body-md truncate">{t.name}</span>
                          <span
                            className={`text-body-sm truncate ${
                              active ? 'text-light-on-primary/80' : 'text-light-on-surface-variant'
                            }`}
                          >
                            {halqaLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {teachers.some((t) => !getUserMosqueIds(t, halaqat).some((id) => mosqueById.has(id))) && (
            <div className="rounded border border-light-outline-variant bg-light-surface-container-low/70 p-3 flex flex-col gap-2">
              <span className="font-headline text-label-md text-light-on-surface-variant">
                معلمون غير مرتبطين بمسجد
              </span>
              {teachers
                .filter((t) => !getUserMosqueIds(t, halaqat).some((id) => mosqueById.has(id)))
                .map((t) => {
                  const active = t.id === selectedTeacherId && !selectedMosqueId;
                  return (
                    <button
                      key={`unassigned:${t.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedTeacherId(t.id);
                        setSelectedMosqueId('');
                      }}
                      className={`w-full text-right px-3 py-2 min-h-[44px] rounded-sm border transition-colors ${
                        active
                          ? 'bg-light-primary text-light-on-primary border-light-primary'
                          : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
                      }`}
                    >
                      {t.name}
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      </aside>

      {/* Teacher Performance Panel */}
      <section className="lg:col-span-8 flex flex-col gap-4">
        {selectedTeacher && (
          <>
            <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {selectedTeacher.name}
                </h2>
                <span className="text-body-sm text-light-on-surface-variant">
                  {(selectedMosqueId && mosqueById.get(selectedMosqueId)?.name) ||
                    formatUserMosquesLabel(selectedTeacher, mosqueById, halaqat, '—')}{' '}
                  •{' '}
                  {(teacherHalaqatMap.get(selectedTeacher.id) || [])
                    .filter((h) => !selectedMosqueId || h.mosqueId === selectedMosqueId)
                    .map((h) => h.name)
                    .join('، ') ||
                    selectedTeacher.halqaName ||
                    '—'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setContactTarget({
                      halqaLabel:
                        (teacherHalaqatMap.get(selectedTeacher.id) || [])
                          .filter((h) => !selectedMosqueId || h.mosqueId === selectedMosqueId)
                          .map((h) => h.name)
                          .join('، ') ||
                        selectedTeacher.halqaName ||
                        'حلقة المعلم',
                      teacherName: selectedTeacher.name,
                      phone: selectedTeacher.phone,
                      mosqueName:
                        (selectedMosqueId && mosqueById.get(selectedMosqueId)?.name) ||
                        formatUserMosquesLabel(selectedTeacher, mosqueById, halaqat, '') ||
                        undefined,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-sm border border-success/40 bg-success-container/70 text-on-success-container font-label text-label-md hover:bg-success-container"
                >
                  <span className="material-symbols-outlined text-[18px]">call</span>
                  <span>تواصل مع المعلم</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScopeTab('inside')}
                  className={`px-3.5 py-2 min-h-[42px] rounded-sm font-label text-label-md transition-colors ${
                    scopeTab === 'inside'
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
                  }`}
                >
                  داخل اليوم القرآني
                </button>
                <button
                  type="button"
                  onClick={() => setScopeTab('outside')}
                  className={`px-3.5 py-2 min-h-[42px] rounded-sm font-label text-label-md transition-colors ${
                    scopeTab === 'outside'
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
                  }`}
                >
                  خارج اليوم القرآني (طلابي)
                </button>
              </div>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4">
                <span className="text-body-sm text-light-on-surface-variant block">
                  متوسط النسبة
                </span>
                <strong className="font-display text-headline-md text-light-primary tabular-nums">
                  {metrics.avg === '—' ? '—' : `${metrics.avg}%`}
                </strong>
              </div>
              <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4">
                <span className="text-body-sm text-light-on-surface-variant block">
                  عدد الطلاب
                </span>
                <strong className="font-display text-headline-md text-light-primary tabular-nums">
                  {metrics.count}
                </strong>
              </div>
              <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4">
                <span className="text-body-sm text-light-on-surface-variant block">
                  أعلى درجة
                </span>
                <strong className="font-display text-headline-md text-success tabular-nums">
                  {metrics.top === '—' ? '—' : `${metrics.top}%`}
                </strong>
              </div>
            </div>

            {/* Students Ranked List */}
            <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
              <div className="px-5 py-3.5 border-b border-light-outline-variant flex items-center justify-between">
                <h3 className="font-headline text-title-md text-light-on-surface">
                  ترتيب الطلاب (من الأقوى إلى الأضعف)
                </h3>
                <span className="text-label-md text-light-primary tabular-nums">
                  {studentsInScope.length} طالباً
                </span>
              </div>

              {studentsInScope.length === 0 ? (
                <div className="p-8 text-center text-light-on-surface-variant">
                  لا يوجد طلاب مسجلون في هذا النطاق لهذا المعلم بعد.
                </div>
              ) : (
                <>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-right">
                      <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                        <tr>
                          <th className="px-4 py-3 font-medium">الترتيب</th>
                          <th className="px-4 py-3 font-medium">الاسم</th>
                          <th className="px-4 py-3 font-medium">رقم الهوية</th>
                          <th className="px-4 py-3 font-medium">الهاتف</th>
                          <th className="px-4 py-3 font-medium">المسار / الجزء</th>
                          <th className="px-4 py-3 font-medium">الدرجة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-light-outline-variant text-body-md">
                        {studentsInScope.map(({ student: s, score }, idx) => (
                          <tr
                            key={s.id}
                            onClick={() => setModalStudent(s)}
                            className="cursor-pointer hover:bg-light-surface-container-low/70 transition-colors"
                          >
                            <td className="px-4 py-3 font-mono tabular-nums text-light-primary font-semibold">
                              #{idx + 1}
                            </td>
                            <td className="px-4 py-3 font-medium">{s.name}</td>
                            <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                              {s.nationalId}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                              {s.phone || '—'}
                            </td>
                            <td className="px-4 py-3">{s.track || '—'}</td>
                            <td className="px-4 py-3 font-mono tabular-nums font-semibold text-success">
                              {score !== null && score !== undefined ? `${score}%` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="md:hidden divide-y divide-light-outline-variant">
                    {studentsInScope.map(({ student: s, score }, idx) => (
                      <article
                        key={s.id}
                        onClick={() => setModalStudent(s)}
                        className="p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-light-surface-container-low/60"
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-label-md text-light-primary">
                              #{idx + 1}
                            </span>
                            <strong className="font-medium truncate">{s.name}</strong>
                          </div>
                          <span className="text-body-sm text-light-on-surface-variant font-mono tabular-nums">
                            {s.nationalId} {s.phone ? `• ${s.phone}` : ''}
                          </span>
                          <span className="text-body-sm text-light-on-surface-variant">
                            {s.track || 'بدون مسار'}
                          </span>
                        </div>
                        <strong className="font-mono text-title-md text-success tabular-nums shrink-0">
                          {score !== null && score !== undefined ? `${score}%` : '—'}
                        </strong>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </section>

      <ModalShell
        open={Boolean(modalStudent)}
        onClose={() => setModalStudent(null)}
        title={modalStudent?.name || ''}
        subtitle={
          modalStudent
            ? `الدرجة: ${
                modalStudent.examScore !== null && modalStudent.examScore !== undefined
                  ? `${modalStudent.examScore}%`
                  : 'لم تُرصد بعد'
              } • المسار: ${modalStudent.track || '—'}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {modalStudent && <StudentEvaluationDetails student={modalStudent} showEvaluatorNames={true} />}
      </ModalShell>

      <TeacherContactModal target={contactTarget} onClose={() => setContactTarget(null)} />
    </div>
  );
};
