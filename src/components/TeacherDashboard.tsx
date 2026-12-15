import React, { useMemo } from 'react';
import { formatMushafAmount } from '../data/madinahMushafData';
import { parseJuzCount } from '../data/sahabaNames';
import { HalqaRecord, MosqueRecord, TeacherTab, UserProfile } from '../types';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';

interface TeacherDashboardProps {
  currentUser: UserProfile;
  mosque: MosqueRecord | null;
  originalHalqa: HalqaRecord | null;
  originalStudents: UserProfile[];
  dayStudents: UserProfile[];
  complexUsers?: UserProfile[];
  complexMosques?: MosqueRecord[];
  tempHalqaName: string;
  isInsideQuranDay: boolean;
  allDayStudentsFinished: boolean;
  distributionConfirmed: boolean;
  phaseInfo: QuranDayPhaseInfo;
  onNavigateTab: (tab: TeacherTab) => void;
}

function getStudentSortPages(stu: UserProfile): number {
  if (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0) {
    return stu.planPagesCount;
  }
  const j = parseJuzCount(stu.track);
  if (j > 0) return j * 20;
  return 20;
}

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  currentUser,
  mosque,
  originalHalqa,
  originalStudents,
  dayStudents,
  complexUsers,
  complexMosques,
  tempHalqaName,
  isInsideQuranDay,
  allDayStudentsFinished,
  distributionConfirmed,
  phaseInfo,
  onNavigateTab,
}) => {
  const approvedCount = useMemo(
    () =>
      originalStudents.filter(
        (s) => s.planApprovalStatus === 'approved' && s.tripApproved !== false
      ).length,
    [originalStudents]
  );

  const pendingCount = useMemo(
    () => originalStudents.filter((s) => s.planApprovalStatus === 'pending').length,
    [originalStudents]
  );

  const rejectedCount = useMemo(
    () => originalStudents.filter((s) => s.planApprovalStatus === 'rejected').length,
    [originalStudents]
  );

  const sortedDayStudents = useMemo(
    () =>
      [...dayStudents].sort((a, b) => getStudentSortPages(a) - getStudentSortPages(b)),
    [dayStudents]
  );

  if (!isInsideQuranDay) {
    return (
      <div className="flex flex-col gap-5">
        {allDayStudentsFinished && phaseInfo.phase === 'live' && (
          <section className="px-4 py-3.5 rounded-md bg-success-container text-on-success-container border border-success/30 flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[22px] shrink-0">task_alt</span>
            <span className="font-label text-label-md">
              بارك الله فيك! أنهيت جميع طلابك المسندين في اليوم القرآني، وعادت واجهتك للوضع العادي تلقائياً.
            </span>
          </section>
        )}

        {phaseInfo.phase === 'live' &&
          !allDayStudentsFinished &&
          currentUser.attendanceStatus === 'غائب' && (
            <section className="px-4 py-3.5 rounded-md bg-warning-container text-on-warning-container border border-warning/30 flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[22px] shrink-0">how_to_reg</span>
              <span className="font-label text-label-md">
                اليوم القرآني جارٍ الآن — ستتحول واجهتك تلقائياً إلى «داخل اليوم القرآني» فور تحضيرك من قِبل إداري المسجد.
              </span>
            </section>
          )}

        {rejectedCount > 0 && (
          <button
            type="button"
            onClick={() => onNavigateTab('nominations')}
            className="w-full text-right px-4 py-3 rounded-md bg-light-error-container/70 text-light-on-error-container border border-light-error/30 flex items-center justify-between gap-3 hover:opacity-95"
          >
            <span className="flex items-center gap-2 font-label text-label-md">
              <span className="material-symbols-outlined text-[20px]">assignment_return</span>
              <span>
                لديك {rejectedCount === 1 ? 'طالب واحد' : `${rejectedCount} طلاب`} طُلبت إعادة خطتهم من المنسق التعليمي — اضغط للمراجعة
              </span>
            </span>
            <span className="underline font-label text-label-md shrink-0">فتح المرشحون</span>
          </button>
        )}

        {/* KPI Cards matching TeacherDashboard.html */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <LiveUpdatePulse
            watch={originalStudents.length}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-3"
          >
            <div>
              <span className="text-body-sm text-light-on-surface-variant">
                عدد طلاب حلقتك بالكامل
              </span>
              <strong className="block font-display text-display-lg-mobile sm:text-display-lg text-light-primary mt-1 tabular-nums">
                <LiveAnimatedNumber value={originalStudents.length} />{' '}
                <span className="text-body-md font-label font-medium">
                  {originalStudents.length === 1 ? 'طالب' : 'طالباً'}
                </span>
              </strong>
            </div>
            <span className="w-12 h-12 rounded-md bg-info-container text-on-info-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined">school</span>
            </span>
          </LiveUpdatePulse>

          <LiveUpdatePulse
            watch={`${approvedCount}-${pendingCount}`}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-3"
          >
            <div>
              <span className="text-body-sm text-light-on-surface-variant">
                المرشحون المعتمدون
              </span>
              <strong className="block font-display text-display-lg-mobile sm:text-display-lg text-success mt-1 tabular-nums">
                <LiveAnimatedNumber value={approvedCount} />{' '}
                <span className="text-body-md font-label font-medium">
                  {approvedCount === 1 ? 'طالب' : 'طلاب'}
                </span>
              </strong>
              {pendingCount > 0 && (
                <span className="text-[11px] text-warning font-label">
                  +<LiveAnimatedNumber value={pendingCount} /> بانتظار موافقة المنسق
                </span>
              )}
            </div>
            <span className="w-12 h-12 rounded-md bg-success-container text-on-success-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined">how_to_reg</span>
            </span>
          </LiveUpdatePulse>

          <LiveUpdatePulse
            watch={phaseInfo.badgeText}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <span className="text-body-sm text-light-on-surface-variant">
                حالة اليوم القرآني
              </span>
              <strong className="block font-title text-title-md text-light-on-surface mt-1 leading-snug">
                {phaseInfo.badgeText}
              </strong>
              <span className="text-[11px] text-light-on-surface-variant block truncate mt-0.5">
                {mosque?.name || 'المسجد'} {originalHalqa ? `— ${originalHalqa.name}` : ''}
              </span>
            </div>
            <span className="w-12 h-12 rounded-md bg-warning-container text-on-warning-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined">schedule</span>
            </span>
          </LiveUpdatePulse>
        </section>

        {/* Quick Actions Card */}
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-title-md text-light-on-surface">
              مرحباً بك {currentUser.name} — ابدأ بإدارة طلابك أو ترشيحهم لليوم القرآني
            </h2>
            <p className="text-body-md text-light-on-surface-variant mt-1">
              يمكنك استعراض طلاب حلقتك وتعديلهم وإضافة طلاب جدد، أو ترشيح المشاركين مع تحديد السور والآيات بدقة المصحف.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('students')}
              className="px-4 py-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant font-label text-label-md hover:border-light-primary"
            >
              قسم الطلاب
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('nominations')}
              className="px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
            >
              قسم المرشحون
            </button>
          </div>
        </section>

        <HonorRollBoard
          users={complexUsers || originalStudents}
          mosques={complexMosques || (mosque ? [mosque] : [])}
          title="لوحة الشرف"
          subtitle="المراكز المتقدمة وفق سرعة التسميع والاختبار والدرجة المعتمدة"
          maxEntries={10}
          variant="compact"
          showEmptyState
        />
      </div>
    );
  }

  // ============================================================================
  // Inside Quran Day View
  // ============================================================================
  return (
    <div className="flex flex-col gap-5">
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-body-sm text-light-primary font-label">
            حلقتك في اليوم القرآني (توزيع تلقائي)
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface mt-1">
            {currentUser.name} —{' '}
            <span className="text-light-primary">
              {tempHalqaName ? `حلقة ${tempHalqaName}` : 'بانتظار تعيين حلقة الصحابة'}
            </span>
          </h2>
          <p className="text-body-sm text-light-on-surface-variant mt-1">
            {distributionConfirmed
              ? 'تم تأكيد التوزيع من المشرف التعليمي — يمكنك الآن الانتقال إلى تبويب «قراءة» وبدء التسميع من الأقل مقداراً للأكثر.'
              : 'اجمع الطلاب المسندين إليك اليوم واجلس معهم، وبمجرد أن يضغط المشرف التعليمي «تم التوزيع» سيظهر لك تبويب «قراءة» تلقائياً.'}
          </p>
        </div>

        {distributionConfirmed ? (
          <button
            type="button"
            onClick={() => onNavigateTab('recitation')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            <span className="material-symbols-outlined text-[18px]">menu_book</span>
            <span>فتح تبويب قراءة الآن</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-warning-container text-on-warning-container font-label text-label-md">
            <span className="material-symbols-outlined text-[18px] animate-spin">
              progress_activity
            </span>
            <span>بانتظار «تم التوزيع» من المشرف التعليمي</span>
          </span>
        )}
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-headline text-title-md text-light-on-surface">
              الطلاب المسندون إليك اليوم (<LiveAnimatedNumber value={sortedDayStudents.length} />)
            </h3>
            <span className="text-body-sm text-light-on-surface-variant">
              مرتبون تلقائياً من الأقل مقداراً إلى الأكثر مقداراً
            </span>
          </div>
          <LiveUpdatePulse as="span" watch={distributionConfirmed} className="inline-block rounded-full">
            <span
              className={`px-3 py-1 rounded-full font-label text-label-md inline-block ${
                distributionConfirmed
                  ? 'bg-success-container text-on-success-container'
                  : 'bg-warning-container text-on-warning-container'
              }`}
            >
              {distributionConfirmed ? 'تم التوزيع — قراءة متاح' : 'في انتظار التوزيع'}
            </span>
          </LiveUpdatePulse>
        </div>

        {sortedDayStudents.length === 0 ? (
          <div className="p-8 text-center text-body-md text-light-on-surface-variant">
            لم يُسند إليك طلاب بعد من التوزيع العادل. ستظهر أسماؤهم هنا لحظياً فور تشغيل التوزيع من المشرف التعليمي.
          </div>
        ) : (
          <div className="divide-y divide-light-outline-variant">
            {sortedDayStudents.map((stu, idx) => {
              const pages = stu.planPagesCount;
              const amountText = pages
                ? formatMushafAmount(pages).label
                : stu.track || 'غير محدد';
              const isReturning = stu.committeeTransferStatus === 'returning';
              const isTransferring = stu.committeeTransferStatus === 'transferring';
              const hasFailedRetry =
                !isReturning && !stu.hasTested && Boolean(stu.failedParts && stu.failedParts.length > 0);
              const isDone =
                !isReturning &&
                (stu.hasTested ||
                  stu.recitationStatus === 'سمّع كاملاً' ||
                  stu.committeeTransferStatus === 'arrived');

              return (
                <div
                  key={stu.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-light-surface-container-low/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-info-container text-on-info-container font-mono text-label-md flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-title text-body-md font-semibold text-light-on-surface truncate">
                        {stu.name}
                        {stu.age ? (
                          <span className="text-body-sm font-normal text-light-on-surface-variant mr-1.5">
                            (العمر: {stu.age})
                          </span>
                        ) : null}
                      </p>
                      <span className="text-body-sm text-light-on-surface-variant">
                        {hasFailedRetry && stu.failedParts
                          ? `عائد لمراجعة المتعثر فقط: ${stu.failedParts.join('، ')}`
                          : stu.recitationStopPage && stu.recitationStopAyah
                          ? `آخر وقوف محفوظ: ص ${stu.recitationStopPage} — آية ${stu.recitationStopAyah}`
                          : stu.track || amountText}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-primary">
                      {amountText}
                    </span>
                    <LiveUpdatePulse
                      as="span"
                      watch={`${isReturning}-${isTransferring}-${isDone}-${stu.lateDelivered}-${stu.hasTested}`}
                      className="inline-block rounded-full"
                    >
                      <span
                        className={`px-2.5 py-1 rounded-full font-label text-label-sm inline-block ${
                          isReturning
                            ? 'bg-warning-container text-on-warning-container animate-pulse'
                            : isTransferring
                            ? 'bg-info-container text-on-info-container'
                            : hasFailedRetry
                            ? 'bg-light-error-container text-light-on-error-container'
                            : isDone
                            ? 'bg-success-container text-on-success-container'
                            : stu.lateDelivered
                            ? 'bg-success-container/70 text-on-success-container'
                            : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        {isReturning
                          ? `جاري النقل إلى ${stu.assignedCommittee || 'حلقته'}`
                          : isTransferring
                          ? stu.recitationStatus === 'سمّع كاملاً'
                            ? `جاري النقل إلى لجنة ${stu.assignedCommittee || 'الاختبار'}`
                            : `قادم لتعويض ${stu.assignedCommittee || 'الحلقة'}`
                          : hasFailedRetry
                          ? 'عائد للمراجعة — قيد الدور'
                          : isDone
                          ? stu.hasTested
                            ? 'أتم الاختبار'
                            : `وصل إلى لجنة ${stu.assignedCommittee || 'الاختبار'}`
                          : stu.lateDelivered
                          ? 'واصل للحلقة'
                          : 'في الطريق للحلقة'}
                      </span>
                    </LiveUpdatePulse>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <HonorRollBoard
        users={complexUsers || dayStudents}
        mosques={complexMosques || (mosque ? [mosque] : [])}
        title="لوحة الشرف المباشرة"
        subtitle="يتحدث الترتيب لحظياً فور انتهاء الطلاب من التسميع والاختبار"
        maxEntries={10}
        variant="compact"
        showEmptyState
      />
    </div>
  );
};
