import React, { useEffect, useMemo, useState } from 'react';
import {
  MADINAH_SURAHS,
  compareSurahAyah,
  estimateAyahPage,
  formatMushafAmount,
  getSurahMeta,
} from '../data/madinahMushafData';
import {
  excludeTeacherStudentNomination,
  submitTeacherStudentNomination,
} from '../services/platformService';
import { fetchExactAyahPage } from '../services/quranService';
import { UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';

interface TeacherNominationsProps {
  students: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const TeacherNominations: React.FC<TeacherNominationsProps> = ({
  students,
  onRefresh,
  onShowToast,
}) => {
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => students[0]?.id || '');
  const [startSurah, setStartSurah] = useState<number>(2); // البقرة
  const [startAyah, setStartAyah] = useState<number>(1);
  const [endSurah, setEndSurah] = useState<number>(2);
  const [endAyah, setEndAyah] = useState<number>(141);

  const [exactStartPage, setExactStartPage] = useState<number | null>(null);
  const [exactEndPage, setExactEndPage] = useState<number | null>(null);
  const [resolvingPages, setResolvingPages] = useState(false);

  const [busy, setBusy] = useState(false);
  const [rejectionModalStudent, setRejectionModalStudent] = useState<UserProfile | null>(null);

  useEffect(() => {
    if (!selectedStudentId && students.length > 0) {
      setSelectedStudentId(students[0].id);
    }
  }, [students, selectedStudentId]);

  // Preload student's existing range when selecting them
  const loadStudentRangeIntoForm = (stu: UserProfile) => {
    setSelectedStudentId(stu.id);
    let savedRange: {
      startSurah?: number;
      startAyah?: number;
      endSurah?: number;
      endAyah?: number;
    } | null = null;
    if (stu.planStartSurah && stu.planEndSurah) {
      savedRange = {
        startSurah: stu.planStartSurah,
        startAyah: stu.planStartAyah || 1,
        endSurah: stu.planEndSurah,
        endAyah: stu.planEndAyah || getSurahMeta(stu.planEndSurah).ayahCount,
      };
    } else {
      try {
        const raw = localStorage.getItem(`qd_plan_range_${stu.id}`);
        if (raw) savedRange = JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    if (savedRange?.startSurah && savedRange?.endSurah) {
      setStartSurah(savedRange.startSurah);
      setStartAyah(savedRange.startAyah || 1);
      setEndSurah(savedRange.endSurah);
      setEndAyah(savedRange.endAyah || getSurahMeta(savedRange.endSurah).ayahCount);
    }
  };

  const startMeta = useMemo(() => getSurahMeta(startSurah), [startSurah]);
  const endMeta = useMemo(() => getSurahMeta(endSurah), [endSurah]);

  const clampedStartAyah = Math.max(1, Math.min(startMeta.ayahCount, startAyah || 1));
  const clampedEndAyah = Math.max(1, Math.min(endMeta.ayahCount, endAyah || 1));

  const isOrderValid =
    compareSurahAyah(startSurah, clampedStartAyah, endSurah, clampedEndAyah) <= 0;

  // Resolve 100% exact printed Mushaf page numbers for the chosen start/end ayahs
  useEffect(() => {
    let active = true;
    setExactStartPage(null);
    setExactEndPage(null);

    if (!isOrderValid) return;

    const timer = window.setTimeout(async () => {
      setResolvingPages(true);
      const [p1, p2] = await Promise.all([
        fetchExactAyahPage(startSurah, clampedStartAyah),
        fetchExactAyahPage(endSurah, clampedEndAyah),
      ]);
      if (!active) return;
      setExactStartPage(p1);
      setExactEndPage(p2);
      setResolvingPages(false);
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [startSurah, clampedStartAyah, endSurah, clampedEndAyah, isOrderValid]);

  const startPage = exactStartPage ?? estimateAyahPage(startSurah, clampedStartAyah);
  const endPage = Math.max(
    startPage,
    exactEndPage ?? estimateAyahPage(endSurah, clampedEndAyah)
  );
  const pagesCount = isOrderValid ? Math.max(1, endPage - startPage + 1) : 0;
  const amountInfo = useMemo(
    () => formatMushafAmount(Math.max(1, pagesCount)),
    [pagesCount]
  );

  const surahOptions = useMemo(
    () =>
      MADINAH_SURAHS.map((s) => ({
        value: String(s.number),
        label: `${s.number}. ${s.name}`,
        subLabel: `${s.ayahCount} آية • ص ${s.startPage}`,
      })),
    []
  );

  const studentOptions = useMemo(
    () =>
      students.map((s) => ({
        value: s.id,
        label: s.name,
        subLabel: s.age ? `${s.age} سنة` : undefined,
      })),
    [students]
  );

  const handleSendNomination = async () => {
    if (!selectedStudentId) {
      onShowToast({ type: 'error', text: 'يرجى اختيار الطالب أولاً.' });
      return;
    }
    if (!isOrderValid) {
      onShowToast({
        type: 'error',
        text: 'يجب أن تكون سورة وآية النهاية بعد سورة وآية البداية.',
      });
      return;
    }

    setBusy(true);
    // Double-check exact pages before saving so DB always stores accurate values
    const [p1, p2] = await Promise.all([
      exactStartPage !== null
        ? Promise.resolve(exactStartPage)
        : fetchExactAyahPage(startSurah, clampedStartAyah),
      exactEndPage !== null
        ? Promise.resolve(exactEndPage)
        : fetchExactAyahPage(endSurah, clampedEndAyah),
    ]);
    const finalStartPage = p1 ?? startPage;
    const finalEndPage = Math.max(finalStartPage, p2 ?? endPage);
    const finalPages = Math.max(1, finalEndPage - finalStartPage + 1);
    const finalAmount = formatMushafAmount(finalPages);

    const rangeText =
      startSurah === endSurah
        ? `سورة ${startMeta.name} (${clampedStartAyah} إلى ${clampedEndAyah})`
        : `من ${startMeta.name} (${clampedStartAyah}) إلى ${endMeta.name} (${clampedEndAyah})`;
    const trackLabel = `${rangeText} — ${finalAmount.label}`;

    const res = await submitTeacherStudentNomination({
      studentId: selectedStudentId,
      trackLabel,
      planMode: finalAmount.planMode,
      startSurah,
      startAyah: clampedStartAyah,
      endSurah,
      endAyah: clampedEndAyah,
      startPage: finalStartPage,
      endPage: finalEndPage,
      pagesCount: finalPages,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    onShowToast({
      type: 'success',
      text: `تم إرسال ترشيح الطالب (${finalAmount.label} • ${finalPages} وجهاً) إلى المنسق التعليمي.`,
    });
    await onRefresh();
  };

  const handleExcludeStudent = async (studentId: string) => {
    setBusy(true);
    const res = await excludeTeacherStudentNomination(studentId);
    setBusy(false);
    setRejectionModalStudent(null);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'warning',
      text: 'تم تعيين الطالب كغير مرشح لهذا اليوم القرآني.',
    });
    await onRefresh();
  };

  const approvedStudents = useMemo(
    () =>
      students.filter(
        (s) => s.planApprovalStatus === 'approved' && s.tripApproved !== false
      ),
    [students]
  );
  const rejectedStudents = useMemo(
    () => students.filter((s) => s.planApprovalStatus === 'rejected'),
    [students]
  );
  const waitingStudents = useMemo(
    () => students.filter((s) => s.planApprovalStatus === 'pending'),
    [students]
  );
  const excludedStudents = useMemo(
    () =>
      students.filter(
        (s) =>
          s.planApprovalStatus === 'excluded' ||
          (s.planApprovalStatus === 'approved' && s.tripApproved === false)
      ),
    [students]
  );

  const applyPreset = (s1: number, a1: number, s2: number, a2: number) => {
    setStartSurah(s1);
    setStartAyah(a1);
    setEndSurah(s2);
    setEndAyah(a2);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Smart Mushaf Range Calculator */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-title-md text-light-on-surface">
              ترشيح طالب وتحديد مقدار التسميع
            </h2>
            <p className="text-body-sm text-light-on-surface-variant">
              اختر سورة وآية البداية والنهاية، ويُحسب عدد الأوجه بدقة المصحف تلقائياً (وما فوق 20 وجهاً يُحسب بالأجزاء والأوجه)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-label-sm">
            <button
              type="button"
              onClick={() => applyPreset(78, 1, 114, 6)}
              className="px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary"
            >
              جزء عمّ
            </button>
            <button
              type="button"
              onClick={() => applyPreset(67, 1, 77, 50)}
              className="px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary"
            >
              جزء تبارك
            </button>
            <button
              type="button"
              onClick={() => applyPreset(2, 1, 2, 141)}
              className="px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary"
            >
              الجزء الأول
            </button>
            <button
              type="button"
              onClick={() => applyPreset(2, 1, 2, 286)}
              className="px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary"
            >
              سورة البقرة
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الطالب *</span>
            <AppSelect
              value={selectedStudentId}
              onChange={(val) => {
                const found = students.find((s) => s.id === val);
                if (found) loadStudentRangeIntoForm(found);
                else setSelectedStudentId(val);
              }}
              options={studentOptions}
              searchable
              placeholder="اختر الطالب..."
              searchPlaceholder="ابحث باسم الطالب..."
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">سورة البداية</span>
            <AppSelect
              value={String(startSurah)}
              onChange={(val) => {
                const nextS = Number(val) || 1;
                setStartSurah(nextS);
                setStartAyah(1);
                if (nextS > endSurah) {
                  setEndSurah(nextS);
                  setEndAyah(getSurahMeta(nextS).ayahCount);
                }
              }}
              options={surahOptions}
              searchable
              searchPlaceholder="ابحث باسم السورة..."
            />
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              من آية <span className="text-light-on-surface-variant">(1–{startMeta.ayahCount})</span>
            </span>
            <input
              type="number"
              min={1}
              max={startMeta.ayahCount}
              value={startAyah}
              onChange={(e) => setStartAyah(Math.max(1, Number(e.target.value) || 1))}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">سورة النهاية</span>
            <AppSelect
              value={String(endSurah)}
              onChange={(val) => {
                const nextE = Number(val) || 1;
                setEndSurah(nextE);
                setEndAyah(getSurahMeta(nextE).ayahCount);
              }}
              options={surahOptions}
              searchable
              searchPlaceholder="ابحث باسم السورة..."
            />
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              إلى آية <span className="text-light-on-surface-variant">(1–{endMeta.ayahCount})</span>
            </span>
            <input
              type="number"
              min={1}
              max={endMeta.ayahCount}
              value={endAyah}
              onChange={(e) => setEndAyah(Math.max(1, Number(e.target.value) || 1))}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-light-outline-variant">
          {isOrderValid ? (
            <div className="px-3.5 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md flex flex-wrap items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">auto_stories</span>
              <span>
                من صفحة <strong className="font-mono">{startPage}</strong> إلى{' '}
                <strong className="font-mono">{endPage}</strong> • المقدار:{' '}
                <strong>{amountInfo.label}</strong>{' '}
                <span className="opacity-80">({pagesCount} وجهاً)</span>
              </span>
              {resolvingPages && (
                <span className="text-[11px] opacity-75">• جارٍ مطابقة الصفحة بدقة...</span>
              )}
            </div>
          ) : (
            <div className="px-3.5 py-2 rounded-sm bg-light-error-container text-light-on-error-container font-label text-label-md">
              يرجى التأكد أن موضع النهاية يأتي بعد موضع البداية.
            </div>
          )}

          <button
            type="button"
            disabled={busy || !selectedStudentId || !isOrderValid}
            onClick={handleSendNomination}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">send</span>
            <span>{busy ? 'جارٍ الإرسال...' : 'أرسل للمنسق التعليمي'}</span>
          </button>
        </div>
      </section>

      {/* Main Nominations Status List (Approved + Rejected + Excluded) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-headline text-title-md text-light-on-surface">
            حالة طلاب الحلقة ({students.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-label-sm font-label">
            <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container">
              موافقة: {approvedStudents.length}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container">
              انتظار: {waitingStudents.length}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-light-error-container text-light-on-error-container">
              مرفوض: {rejectedStudents.length}
            </span>
          </div>
        </div>

        <div className="divide-y divide-light-outline-variant">
          {rejectedStudents.map((stu) => (
            <div
              key={stu.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3 bg-light-error-container/15"
            >
              <div className="min-w-0">
                <strong className="font-title text-body-md font-semibold text-light-on-surface block">
                  {stu.name}
                </strong>
                <span className="text-body-sm text-light-on-surface-variant block">
                  {stu.track || 'خطة بانتظار التعديل'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRejectionModalStudent(stu)}
                className="px-3 py-1.5 rounded-full bg-light-error/10 text-light-error font-label text-label-md underline hover:bg-light-error/20"
              >
                رفض وطلب إعادة الخطة — اضغط للتفاصيل
              </button>
            </div>
          ))}

          {approvedStudents.map((stu) => (
            <div
              key={stu.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <strong className="font-title text-body-md font-semibold text-light-on-surface block">
                  {stu.name}
                </strong>
                <span className="text-body-sm text-light-on-surface-variant block">
                  {stu.track || 'لم يُحدد مقدار بعد'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => loadStudentRangeIntoForm(stu)}
                  className="text-label-sm font-label text-light-primary hover:underline"
                >
                  تعديل
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExcludeStudent(stu.id)}
                  className="text-label-sm font-label text-light-on-surface-variant hover:text-light-error"
                >
                  عدم ترشيح
                </button>
                <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                  تمت الموافقة
                </span>
              </div>
            </div>
          ))}

          {excludedStudents.map((stu) => (
            <div
              key={stu.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-high/70 text-light-on-surface-variant"
            >
              <div className="min-w-0">
                <strong className="font-title text-body-md font-semibold block">
                  {stu.name}
                </strong>
                <span className="text-body-sm block">لم يُرشّح لهذا اليوم القرآني</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    loadStudentRangeIntoForm(stu);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="text-label-sm font-label text-light-primary hover:underline"
                >
                  إعادة الترشيح
                </button>
                <span className="px-3 py-1 rounded-full bg-light-surface-container-highest text-light-on-surface-variant font-label text-label-md">
                  غير مرشح
                </span>
              </div>
            </div>
          ))}

          {students.length === 0 && (
            <div className="p-8 text-center text-body-md text-light-on-surface-variant">
              لا يوجد طلاب في حلقتك لترشيحهم.
            </div>
          )}
        </div>
      </section>

      {/* Dedicated Waiting List below students */}
      {waitingStudents.length > 0 && (
        <section className="bg-light-surface-container-lowest/95 border border-warning/35 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 bg-warning-container/40 border-b border-warning/25 flex items-center justify-between">
            <h3 className="font-headline text-title-md text-on-warning-container flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">hourglass_top</span>
              <span>قائمة الانتظار (بانتظار موافقة المنسق التعليمي — {waitingStudents.length})</span>
            </h3>
          </div>
          <div className="divide-y divide-light-outline-variant">
            {waitingStudents.map((stu) => (
              <div
                key={stu.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <strong className="font-title text-body-md font-semibold text-light-on-surface block">
                    {stu.name}
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant block">
                    {stu.track || '—'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      loadStudentRangeIntoForm(stu);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="text-label-sm font-label text-light-primary hover:underline"
                  >
                    تعديل الخطة
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleExcludeStudent(stu.id)}
                    className="text-label-sm font-label text-light-on-surface-variant hover:text-light-error"
                  >
                    عدم ترشيح
                  </button>
                  <span className="px-3 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-label-md">
                    في قائمة الانتظار
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Coordinator Rejection Note Modal */}
      <ModalShell
        open={rejectionModalStudent !== null}
        onClose={() => setRejectionModalStudent(null)}
        title="ملاحظة المنسق التعليمي على الخطة"
        subtitle={rejectionModalStudent?.name}
        maxWidthClass="max-w-md"
      >
        {rejectionModalStudent && (
          <div className="flex flex-col gap-4">
            <div className="p-3.5 rounded-sm bg-light-error-container/40 border border-light-error/25 text-body-md text-light-on-surface">
              {rejectionModalStudent.planRejectionNote?.trim()
                ? rejectionModalStudent.planRejectionNote
                : 'طلب المنسق التعليمي إعادة اختيار مقدار التسميع دون ملاحظات إضافية.'}
            </div>
            <p className="text-body-sm text-light-on-surface-variant">
              الخطة السابقة: <strong>{rejectionModalStudent.track || '—'}</strong>
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-light-outline-variant">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleExcludeStudent(rejectionModalStudent.id)}
                className="px-4 py-2 rounded-sm bg-light-surface-container-high text-light-on-surface-variant font-label text-label-md hover:opacity-90"
              >
                عدم ترشيح
              </button>
              <button
                type="button"
                onClick={() => {
                  loadStudentRangeIntoForm(rejectionModalStudent);
                  setRejectionModalStudent(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                تعديل الخطة وإعادة الإرسال
              </button>
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
};
