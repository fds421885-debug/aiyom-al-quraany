import React, { useMemo } from 'react';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';

interface EduCoordDashboardProps {
  mosque: MosqueRecord;
  mosqueHalaqat: HalqaRecord[];
  mosqueUsers: UserProfile[];
}

const RING_CIRCUMFERENCE = 2 * Math.PI * 46; // ~289

export const EduCoordDashboard: React.FC<EduCoordDashboardProps> = ({
  mosque,
  mosqueHalaqat,
  mosqueUsers,
}) => {
  const students = useMemo(
    () => mosqueUsers.filter((u) => u.role === 'student'),
    [mosqueUsers]
  );
  const presentStudents = useMemo(
    () => students.filter((s) => s.attendanceStatus === 'حاضر'),
    [students]
  );
  const testedStudents = useMemo(
    () => students.filter((s) => s.hasTested || s.recitationStatus === 'سمّع كاملاً'),
    [students]
  );

  const teachers = useMemo(
    () => mosqueUsers.filter((u) => u.role === 'teacher'),
    [mosqueUsers]
  );
  const presentTeachers = useMemo(
    () => teachers.filter((t) => t.attendanceStatus === 'حاضر'),
    [teachers]
  );

  const coordinators = useMemo(
    () =>
      mosqueUsers.filter(
        (u) => u.role === 'edu_coordinator' || u.role === 'coordinator'
      ),
    [mosqueUsers]
  );
  const presentCoords = useMemo(
    () => coordinators.filter((c) => c.attendanceStatus === 'حاضر'),
    [coordinators]
  );

  const attendancePct =
    students.length > 0 ? Math.round((presentStudents.length / students.length) * 100) : 0;
  const testedBase = presentStudents.length > 0 ? presentStudents.length : students.length;
  const testedPct =
    testedBase > 0 ? Math.round((testedStudents.length / testedBase) * 100) : 0;

  const halqaNameById = useMemo(
    () => new Map(mosqueHalaqat.map((h) => [h.id, h.name])),
    [mosqueHalaqat]
  );

  const topStudents = useMemo(() => {
    return students
      .filter((s) => typeof s.examScore === 'number' && Number.isFinite(s.examScore))
      .slice()
      .sort((a, b) => (b.examScore || 0) - (a.examScore || 0))
      .slice(0, 10);
  }, [students]);

  return (
    <div className="flex flex-col gap-6">
      {/* 3 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <LiveUpdatePulse
          watch={`${presentStudents.length}-${students.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-4"
        >
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md text-light-on-surface-variant">
              طلاب مسجدي الحاضرون
            </span>
            <strong className="font-display text-display-lg-mobile sm:text-display-lg text-light-primary tabular-nums">
              <LiveAnimatedNumber value={presentStudents.length} />{' '}
              <span className="text-body-md font-normal text-light-on-surface-variant">
                / <LiveAnimatedNumber value={students.length} />
              </span>
            </strong>
          </div>
          <span className="w-12 h-12 rounded-md bg-info-container text-on-info-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]">school</span>
          </span>
        </LiveUpdatePulse>

        <LiveUpdatePulse
          watch={`${presentTeachers.length}-${teachers.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-4"
        >
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md text-light-on-surface-variant">
              معلمو مسجدي الحاضرون
            </span>
            <strong className="font-display text-display-lg-mobile sm:text-display-lg text-light-primary tabular-nums">
              <LiveAnimatedNumber value={presentTeachers.length} />{' '}
              <span className="text-body-md font-normal text-light-on-surface-variant">
                / <LiveAnimatedNumber value={teachers.length} />
              </span>
            </strong>
          </div>
          <span className="w-12 h-12 rounded-md bg-success-container text-on-success-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]">cast_for_education</span>
          </span>
        </LiveUpdatePulse>

        <LiveUpdatePulse
          watch={`${presentCoords.length}-${coordinators.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-4"
        >
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md text-light-on-surface-variant">
              منسقو مسجدي الحاضرون
            </span>
            <strong className="font-display text-display-lg-mobile sm:text-display-lg text-light-primary tabular-nums">
              <LiveAnimatedNumber value={presentCoords.length} />{' '}
              <span className="text-body-md font-normal text-light-on-surface-variant">
                / <LiveAnimatedNumber value={coordinators.length} />
              </span>
            </strong>
          </div>
          <span className="w-12 h-12 rounded-md bg-warning-container text-on-warning-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]">supervisor_account</span>
          </span>
        </LiveUpdatePulse>
      </section>

      {/* 2 Donut Rings */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <LiveUpdatePulse
          watch={`${presentStudents.length}-${students.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-3.5 sm:gap-5"
        >
          <div className="flex flex-col gap-1.5 min-w-0">
            <h2 className="font-headline text-title-md text-light-on-surface">
              نسبة حضور طلاب مسجدي
            </h2>
            <p className="text-body-md text-light-on-surface-variant">
              <LiveAnimatedNumber value={presentStudents.length} className="font-mono" /> طالباً من أصل{' '}
              <LiveAnimatedNumber value={students.length} className="font-mono" />
            </p>
          </div>
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="w-24 h-24 sm:w-28 sm:h-28 -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r="46" fill="none" stroke="#E1E3E3" strokeWidth="14" />
              <circle
                cx="60"
                cy="60"
                r="46"
                fill="none"
                stroke="#004352"
                strokeWidth="14"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={
                  RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * Math.min(100, attendancePct)) / 100
                }
                strokeLinecap="round"
                className="transition-all duration-700 ease-out"
              />
            </svg>
            <span className="absolute font-headline text-title-md text-light-primary tabular-nums">
              <LiveAnimatedNumber value={attendancePct} suffix="%" />
            </span>
          </div>
        </LiveUpdatePulse>

        <LiveUpdatePulse
          watch={`${testedStudents.length}-${testedBase}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-3.5 sm:gap-5"
        >
          <div className="flex flex-col gap-1.5 min-w-0">
            <h2 className="font-headline text-title-md text-light-on-surface">
              نسبة المختبرين من مسجدي
            </h2>
            <p className="text-body-md text-light-on-surface-variant">
              <LiveAnimatedNumber value={testedStudents.length} className="font-mono" /> طالباً أتموا الاختبار
            </p>
          </div>
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="w-24 h-24 sm:w-28 sm:h-28 -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r="46" fill="none" stroke="#E1E3E3" strokeWidth="14" />
              <circle
                cx="60"
                cy="60"
                r="46"
                fill="none"
                stroke="#136F4A"
                strokeWidth="14"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={
                  RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * Math.min(100, testedPct)) / 100
                }
                strokeLinecap="round"
                className="transition-all duration-700 ease-out"
              />
            </svg>
            <span className="absolute font-headline text-title-md text-success tabular-nums">
              <LiveAnimatedNumber value={testedPct} suffix="%" />
            </span>
          </div>
        </LiveUpdatePulse>
      </section>

      {/* Top Students Table */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-light-outline-variant flex items-center justify-between gap-2">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            أعلى طلاب مسجدي تحقيقاً للدرجات
          </h2>
          <span className="font-label text-label-md text-light-primary">
            {mosque.branchName || mosque.name}
          </span>
        </div>
        {topStudents.length === 0 ? (
          <div className="p-8 text-center text-body-md text-light-on-surface-variant">
            لم تُعتمد درجات اختبار لطلاب {mosque.name} بعد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                <tr>
                  <th className="px-4 py-3 font-medium">الطالب</th>
                  <th className="px-4 py-3 font-medium">العمر</th>
                  <th className="px-4 py-3 font-medium">الحلقة</th>
                  <th className="px-4 py-3 font-medium">الدرجة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant text-body-md">
                {topStudents.map((s) => (
                  <tr key={s.id} className="hover:bg-light-surface-container-low/50">
                    <td className="px-4 py-3 font-medium text-light-on-surface">{s.name}</td>
                    <td className="px-4 py-3 font-mono text-body-sm text-light-on-surface-variant tabular-nums">
                      {s.age ? `${s.age} سنة` : '—'}
                    </td>
                    <td className="px-4 py-3 text-light-on-surface-variant">
                      {(s.halqaId && halqaNameById.get(s.halqaId)) || s.halqaName || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-success font-semibold tabular-nums">
                      <LiveAnimatedNumber value={Number(s.examScore)} decimals={1} suffix="%" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
