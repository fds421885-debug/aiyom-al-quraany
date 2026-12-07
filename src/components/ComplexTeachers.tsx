import React, { useEffect, useMemo, useState } from 'react';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayMode,
  UserProfile,
} from '../types';

interface ComplexTeachersProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  defaultMode?: QuranDayMode;
}

const MOSQUE_BADGE_CLASSES = [
  'bg-info-container text-on-info-container',
  'bg-success-container text-on-success-container',
  'bg-warning-container text-on-warning-container',
  'bg-light-secondary-container text-light-on-secondary-container',
];

export const ComplexTeachers: React.FC<ComplexTeachersProps> = ({
  mosques,
  halaqat,
  committees,
  users,
  defaultMode = 'outside',
}) => {
  const [mode, setMode] = useState<QuranDayMode>(defaultMode);
  const [selectedTeacher, setSelectedTeacher] = useState<UserProfile | null>(null);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const mosqueBadgeMap = useMemo(() => {
    const map = new Map<string, string>();
    mosques.forEach((m, idx) => {
      map.set(m.id, MOSQUE_BADGE_CLASSES[idx % MOSQUE_BADGE_CLASSES.length]);
    });
    return map;
  }, [mosques]);

  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const committeeById = useMemo(() => new Map(committees.map((c) => [c.id, c])), [committees]);

  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const resolveTeacherInfo = (t: UserProfile) => {
    const halqa =
      (t.halqaId && halqaById.get(t.halqaId)) || halaqat.find((h) => h.teacherId === t.id);
    const origMosqueId = t.mosqueId || halqa?.mosqueId;
    const origMosqueName = (origMosqueId && mosqueById.get(origMosqueId)?.name) || 'مسجد غير محدد';
    const halqaName = halqa?.name || t.halqaName || 'بدون حلقة';

    const committee =
      (t.quranCommitteeId && committeeById.get(t.quranCommitteeId)) ||
      committees.find((c) => c.leadTeacherId === t.id);

    const origStudents = halqa
      ? students.filter((s) => s.halqaId === halqa.id)
      : students.filter((s) => t.halqaName && s.halqaName === t.halqaName);

    const qStudents = committee
      ? students.filter((s) => s.quranCommitteeId === committee.id)
      : [];

    const recitingStudent = committee?.currentlyRecitingStudentId
      ? qStudents.find((s) => s.id === committee.currentlyRecitingStudentId) ||
        students.find((s) => s.id === committee.currentlyRecitingStudentId)
      : qStudents.find((s) => s.recitationStatus === 'قيد التسميع');

    return {
      origMosqueName,
      halqaName,
      committee,
      origStudents,
      qStudents,
      recitingStudent,
    };
  };

  const selectedInfo = selectedTeacher ? resolveTeacherInfo(selectedTeacher) : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode('outside')}
            className={`px-3.5 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
              mode === 'outside'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            خارج اليوم القرآني (مساجدهم الأصلية)
          </button>
          <button
            type="button"
            onClick={() => setMode('inside')}
            className={`px-3.5 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
              mode === 'inside'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            داخل اليوم القرآني (لجان التسميع)
          </button>
        </div>
      </div>

      {teachers.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
          لا يوجد معلمون مسجلون في هذا المجمع حتى الآن.
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {teachers.map((t) => {
            const info = resolveTeacherInfo(t);
            const sub =
              mode === 'outside'
                ? `${info.origMosqueName} • ${info.halqaName}`
                : `${info.origMosqueName} (أصلي) • اليوم القرآني: ${
                    info.committee?.name || t.assignedCommittee || 'غير موزع'
                  }`;
            const count = mode === 'outside' ? info.origStudents.length : info.qStudents.length;

            return (
              <article
                key={t.id}
                onClick={() => setSelectedTeacher(t)}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div className="flex flex-col gap-1 min-w-0">
                  <strong className="font-headline text-title-md text-light-on-surface truncate">
                    {t.name}
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant truncate">{sub}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {t.attendanceStatus === 'حاضر' ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md">
                      حاضر
                    </span>
                  ) : t.attendanceStatus === 'متأخر' ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-label-md">
                      متأخر
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-light-error/10 text-light-error text-label-md">
                      غائب
                    </span>
                  )}
                  <span className="font-label text-label-md text-light-primary tabular-nums">
                    {count} طلاب
                  </span>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Teacher Students Modal */}
      {selectedTeacher && selectedInfo && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-xl w-full p-6 flex flex-col gap-4 shadow-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {selectedTeacher.name}
                </h2>
                <span className="text-body-sm text-light-on-surface-variant">
                  {mode === 'outside'
                    ? `طلابه الأصليون في ${selectedInfo.halqaName} (${selectedInfo.origMosqueName})`
                    : `طلابه الآن في اليوم القرآني (${
                        selectedInfo.committee?.name ||
                        selectedTeacher.assignedCommittee ||
                        'لجنة غير محددة'
                      })`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTeacher(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {mode === 'inside' && selectedInfo.recitingStudent && (
              <div className="p-3 rounded bg-success-container text-on-success-container font-label text-label-md">
                يُسمّع الآن للطالب: {selectedInfo.recitingStudent.name} (
                {(() => {
                  const sidMosque =
                    selectedInfo.recitingStudent.mosqueId ||
                    (selectedInfo.recitingStudent.halqaId
                      ? halqaById.get(selectedInfo.recitingStudent.halqaId)?.mosqueId
                      : undefined);
                  return (sidMosque && mosqueById.get(sidMosque)?.name) || 'مسجد بالمجمع';
                })()}
                )
              </div>
            )}

            <div className="flex flex-col gap-2">
              {mode === 'inside' ? (
                selectedInfo.qStudents.length === 0 ? (
                  <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant">
                    لا يوجد طلاب مخصصون لهذه اللجنة حالياً.
                  </div>
                ) : (
                  selectedInfo.qStudents.map((s) => {
                    const sMosqueId =
                      s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : undefined);
                    const sMosqueName =
                      (sMosqueId && mosqueById.get(sMosqueId)?.name) || 'مسجد بالمجمع';
                    const badgeClass =
                      (sMosqueId && mosqueBadgeMap.get(sMosqueId)) ||
                      'bg-info-container text-on-info-container';

                    return (
                      <div
                        key={s.id}
                        className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between gap-2"
                      >
                        <span className="font-medium">{s.name}</span>
                        <span className={`px-2.5 py-0.5 rounded-full ${badgeClass} text-label-md`}>
                          {sMosqueName}
                        </span>
                      </div>
                    );
                  })
                )
              ) : selectedInfo.origStudents.length === 0 ? (
                <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant">
                  لا يوجد طلاب مرتبطون بحلقة هذا المعلم الأصلية بعد.
                </div>
              ) : (
                selectedInfo.origStudents.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant font-medium flex items-center justify-between gap-2"
                  >
                    <span>{s.name}</span>
                    <span className="text-body-sm text-light-on-surface-variant">
                      {s.attendanceStatus}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
