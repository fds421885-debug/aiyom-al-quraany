import React, { useMemo, useState } from 'react';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  UserProfile,
} from '../types';
import { LiveAnimatedNumber } from './LiveAnimatedNumber';
import { ModalShell } from './ModalShell';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';

interface ComplexAllDaysSummaryProps {
  archives: QuranDayArchiveRecord[];
  currentSchedule: QuranDayScheduleRecord | null;
  currentMosques: MosqueRecord[];
  currentHalaqat: HalqaRecord[];
  currentCommittees: QuranCommitteeRecord[];
  currentUsers: UserProfile[];
  onBackToCurrent: () => void;
}

interface UnifiedDaySnapshot {
  id: string;
  dayNumber: number;
  title: string;
  startsAt: string;
  endsAt: string;
  isCurrent: boolean;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
}

interface StudentDayExamEntry {
  dayId: string;
  dayNumber: number;
  dayTitle: string;
  dateLabel: string;
  studentSnapshot: UserProfile;
  mosqueName: string;
  committeeName: string;
  score: number | null;
}

interface AggregatedStudentRow {
  key: string;
  name: string;
  nationalId: string;
  mosqueName: string;
  track: string;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  entries: StudentDayExamEntry[];
  testedEntries: StudentDayExamEntry[];
  finalScore: number | null;
}

const formatShortDate = (iso?: string): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(d);
  } catch {
    return iso.slice(0, 10);
  }
};

