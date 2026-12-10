import React, { useMemo } from 'react';
import { MosqueRecord, QuranCommitteeRecord, UserProfile, UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';

interface ComplexDashboardProps {
  complexId: string;
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const CIRCUMFERENCE = 289; // 2 * pi * 46

export const ComplexDashboard: React.FC<ComplexDashboardProps> = ({
  mosques,
  committees,
  users,
}) => {
  const mosqueMap = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);

  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);
  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const staff = useMemo(() => {
    const staffRoles = new Set<UserRole>([
      'edu_supervisor',
      'admin_supervisor',
      'edu_coordinator',
      'admin_staff',
      'supervisor',
      'coordinator',
    ]);
    return users.filter((u) => staffRoles.has(u.role));
  }, [users]);

  const presentStudents = useMemo(
    () => students.filter((s) => s.attendanceStatus === 'حاضر'),
    [students]
  );
  const presentTeachers = useMemo(
    () => teachers.filter((t) => t.attendanceStatus === 'حاضر'),
    [teachers]
  );
  const presentStaff = useMemo(
    () => staff.filter((s) => s.attendanceStatus === 'حاضر'),
    [staff]
  );

  const testedCount = useMemo(
    () => presentStudents.filter((s) => s.hasTested).length,
    [presentStudents]
  );

  const attPct = students.length > 0 ? Math.round((presentStudents.length / students.length) * 100) : 0;
  const attPctExact =
    students.length > 0 ? ((presentStudents.length / students.length) * 100).toFixed(1) : '0';
  const absentPctExact = students.length > 0 ? (100 - Number(attPctExact)).toFixed(1) : '0';

  const testedPct =
    presentStudents.length > 0 ? Math.round((testedCount / presentStudents.length) * 100) : 0;
  const waitingPct = presentStudents.length > 0 ? 100 - testedPct : 0;

  const attOffset = CIRCUMFERENCE - (CIRCUMFERENCE * attPct) / 100;
  const testedOffset = CIRCUMFERENCE - (CIRCUMFERENCE * testedPct) / 100;

  const topStudents = useMemo(() => {
    return students
      .filter((s) => s.examScore !== null && s.examScore !== undefined)
      .sort((a, b) => (b.examScore ?? 0) - (a.examScore ?? 0))
      .slice(0, 5);
  }, [students]);

  return (
    <div className="flex flex-col gap-6">
      {/* Live Attendance KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <LiveUpdatePulse
          watch={`${presentStudents.length}-${students.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-4 transition-shadow"
        >
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md text-light-on-surface-variant">
              الطلاب الحاضرون حالياً
            </span>
            <strong className="font-display text-display-lg-mobile sm:text-display-lg text-light-primary tabular-nums">
              <LiveAnimatedNumber value={presentStudents.length} />{' '}
              <span className="text-body-md font-normal text-light-on-surface-variant">
                / <LiveAnimatedNumber value={students.length} />
              </span>
            </strong>
            <span className="text-body-sm text-success">حضور ميداني موثق</span>
          </div>
          <span className="w-12 h-12 rounded-md bg-info-container text-on-info-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              school
            </span>
          </span>
        </LiveUpdatePulse>

        <LiveUpdatePulse
          watch={`${presentTeachers.length}-${teachers.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-4 transition-shadow"
        >
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md text-light-on-surface-variant">
              المعلمون الحاضرون حالياً
            </span>
            <strong className="font-display text-display-lg-mobile sm:text-display-lg text-light-primary tabular-nums">
              <LiveAnimatedNumber value={presentTeachers.length} />{' '}
              <span className="text-body-md font-normal text-light-on-surface-variant">
                / <LiveAnimatedNumber value={teachers.length} />
              </span>
            </strong>
            <span className="text-body-sm text-success">مباشرون في اللجان</span>
          </div>
          <span className="w-12 h-12 rounded-md bg-success-container text-on-success-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              cast_for_education
            </span>
          </span>
        </LiveUpdatePulse>

        <LiveUpdatePulse
          watch={`${presentStaff.length}-${staff.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-4 transition-shadow"
        >
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md text-light-on-surface-variant">
              المشرفون والمنسقون الحاضرون
            </span>
            <strong className="font-display text-display-lg-mobile sm:text-display-lg text-light-primary tabular-nums">
              <LiveAnimatedNumber value={presentStaff.length} />{' '}
              <span className="text-body-md font-normal text-light-on-surface-variant">
                / <LiveAnimatedNumber value={staff.length} />
              </span>
            </strong>
            <span className="text-body-sm text-light-on-surface-variant">إشراف تعليمي وإداري</span>
          </div>
          <span className="w-12 h-12 rounded-md bg-warning-container text-on-warning-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              supervisor_account
            </span>
          </span>
        </LiveUpdatePulse>
      </section>

      {/* Two Circular Donut Charts */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Attendance Donut */}
        <LiveUpdatePulse
          watch={`${presentStudents.length}-${students.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-3.5 sm:gap-5"
        >
          <div className="flex flex-col gap-2 min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              نسبة الطلاب الذين حضروا
            </h2>
            <p className="text-body-md text-light-on-surface-variant">
              <LiveAnimatedNumber value={presentStudents.length} className="font-mono" /> طالباً حاضراً
              من أصل <LiveAnimatedNumber value={students.length} className="font-mono" /> مسجلين في
              المجمع
            </p>
            <div className="flex flex-wrap gap-3 text-body-sm pt-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-light-primary" />
                حاضر ({attPctExact}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-light-surface-container-highest" />
                غائب ({absentPctExact}%)
              </span>
            </div>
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
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={attOffset}
                strokeLinecap="round"
                className="transition-all duration-700 ease-out"
              />
            </svg>
            <span className="absolute font-headline text-title-md text-light-primary tabular-nums">
              <LiveAnimatedNumber value={attPct} suffix="%" />
            </span>
          </div>
        </LiveUpdatePulse>

        {/* Tested Donut */}
        <LiveUpdatePulse
          watch={`${testedCount}-${presentStudents.length}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-3.5 sm:gap-5"
        >
          <div className="flex flex-col gap-2 min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              نسبة الطلاب الذين اختبروا إلى الآن
            </h2>
            <p className="text-body-md text-light-on-surface-variant">
              <LiveAnimatedNumber value={testedCount} className="font-mono" /> طالباً أتموا الاختبار
              من أصل <LiveAnimatedNumber value={presentStudents.length} className="font-mono" /> حاضراً
            </p>
            <div className="flex flex-wrap gap-3 text-body-sm pt-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-success" />
                اختبر ({testedPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-light-surface-container-highest" />
                قيد الانتظار ({waitingPct}%)
              </span>
            </div>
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
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={testedOffset}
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

      {/* Two Tables: Top Scoring Students & Available Committees */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Scoring Students */}
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-light-outline-variant flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              الطلاب الأعلى تحقيقاً للدرجات
            </h2>
            <span className="font-label text-label-md text-light-primary">أعلى 5 طلاب</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                <tr>
                  <th className="px-4 py-3 font-medium">الطالب</th>
                  <th className="px-4 py-3 font-medium">المسجد</th>
                  <th className="px-4 py-3 font-medium">المسار</th>
                  <th className="px-4 py-3 font-medium">الدرجة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant text-body-md">
                {topStudents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-light-on-surface-variant">
                      لم تُرصد درجات اختبارات لطلاب هذا المجمع بعد.
                    </td>
                  </tr>
                ) : (
                  topStudents.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-medium">{s.name}</td>
                      <td className="px-4 py-3 text-light-on-surface-variant">
                        {(s.mosqueId && mosqueMap.get(s.mosqueId)) || s.halqaName || '—'}
                      </td>
                      <td className="px-4 py-3">{s.track || '—'}</td>
                      <td className="px-4 py-3 font-mono tabular-nums font-semibold text-success">
                        <LiveAnimatedNumber value={s.examScore ?? 0} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Available Committees & Sheikhs */}
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              اللجان المتوفرة حالياً والمشايخ
            </h2>
            <div className="flex items-center gap-3">
              <span className="font-label text-label-md text-light-primary tabular-nums">
                <LiveAnimatedNumber value={committees.length} /> لجان
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                <tr>
                  <th className="px-4 py-3 font-medium">اللجنة</th>
                  <th className="px-4 py-3 font-medium">المشايخ في اللجنة</th>
                  <th className="px-4 py-3 font-medium">المقر</th>
                  <th className="px-4 py-3 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant text-body-md">
                {committees.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-light-on-surface-variant">
                      لا توجد لجان مكونة لليوم القرآني بعد.
                    </td>
                  </tr>
                ) : (
                  committees.map((c) => {
                    const cStudents = students.filter(
                      (s) => s.quranCommitteeId === c.id && !s.returnedAt
                    );
                    const hasPending =
                      Boolean(c.currentlyRecitingStudentId) ||
                      cStudents.some(
                        (s) => !s.hasTested && s.committeeTransferStatus !== 'returning'
                      );
                    const isClosed = c.supervisorDecision === 'closed';
                    const isFinished =
                      !isClosed &&
                      !hasPending &&
                      ((c.testedCount || 0) > 0 || cStudents.some((s) => s.hasTested));
                    const statusLabel = isClosed
                      ? 'مغلقة'
                      : isFinished
                      ? 'منتهية'
                      : c.status;

                    return (
                      <tr key={c.id}>
                        <td className="px-4 py-3 font-medium">{c.name}</td>
                        <td className="px-4 py-3 text-light-on-surface-variant">
                          {c.sheikhNames || '—'}
                        </td>
                        <td className="px-4 py-3">
                          {(c.mosqueId && mosqueMap.get(c.mosqueId)) || 'مقر المجمع الرئيسي'}
                        </td>
                        <td className="px-4 py-3">
                          <LiveUpdatePulse as="span" watch={statusLabel} className="inline-block rounded-full">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-label-md inline-block ${
                                isClosed
                                  ? 'bg-light-surface-container-high text-light-on-surface-variant'
                                  : isFinished
                                  ? 'bg-success text-white'
                                  : c.status === 'تسميع جارٍ'
                                  ? 'bg-info-container text-on-info-container'
                                  : c.status === 'متوقفة'
                                  ? 'bg-light-error/10 text-light-error'
                                  : 'bg-success-container text-on-success-container'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </LiveUpdatePulse>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
