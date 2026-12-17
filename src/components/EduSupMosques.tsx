import React, { useMemo, useState } from 'react';
import { buildTelLink, buildWhatsAppLink } from '../services/platformService';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { ModalShell } from './ModalShell';
import { NoTeacherBadge } from './NoTeacherBadge';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';
import { formatUserMosquesLabel } from '../utils/mosqueHelpers';

interface EduSupMosquesProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
}

export const EduSupMosques: React.FC<EduSupMosquesProps> = ({
  mosques,
  halaqat,
  users,
}) => {
  const [selectedHalqa, setSelectedHalqa] = useState<HalqaRecord | null>(null);
  const [selectedTeacher, setSelectedTeacher] = useState<UserProfile | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<UserProfile | null>(null);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const calcAvg = (list: UserProfile[]): string | null => {
    const scored = list.filter((s) => s.examScore !== null && s.examScore !== undefined);
    if (scored.length === 0) return null;
    return (scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length).toFixed(1);
  };

  if (mosques.length === 0) {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
        <span className="material-symbols-outlined text-[36px] text-light-primary">mosque</span>
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          لا توجد مساجد مسجلة في المجمع بعد
        </h2>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {mosques.map((m) => {
        const mHalaqat = halaqat.filter((h) => h.mosqueId === m.id);
        const mStudents = students.filter((s) => s.mosqueId === m.id);
        const mAvg = calcAvg(mStudents);

        return (
          <section
            key={m.id}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col"
          >
            <div className="px-5 py-4 bg-light-surface-container-low border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">{m.name}</h2>
                <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                  {m.location} • {mHalaqat.length} حلقات • {mStudents.length} طالباً
                </span>
              </div>
              <div className="px-3.5 py-1.5 rounded-sm bg-success-container text-on-success-container font-mono font-semibold text-title-md tabular-nums">
                متوسط المسجد: {mAvg !== null ? `${mAvg}%` : '—'}
              </div>
            </div>

            {mHalaqat.length === 0 ? (
              <div className="p-6 text-center text-light-on-surface-variant">
                لا توجد حلقات مسجلة في هذا المسجد بعد.
              </div>
            ) : (
              <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                {mHalaqat.map((h) => {
                  const hStudents = students
                    .filter((s) => s.halqaId === h.id)
                    .slice()
                    .sort((a, b) => (b.examScore ?? -1) - (a.examScore ?? -1));
                  const hAvg = calcAvg(hStudents);
                  const teacher = h.teacherId ? userById.get(h.teacherId) || null : null;

                  return (
                    <article
                      key={h.id}
                      className="rounded-md border border-light-outline-variant bg-light-surface-container-low/50 p-4 flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedHalqa(h)}
                          className="text-right font-headline text-title-md text-light-primary hover:underline"
                        >
                          {h.name}
                        </button>
                        <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-mono text-label-md tabular-nums shrink-0">
                          {hAvg !== null ? `${hAvg}%` : '—'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
                        <span className="text-light-on-surface-variant">المعلم:</span>
                        {teacher ? (
                          <button
                            type="button"
                            onClick={() => setSelectedTeacher(teacher)}
                            className="inline-flex items-center gap-1 text-light-primary font-label hover:underline"
                          >
                            <span className="material-symbols-outlined text-[16px]">person</span>
                            <span>{teacher.name}</span>
                          </button>
                        ) : (
                          <NoTeacherBadge compact />
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-light-outline-variant">
                        {hStudents.length === 0 ? (
                          <span className="text-body-sm text-light-on-surface-variant">
                            لا يوجد طلاب في الحلقة
                          </span>
                        ) : (
                          hStudents.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setSelectedStudent(st)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant hover:border-light-primary text-body-sm transition-colors"
                            >
                              <span className="font-medium text-light-on-surface">{st.name}</span>
                              {st.examScore !== null && st.examScore !== undefined && (
                                <span className="font-mono text-success font-semibold tabular-nums">
                                  {st.examScore}%
                                </span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      {/* Halqa Drill-Down Modal */}
      <ModalShell
        open={Boolean(selectedHalqa)}
        onClose={() => setSelectedHalqa(null)}
        title={selectedHalqa ? `تفاصيل ${selectedHalqa.name}` : ''}
        subtitle={
          selectedHalqa
            ? `المسجد: ${mosqueById.get(selectedHalqa.mosqueId)?.name || '—'}`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {selectedHalqa &&
          (() => {
            const hStudents = students
              .filter((s) => s.halqaId === selectedHalqa.id)
              .slice()
              .sort((a, b) => (b.examScore ?? -1) - (a.examScore ?? -1));
            const hAvg = calcAvg(hStudents);
            const t = selectedHalqa.teacherId ? userById.get(selectedHalqa.teacherId) : null;

            return (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3 text-body-md">
                  <div className="p-3 rounded bg-light-surface-container-low">
                    <span className="block text-body-sm text-light-on-surface-variant">المعلم</span>
                    {t ? (
                      <strong className="font-medium">{t.name}</strong>
                    ) : (
                      <NoTeacherBadge compact className="mt-1" />
                    )}
                  </div>
                  <div className="p-3 rounded bg-light-surface-container-low">
                    <span className="block text-body-sm text-light-on-surface-variant">
                      متوسط الحلقة
                    </span>
                    <strong className="font-mono text-success tabular-nums">
                      {hAvg !== null ? `${hAvg}%` : '—'}
                    </strong>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  {hStudents.map((st, idx) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setSelectedHalqa(null);
                        setSelectedStudent(st);
                      }}
                      className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary flex items-center justify-between gap-2 text-right"
                    >
                      <span>
                        {idx + 1}. {st.name}
                      </span>
                      <strong className="font-mono text-success tabular-nums">
                        {st.examScore !== null && st.examScore !== undefined ? `${st.examScore}%` : '—'}
                      </strong>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
      </ModalShell>

      {/* Teacher Drill-Down Modal */}
      <ModalShell
        open={Boolean(selectedTeacher)}
        onClose={() => setSelectedTeacher(null)}
        title={selectedTeacher?.name || ''}
        subtitle={
          selectedTeacher
            ? `${formatUserMosquesLabel(selectedTeacher, mosqueById, halaqat, '—')} • ${
                halaqat
                  .filter(
                    (h) =>
                      h.teacherId === selectedTeacher.id ||
                      (selectedTeacher.halqaId && h.id === selectedTeacher.halqaId)
                  )
                  .map((h) => h.name)
                  .join('، ') ||
                selectedTeacher.halqaName ||
                'معلم حلقة'
              }`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {selectedTeacher && (
          <div className="flex flex-col gap-3 text-body-md">
            <div className="p-3 rounded bg-light-surface-container-low flex justify-between">
              <span className="text-light-on-surface-variant">رقم الهوية</span>
              <span className="font-mono tabular-nums">{selectedTeacher.nationalId}</span>
            </div>
            <div className="p-3 rounded bg-light-surface-container-low flex justify-between">
              <span className="text-light-on-surface-variant">رقم الهاتف</span>
              <span className="font-mono tabular-nums">{selectedTeacher.phone || 'غير مسجل'}</span>
            </div>
            {selectedTeacher.phone && (
              <div className="flex flex-wrap gap-2 pt-1">
                {buildWhatsAppLink(selectedTeacher.phone) && (
                  <a
                    href={buildWhatsAppLink(selectedTeacher.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-sm bg-success text-white font-label text-label-md"
                  >
                    <span className="material-symbols-outlined text-[18px]">chat</span>
                    <span>واتساب</span>
                  </a>
                )}
                {buildTelLink(selectedTeacher.phone) && (
                  <a
                    href={buildTelLink(selectedTeacher.phone)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    <span className="material-symbols-outlined text-[18px]">call</span>
                    <span>اتصال</span>
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </ModalShell>

      {/* Student Exam Modal */}
      <ModalShell
        open={Boolean(selectedStudent)}
        onClose={() => setSelectedStudent(null)}
        title={selectedStudent?.name || ''}
        subtitle={
          selectedStudent
            ? `الدرجة: ${
                selectedStudent.examScore !== null && selectedStudent.examScore !== undefined
                  ? `${selectedStudent.examScore}%`
                  : 'لم تُرصد بعد'
              } • ${selectedStudent.track || 'بدون مسار'}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedStudent && <StudentEvaluationDetails student={selectedStudent} showEvaluatorNames={true} />}
      </ModalShell>
    </div>
  );
};