export const ComplexAllDaysSummary: React.FC<ComplexAllDaysSummaryProps> = ({
  archives,
  currentSchedule,
  currentMosques,
  currentHalaqat,
  currentCommittees,
  currentUsers,
  onBackToCurrent,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'tested'>('all');
  const [selectedStudent, setSelectedStudent] = useState<AggregatedStudentRow | null>(null);

  const days = useMemo<UnifiedDaySnapshot[]>(() => {
    const sortedArchives = [...archives].sort((a, b) => a.dayNumber - b.dayNumber);
    const list: UnifiedDaySnapshot[] = sortedArchives.map((a) => ({
      id: a.id,
      dayNumber: a.dayNumber,
      title: a.title,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      isCurrent: false,
      mosques: a.mosques || [],
      halaqat: a.halaqat || [],
      committees: a.committees || [],
      users: a.users || [],
    }));

    const scheduleAlreadyArchived =
      Boolean(currentSchedule) &&
      sortedArchives.some(
        (a) =>
          a.startsAt === currentSchedule!.startsAt && a.endsAt === currentSchedule!.endsAt
      );

    const currentHasActivity =
      currentUsers.some(
        (u) =>
          u.role === 'student' &&
          (u.hasTested ||
            u.examScore !== null ||
            u.attendanceStatus === 'حاضر' ||
            u.attendanceStatus === 'متأخر' ||
            Boolean(u.temporaryHalqaName))
      ) || currentCommittees.length > 0;

    if (!scheduleAlreadyArchived && (currentSchedule || currentHasActivity || list.length === 0)) {
      const nextNum =
        sortedArchives.length > 0
          ? Math.max(...sortedArchives.map((a) => a.dayNumber)) + 1
          : 1;
      list.push({
        id: '__current__',
        dayNumber: nextNum,
        title: currentSchedule ? 'اليوم القرآني الحالي / الأخير' : 'سجل اليوم الحالي',
        startsAt: currentSchedule?.startsAt || '',
        endsAt: currentSchedule?.endsAt || '',
        isCurrent: true,
        mosques: currentMosques,
        halaqat: currentHalaqat,
        committees: currentCommittees,
        users: currentUsers,
      });
    }

    return list;
  }, [archives, currentSchedule, currentMosques, currentHalaqat, currentCommittees, currentUsers]);

  const dayStats = useMemo(() => {
    return days.map((day) => {
      const students = day.users.filter((u) => u.role === 'student');
      const presentOnTime = students.filter((s) => s.attendanceStatus === 'حاضر').length;
      const lateCount = students.filter((s) => s.attendanceStatus === 'متأخر').length;
      const absentCount = students.filter((s) => s.attendanceStatus === 'غائب').length;
      const tested = students.filter(
        (s) => s.hasTested || (s.examScore !== null && s.examScore !== undefined)
      );
      const scores = tested
        .map((s) => s.examScore)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const avgScore =
        scores.length > 0
          ? Number((scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(1))
          : null;
      return {
        day,
        totalStudents: students.length,
        presentOnTime,
        lateCount,
        absentCount,
        testedCount: tested.length,
        avgScore,
      };
    });
  }, [days]);

  const aggregateSummary = useMemo(() => {
    let totalPresent = 0;
    let totalLate = 0;
    let totalAbsent = 0;
    let totalRecords = 0;
    let totalExams = 0;
    const allScores: number[] = [];

    for (const d of dayStats) {
      totalPresent += d.presentOnTime;
      totalLate += d.lateCount;
      totalAbsent += d.absentCount;
      totalRecords += d.totalStudents;
      totalExams += d.testedCount;
    }

    for (const day of days) {
      for (const u of day.users) {
        if (
          u.role === 'student' &&
          typeof u.examScore === 'number' &&
          Number.isFinite(u.examScore)
        ) {
          allScores.push(u.examScore);
        }
      }
    }

    const overallAvg =
      allScores.length > 0
        ? Number((allScores.reduce((s, v) => s + v, 0) / allScores.length).toFixed(1))
        : null;
    const arrivedPct =
      totalRecords > 0 ? Number((((totalPresent + totalLate) / totalRecords) * 100).toFixed(1)) : 0;
    const latePct =
      totalRecords > 0 ? Number(((totalLate / totalRecords) * 100).toFixed(1)) : 0;

    return {
      daysCount: days.length,
      totalPresent,
      totalLate,
      totalAbsent,
      totalRecords,
      totalExams,
      overallAvg,
      arrivedPct,
      latePct,
    };
  }, [dayStats, days]);

  const aggregatedStudents = useMemo<AggregatedStudentRow[]>(() => {
    const map = new Map<string, AggregatedStudentRow>();

    for (const day of days) {
      const mosqueById = new Map(day.mosques.map((m) => [m.id, m.name]));
      const committeeById = new Map(day.committees.map((c) => [c.id, c.name]));
      const dateLabel = formatShortDate(day.startsAt);

      for (const u of day.users) {
        if (u.role !== 'student') continue;
        const stableKey = u.nationalId ? `nid:${u.nationalId}` : `id:${u.id}`;
        const mName = (u.mosqueId && mosqueById.get(u.mosqueId)) || '—';
        const cName =
          (u.quranCommitteeId && committeeById.get(u.quranCommitteeId)) ||
          u.assignedCommittee ||
          '—';
        const score =
          typeof u.examScore === 'number' && Number.isFinite(u.examScore)
            ? Number(u.examScore.toFixed(1))
            : null;

        let row = map.get(stableKey);
        if (!row) {
          row = {
            key: stableKey,
            name: u.name,
            nationalId: u.nationalId || '',
            mosqueName: mName,
            track: u.track || '—',
            presentCount: 0,
            lateCount: 0,
            absentCount: 0,
            entries: [],
            testedEntries: [],
            finalScore: null,
          };
          map.set(stableKey, row);
        } else {
          row.name = u.name || row.name;
          if (mName !== '—') row.mosqueName = mName;
          if (u.track) row.track = u.track;
        }

        if (u.attendanceStatus === 'حاضر') row.presentCount += 1;
        else if (u.attendanceStatus === 'متأخر') row.lateCount += 1;
        else row.absentCount += 1;

        const entry: StudentDayExamEntry = {
          dayId: day.id,
          dayNumber: day.dayNumber,
          dayTitle: day.title,
          dateLabel,
          studentSnapshot: u,
          mosqueName: mName,
          committeeName: cName,
          score,
        };
        row.entries.push(entry);
        if (score !== null || u.hasTested || u.examQuestions.length > 0) {
          row.testedEntries.push(entry);
        }
      }
    }

    const result = Array.from(map.values()).map((row) => {
      const numericScores = row.testedEntries
        .map((e) => e.score)
        .filter((s): s is number => s !== null);
      const finalScore =
        numericScores.length > 0
          ? Number(
              (numericScores.reduce((sum, s) => sum + s, 0) / numericScores.length).toFixed(1)
            )
          : null;
      return { ...row, finalScore };
    });

    result.sort((a, b) => {
      if (a.finalScore !== null && b.finalScore !== null) return b.finalScore - a.finalScore;
      if (a.finalScore !== null) return -1;
      if (b.finalScore !== null) return 1;
      return a.name.localeCompare(b.name, 'ar');
    });

    return result;
  }, [days]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return aggregatedStudents.filter((row) => {
      if (filterMode === 'tested' && row.testedEntries.length === 0) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.nationalId.toLowerCase().includes(q) ||
        row.mosqueName.toLowerCase().includes(q)
      );
    });
  }, [aggregatedStudents, searchQuery, filterMode]);

  return (
    <div className="flex flex-col gap-6">
      {/* Header Summary Banner */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[22px] text-light-primary">
              analytics
            </span>
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              الإحصائية الشاملة لجميع الأيام القرآنية ({aggregateSummary.daysCount}{' '}
              {aggregateSummary.daysCount === 1 ? 'يوم' : 'أيام'})
            </h2>
          </div>
          <p className="text-body-sm text-light-on-surface-variant">
            استعراض تراكمي لنتائج الحضور والغياب والتأخر وجميع اختبارات كل طالب ونسبته النهائية عبر جميع الأيام القرآنية.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToCurrent}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">today</span>
          <span>العودة لبيانات آخر يوم</span>
        </button>
      </section>

      {/* Aggregate KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">
            إجمالي الأيام المرصودة
          </span>
          <strong className="font-display text-display-lg-mobile text-light-primary tabular-nums">
            <LiveAnimatedNumber value={aggregateSummary.daysCount} />
          </strong>
          <span className="text-body-sm text-light-on-surface-variant">
            {aggregatedStudents.length} طالب مسجل إجمالاً
          </span>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">
            معدل الحضور والتأخر
          </span>
          <strong className="font-display text-display-lg-mobile text-success tabular-nums">
            <LiveAnimatedNumber value={aggregateSummary.arrivedPct} decimals={1} suffix="%" />
          </strong>
          <span className="text-body-sm text-light-on-surface-variant tabular-nums">
            حاضر {aggregateSummary.totalPresent} · متأخر {aggregateSummary.totalLate} ({aggregateSummary.latePct}%) · غائب {aggregateSummary.totalAbsent}
          </span>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">
            إجمالي الاختبارات المنجزة
          </span>
          <strong className="font-display text-display-lg-mobile text-light-primary tabular-nums">
            <LiveAnimatedNumber value={aggregateSummary.totalExams} />
          </strong>
          <span className="text-body-sm text-light-on-surface-variant">
            عبر جميع الأيام واللجان
          </span>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">
            النسبة التراكمية العامة
          </span>
          <strong className="font-display text-display-lg-mobile text-success tabular-nums">
            {aggregateSummary.overallAvg !== null ? (
              <LiveAnimatedNumber value={aggregateSummary.overallAvg} decimals={1} suffix="%" />
            ) : (
              '—'
            )}
          </strong>
          <span className="text-body-sm text-light-on-surface-variant">
            متوسط جميع الدرجات المعتمدة
          </span>
        </div>
      </section>

      {/* Day-by-day summary cards */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-light-outline-variant flex items-center justify-between gap-2">
          <h3 className="font-headline text-headline-sm text-light-on-surface">
            ملخص كل يوم قرآني على حدة
          </h3>
          <span className="font-label text-label-md text-light-on-surface-variant tabular-nums">
            {dayStats.length} {dayStats.length === 1 ? 'يوم' : 'أيام'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">اليوم القرآني</th>
                <th className="px-4 py-3 font-medium">التاريخ</th>
                <th className="px-4 py-3 font-medium">حاضر</th>
                <th className="px-4 py-3 font-medium">متأخر</th>
                <th className="px-4 py-3 font-medium">غائب</th>
                <th className="px-4 py-3 font-medium">المختبرون</th>
                <th className="px-4 py-3 font-medium">متوسط الدرجة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {dayStats.map((d) => (
                <tr key={d.day.id} className="hover:bg-light-surface-container-low/40">
                  <td className="px-4 py-3 font-medium text-light-on-surface">
                    اليوم {d.day.dayNumber}: {d.day.title}
                  </td>
                  <td className="px-4 py-3 text-body-sm text-light-on-surface-variant">
                    {formatShortDate(d.day.startsAt)}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-success">
                    {d.presentOnTime}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-warning">
                    {d.lateCount}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-light-error">
                    {d.absentCount}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    {d.testedCount} / {d.totalStudents}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums font-semibold text-light-primary">
                    {d.avgScore !== null ? `${d.avgScore}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cumulative Per-Student Exams & Final Percentage */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
        <div className="px-4 sm:px-5 py-4 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              سجل الطلاب والاختبارات والنسبة النهائية عبر جميع الأيام
            </h3>
            <p className="text-body-sm text-light-on-surface-variant">
              اضغط على أي طالب لعرض كافة أسئلة الاختبار وتقييم المحكّمين في كل يوم قرآني.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم الطالب أو المسجد..."
              className="w-full sm:w-56 rounded-sm border border-light-outline-variant bg-light-surface-container-low px-3 py-2 text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary"
            />
            <button
              type="button"
              onClick={() => setFilterMode((m) => (m === 'all' ? 'tested' : 'all'))}
              className={`px-3 py-2 min-h-[38px] rounded-sm font-label text-label-sm border transition-colors ${
                filterMode === 'tested'
                  ? 'bg-light-primary text-light-on-primary border-light-primary'
                  : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface'
              }`}
            >
              {filterMode === 'tested' ? 'عرض المختبرين فقط ✓' : 'المختبرين فقط'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">الطالب</th>
                <th className="px-4 py-3 font-medium">الحضور / التأخر / الغياب</th>
                <th className="px-4 py-3 font-medium">الاختبارات والنسب حسب الأيام</th>
                <th className="px-4 py-3 font-medium">النسبة النهائية</th>
                <th className="px-4 py-3 font-medium">التفاصيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-light-on-surface-variant">
                    لا توجد بيانات طلاب مطابقة للبحث الحالي.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((row) => (
                  <tr
                    key={row.key}
                    onClick={() => setSelectedStudent(row)}
                    className="hover:bg-light-surface-container-low/50 cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <span className="font-medium text-light-on-surface block">{row.name}</span>
                      <span className="text-body-sm text-light-on-surface-variant">
                        {row.mosqueName} · {row.track}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-body-sm font-mono tabular-nums whitespace-nowrap">
                      <span className="text-success">ح {row.presentCount}</span>
                      <span className="text-light-on-surface-variant mx-1.5">·</span>
                      <span className="text-warning">ت {row.lateCount}</span>
                      <span className="text-light-on-surface-variant mx-1.5">·</span>
                      <span className="text-light-error">غ {row.absentCount}</span>
                    </td>
                    <td className="px-4 py-3">
                      {row.testedEntries.length === 0 ? (
                        <span className="text-body-sm text-light-on-surface-variant">
                          لم يختبر بعد
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {row.testedEntries.map((ent) => (
                            <span
                              key={ent.dayId}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-label-sm font-mono tabular-nums"
                            >
                              <span className="text-light-on-surface-variant font-sans">
                                ي{ent.dayNumber}:
                              </span>
                              <span className="font-semibold text-light-primary">
                                {ent.score !== null ? `${ent.score}%` : 'اختبر'}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums font-bold text-title-md">
                      {row.finalScore !== null ? (
                        <span
                          className={
                            row.finalScore >= 75
                              ? 'text-success'
                              : row.finalScore >= 50
                              ? 'text-warning'
                              : 'text-light-error'
                          }
                        >
                          {row.finalScore}%
                        </span>
                      ) : (
                        <span className="text-light-on-surface-variant">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedStudent(row);
                        }}
                        className="px-3 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm text-light-primary hover:bg-light-surface-container-low"
                      >
                        عرض الاختبارات ({row.testedEntries.length})
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Full Student Cumulative Exam Modal */}
      <ModalShell
        open={selectedStudent !== null}
        onClose={() => setSelectedStudent(null)}
        maxWidthClass="max-w-3xl"
        title={selectedStudent ? `السجل التراكمي للطالب: ${selectedStudent.name}` : undefined}
        subtitle={
          selectedStudent
            ? `${selectedStudent.mosqueName} · ${selectedStudent.track} · النسبة النهائية: ${
                selectedStudent.finalScore !== null ? `${selectedStudent.finalScore}%` : 'لم تُرصد'
              }`
            : undefined
        }
        footer={
          <button
            type="button"
            onClick={() => setSelectedStudent(null)}
            className="px-4 py-2 min-h-[40px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
          >
            إغلاق
          </button>
        }
      >
        {selectedStudent && (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-label-sm text-light-on-surface-variant block">الحضور</span>
                <strong className="font-mono tabular-nums text-title-md text-success">
                  {selectedStudent.presentCount}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-label-sm text-light-on-surface-variant block">التأخر</span>
                <strong className="font-mono tabular-nums text-title-md text-warning">
                  {selectedStudent.lateCount}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-label-sm text-light-on-surface-variant block">الغياب</span>
                <strong className="font-mono tabular-nums text-title-md text-light-error">
                  {selectedStudent.absentCount}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-success-container/50 border border-success/25">
                <span className="text-label-sm text-on-success-container block">
                  النسبة النهائية
                </span>
                <strong className="font-mono tabular-nums text-title-md text-success">
                  {selectedStudent.finalScore !== null
                    ? `${selectedStudent.finalScore}%`
                    : '—'}
                </strong>
              </div>
            </div>

            {selectedStudent.entries.map((entry) => (
              <section
                key={entry.dayId}
                className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-4 flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant pb-2.5">
                  <div>
                    <h4 className="font-headline text-title-md text-light-on-surface">
                      اليوم {entry.dayNumber}: {entry.dayTitle}
                    </h4>
                    <span className="text-body-sm text-light-on-surface-variant">
                      {entry.dateLabel} · الحالة: {entry.studentSnapshot.attendanceStatus} · اللجنة:{' '}
                      {entry.committeeName}
                    </span>
                  </div>
                  <strong className="font-mono tabular-nums text-title-md text-light-primary">
                    {entry.score !== null ? `${entry.score}%` : 'بدون درجة'}
                  </strong>
                </div>

                {entry.studentSnapshot.examEvaluations.length > 0 ||
                entry.studentSnapshot.examQuestions.length > 0 ? (
                  <StudentEvaluationDetails student={entry.studentSnapshot} showEvaluatorNames={true} />
                ) : (
                  <p className="text-body-sm text-light-on-surface-variant">
                    لم تُسجل أسئلة أو تفاصيل تقييم لهذا الطالب في هذا اليوم.
                  </p>
                )}
              </section>
            ))}
          </div>
        )}
      </ModalShell>
    </div>
  );
};
