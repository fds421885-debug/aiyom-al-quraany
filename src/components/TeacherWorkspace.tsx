import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  fetchComplexUsersOnly,
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  QuranDayScheduleRecord,
  TeacherTab,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { TeacherDashboard } from './TeacherDashboard';
import { TeacherLayout } from './TeacherLayout';
import { TeacherNominations } from './TeacherNominations';
import { TeacherRecitation } from './TeacherRecitation';
import { TeacherStudents } from './TeacherStudents';

interface TeacherWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const TeacherWorkspace: React.FC<TeacherWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<TeacherTab>('home');
  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [addStudentModalOpen, setAddStudentModalOpen] = useState(false);

  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { setNowMs, phaseInfo } = useLiveQuranDayClock({
    schedule,
    triggerSync,
    completeSync,
  });

  const loadWorkspace = useCallback(async () => {
    const resolved = await resolveManagerComplex(currentUser);
    if (resolved.error) {
      setLoading(false);
      setToast({ type: 'error', text: resolved.error });
      return;
    }

    const targetComplex = resolved.data;
    if (!targetComplex) {
      setComplex(null);
      setLoading(false);
      return;
    }

    const snap = await fetchComplexWorkspaceSnapshot(targetComplex.id);
    setLoading(false);
    if (snap.error) {
      setToast({ type: 'error', text: snap.error });
      return;
    }

    if (snap.data) {
      setComplex(snap.data.complex || targetComplex);
      setMosques(snap.data.mosques);
      setHalaqat(snap.data.halaqat);
      setUsers(snap.data.users);
      setSchedule(snap.data.schedule);
      setNowMs(Date.now());
    }
  }, [currentUser]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // Auto-dismiss toast after 4.5s
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useComplexRealtimeSync({
    complexId: complex?.id,
    currentUserId: currentUser.id,
    mode: 'teacher',
    setComplex,
    setMosques,
    setHalaqat,
    setUsers,
    setSchedule,
    triggerSync,
    completeSync,
  });

  const liveTeacher = useMemo(
    () => users.find((u) => u.id === currentUser.id) || currentUser,
    [users, currentUser]
  );

  const teacherMosque = useMemo(
    () => mosques.find((m) => m.id === liveTeacher.mosqueId) || mosques[0] || null,
    [mosques, liveTeacher.mosqueId]
  );

  const originalHalqa = useMemo(
    () =>
      halaqat.find((h) => h.teacherId === liveTeacher.id) ||
      halaqat.find((h) => liveTeacher.halqaId && h.id === liveTeacher.halqaId) ||
      null,
    [halaqat, liveTeacher.id, liveTeacher.halqaId]
  );

  const originalStudents = useMemo(() => {
    const allStudents = users.filter((u) => u.role === 'student');
    if (originalHalqa) {
      return allStudents.filter((s) => s.halqaId === originalHalqa.id);
    }
    if (liveTeacher.halqaId) {
      return allStudents.filter((s) => s.halqaId === liveTeacher.halqaId);
    }
    return [];
  }, [users, originalHalqa, liveTeacher.halqaId]);

  const dayStudents = useMemo(
    () =>
      users.filter(
        (u) =>
          u.role === 'student' &&
          !u.returnedAt &&
          (u.temporaryTeacherId === liveTeacher.id ||
            (!u.temporaryTeacherId &&
              Boolean(liveTeacher.temporaryHalqaName) &&
              u.temporaryHalqaName === liveTeacher.temporaryHalqaName))
      ),
    [users, liveTeacher.id, liveTeacher.temporaryHalqaName]
  );

  // Focus/visibility fallback sync so returning to the Teacher tab always reflects confirmed transfers
  useEffect(() => {
    const cid = complex?.id;
    if (!cid) return;
    const syncNow = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void fetchComplexUsersOnly(cid).then((res) => {
        if (res.data) setUsers(res.data);
      });
    };
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [complex?.id]);

  // Notify teacher immediately whenever a newly transferred or returned student is confirmed ready in their halqa
  const readyDayStudentIds = useMemo(
    () =>
      dayStudents
        .filter(
          (s) =>
            !s.hasTested &&
            s.recitationStatus !== 'سمّع كاملاً' &&
            s.committeeTransferStatus !== 'transferring' &&
            s.committeeTransferStatus !== 'returning' &&
            s.committeeTransferStatus !== 'arrived'
        )
        .map((s) => s.id),
    [dayStudents]
  );

  const prevReadyIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (loading) return;
    if (prevReadyIdsRef.current === null) {
      prevReadyIdsRef.current = new Set(readyDayStudentIds);
      return;
    }
    const prev = prevReadyIdsRef.current;
    const newlyReadyId = readyDayStudentIds.find((id) => !prev.has(id));
    if (newlyReadyId) {
      const stu = dayStudents.find((s) => s.id === newlyReadyId);
      if (stu) {
        setToast({
          type: 'success',
          text:
            stu.failedParts && stu.failedParts.length > 0
              ? `وصل الطالب «${stu.name}» عائداً من اللجنة لمراجعة الأجزاء المتعثرة وأصبح جاهزاً في قائمة التسميع.`
              : `تم تأكيد نقل الطالب «${stu.name}» إلى حلقتك وأصبح ظاهراً في قائمة التسميع.`,
        });
      }
    }
    prevReadyIdsRef.current = new Set(readyDayStudentIds);
  }, [loading, readyDayStudentIds, dayStudents]);

  const tempHalqaName = useMemo(() => {
    const first = dayStudents.find((s) => Boolean(s.temporaryHalqaName));
    return first?.temporaryHalqaName || liveTeacher.temporaryHalqaName || '';
  }, [dayStudents, liveTeacher.temporaryHalqaName]);

  const teacherAttended =
    liveTeacher.attendanceStatus === 'حاضر' || liveTeacher.attendanceStatus === 'متأخر';

  const allDayStudentsFinished = useMemo(
    () =>
      dayStudents.length > 0 &&
      dayStudents.every(
        (s) =>
          s.committeeTransferStatus !== 'returning' &&
          s.committeeTransferStatus !== 'transferring' &&
          (s.hasTested
            ? !s.failedParts || s.failedParts.length === 0
            : s.recitationStatus === 'سمّع كاملاً')
      ),
    [dayStudents]
  );

  // Inside Quran Day only when: schedule is live AND teacher attended AND hasn't finished all assigned day students
  const isInsideQuranDay =
    phaseInfo.phase === 'live' && teacherAttended && !allDayStudentsFinished;

  const distributionConfirmed = Boolean(schedule?.distributionConfirmed);

  // Keep activeTab valid when mode or distribution lock changes
  useEffect(() => {
    if (isInsideQuranDay) {
      if (activeTab === 'students' || activeTab === 'nominations') {
        setActiveTab('home');
      } else if (activeTab === 'recitation' && !distributionConfirmed) {
        setActiveTab('home');
      }
    } else if (activeTab === 'recitation') {
      setActiveTab('home');
    }
  }, [isInsideQuranDay, distributionConfirmed, activeTab]);

  const rejectedCount = useMemo(
    () => originalStudents.filter((s) => s.planApprovalStatus === 'rejected').length,
    [originalStudents]
  );

  const transferringStudents = useMemo(
    () => dayStudents.filter((s) => s.committeeTransferStatus === 'transferring'),
    [dayStudents]
  );

  let pageTitle = `مرحباً بك ${liveTeacher.name}`;
  let pageSubtitle: string | undefined = isInsideQuranDay
    ? tempHalqaName
      ? `حلقتك اليوم: حلقة ${tempHalqaName}`
      : 'وضع اليوم القرآني النشط'
    : `${teacherMosque?.name || 'المسجد'}${
        originalHalqa ? ` — ${originalHalqa.name}` : ''
      }`;
  let headerAction: React.ReactNode = undefined;

  if (activeTab === 'students') {
    pageTitle = originalHalqa ? `طلاب ${originalHalqa.name}` : 'طلاب الحلقة';
    pageSubtitle = 'اضغط على أي طالب لعرض كامل إحصائياته واختباراته، أو عدّل بياناته';
    headerAction = (
      <button
        type="button"
        onClick={() => setAddStudentModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[18px]">person_add</span>
        <span>إضافة طالب</span>
      </button>
    );
  } else if (activeTab === 'nominations') {
    pageTitle = 'المرشحون لليوم القرآني';
    pageSubtitle =
      'حدد سورة وآية البداية والنهاية، ويُحسب عدد الأوجه تلقائياً (وما فوق 20 وجهاً بالأجزاء)';
  } else if (activeTab === 'recitation') {
    pageTitle = 'قراءة — التسميع المباشر بالمصحف';
    pageSubtitle =
      'يبدأ الدور من الأقل مقداراً للأكثر، وتُحفظ آخر آية وقف عندها الطالب عند المراجعة';
  }

  return (
    <>
    <TeacherLayout
      currentUser={liveTeacher}
      mosqueName={teacherMosque?.name || ''}
      halqaSubtitle={
        isInsideQuranDay && tempHalqaName
          ? `المعلم — حلقة ${tempHalqaName}`
          : `المعلم — ${liveTeacher.name}`
      }
      isInsideQuranDay={isInsideQuranDay}
      distributionConfirmed={distributionConfirmed}
      phaseInfo={phaseInfo}
      activeTab={activeTab}
      title={pageTitle}
      subtitle={pageSubtitle}
      headerAction={headerAction}
      rejectedCount={rejectedCount}
      transferringStudents={transferringStudents}
      toast={toast}
      onDismissToast={() => setToast(null)}
      onSelectTab={setActiveTab}
      onLogout={onLogout}
    >
      {loading ? (
        <SectionSkeleton cardsCount={3} rowsCount={4} />
      ) : !complex ? (
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-8 text-center text-body-md text-light-on-surface-variant">
          حسابك غير مرتبط بمجمع قرآني حالياً. يرجى مراجعة مدير المجمع أو مدير النظام.
        </div>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${isInsideQuranDay ? 'in' : 'out'}-${activeTab}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            {activeTab === 'home' && (
              <TeacherDashboard
                currentUser={liveTeacher}
                mosque={teacherMosque}
                originalHalqa={originalHalqa}
                originalStudents={originalStudents}
                dayStudents={dayStudents}
                tempHalqaName={tempHalqaName}
                isInsideQuranDay={isInsideQuranDay}
                allDayStudentsFinished={allDayStudentsFinished}
                distributionConfirmed={distributionConfirmed}
                phaseInfo={phaseInfo}
                onNavigateTab={setActiveTab}
              />
            )}

            {activeTab === 'students' && !isInsideQuranDay && (
              <TeacherStudents
                complexId={complex.id}
                mosque={teacherMosque}
                originalHalqa={originalHalqa}
                students={originalStudents}
                addModalOpen={addStudentModalOpen}
                onCloseAddModal={() => setAddStudentModalOpen(false)}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'nominations' && !isInsideQuranDay && (
              <TeacherNominations
                students={originalStudents}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'recitation' && isInsideQuranDay && distributionConfirmed && (
              <TeacherRecitation
                complexId={complex.id}
                currentUser={liveTeacher}
                tempHalqaName={tempHalqaName}
                dayStudents={dayStudents}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </TeacherLayout>
    <LiveSyncToast state={syncState} />
    </>
  );
};
