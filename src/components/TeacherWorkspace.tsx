import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  TeacherTab,
  UserProfile,
} from '../types';
import {
  getStoredActiveMosqueId,
  resolveUserMosquesForRole,
  setStoredActiveMosqueId,
} from '../utils/mosqueHelpers';
import { ActiveMosqueSwitcher } from './ActiveMosqueSwitcher';
import { ToastMessage } from './AdminLayout';
import { RestoredArchiveBanner } from './ComplexQuranDay';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { MultiMosqueSwitcherBar } from './MultiRoleMosqueSwitcher';
import { TeacherDashboard } from './TeacherDashboard';
import { TeacherLayout } from './TeacherLayout';
import { TeacherNominations } from './TeacherNominations';
import { TeacherRecitation } from './TeacherRecitation';
import { TeacherStudents } from './TeacherStudents';
import { MotherLinkButtons } from './MotherLinkButtons';
import { useUrlTabState } from '../hooks/useUrlTabState';

interface TeacherWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const TeacherWorkspace: React.FC<TeacherWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useUrlTabState<TeacherTab>('tab', 'home', ['home', 'students', 'nominations', 'recitation']);
  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [addStudentModalOpen, setAddStudentModalOpen] = useState(false);
  const [selectedMosqueId, setSelectedMosqueId] = useState<string>(() =>
    getStoredActiveMosqueId(currentUser.id)
  );

  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { setNowMs, phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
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
      setActiveArchive(snap.data.activeArchive || null);
      setLatestArchive(snap.data.latestArchive || null);
      setNowMs(Date.now());
    }
  }, [currentUser, setNowMs]);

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
    refreshKey: `${activeTab}:${activeArchive?.id || ''}`,
    onArchiveChange: loadWorkspace,
    onRefreshAll: loadWorkspace,
    triggerSync,
    completeSync,
  });

  const displayMosques = activeArchive ? activeArchive.mosques : mosques;
  const displayHalaqat = activeArchive ? activeArchive.halaqat : halaqat;
  const displayUsers = activeArchive ? activeArchive.users : users;

  const liveTeacher = useMemo(
    () =>
      displayUsers.find(
        (u) =>
          u.id === currentUser.id ||
          (currentUser.nationalId && u.nationalId === currentUser.nationalId)
      ) || currentUser,
    [displayUsers, currentUser]
  );

  const assignedMosques = useMemo(
    () => resolveUserMosquesForRole(liveTeacher, 'teacher', displayMosques, displayHalaqat),
    [liveTeacher, displayMosques, displayHalaqat]
  );

  const halqaNameByMosqueId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of assignedMosques) {
      const mHalaqat = displayHalaqat.filter((h) => h.mosqueId === m.id);
      const own =
        mHalaqat.find((h) => h.teacherId === liveTeacher.id) ||
        mHalaqat.find((h) => liveTeacher.halqaId && h.id === liveTeacher.halqaId);
      if (own?.name) map[m.id] = own.name;
    }
    return map;
  }, [assignedMosques, displayHalaqat, liveTeacher.id, liveTeacher.halqaId]);

  const teacherMosque = useMemo(() => {
    if (assignedMosques.length === 0) {
      return displayMosques.find((m) => m.id === liveTeacher.mosqueId) || null;
    }
    return assignedMosques.find((m) => m.id === selectedMosqueId) || assignedMosques[0];
  }, [assignedMosques, selectedMosqueId, displayMosques, liveTeacher.mosqueId]);

  useEffect(() => {
    if (teacherMosque?.id && teacherMosque.id !== selectedMosqueId) {
      setSelectedMosqueId(teacherMosque.id);
      setStoredActiveMosqueId(liveTeacher.id, teacherMosque.id);
    }
  }, [teacherMosque?.id, selectedMosqueId, liveTeacher.id]);

  const handleSelectMosque = (nextMosqueId: string) => {
    if (!nextMosqueId || nextMosqueId === teacherMosque?.id) return;
    setSelectedMosqueId(nextMosqueId);
    setStoredActiveMosqueId(liveTeacher.id, nextMosqueId);
    setAddStudentModalOpen(false);
  };

  const originalHalqa = useMemo(() => {
    if (!teacherMosque) return null;
    const mosqueHalaqat = displayHalaqat.filter((h) => h.mosqueId === teacherMosque.id);
    return (
      mosqueHalaqat.find((h) => h.teacherId === liveTeacher.id) ||
      mosqueHalaqat.find((h) => liveTeacher.halqaId && h.id === liveTeacher.halqaId) ||
      null
    );
  }, [displayHalaqat, teacherMosque, liveTeacher.id, liveTeacher.halqaId]);

  const effectiveTeacher = useMemo(
    () =>
      teacherMosque
        ? {
            ...liveTeacher,
            mosqueId: teacherMosque.id,
            halqaId: originalHalqa?.id,
            halqaName: originalHalqa?.name,
          }
        : liveTeacher,
    [liveTeacher, teacherMosque, originalHalqa]
  );

  const originalStudents = useMemo(() => {
    if (!teacherMosque || !originalHalqa) return [];
    return displayUsers.filter(
      (u) =>
        u.role === 'student' &&
        u.halqaId === originalHalqa.id &&
        (!u.mosqueId || u.mosqueId === teacherMosque.id)
    );
  }, [displayUsers, originalHalqa, teacherMosque]);

  const dayStudents = useMemo(
    () =>
      displayUsers.filter(
        (u) =>
          u.role === 'student' &&
          !u.returnedAt &&
          (u.temporaryTeacherId === liveTeacher.id ||
            (!u.temporaryTeacherId &&
              Boolean(liveTeacher.temporaryHalqaName) &&
              u.temporaryHalqaName === liveTeacher.temporaryHalqaName))
      ),
    [displayUsers, liveTeacher.id, liveTeacher.temporaryHalqaName]
  );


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

  // Inside Quran Day only when: schedule is live AND not reviewing restored archive AND teacher attended AND hasn't finished all assigned day students
  const isInsideQuranDay =
    !activeArchive && phaseInfo.phase === 'live' && teacherAttended && !allDayStudentsFinished;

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
    headerAction = activeArchive ? undefined : <MotherLinkButtons createLabel="تسجيل طالب" fixedRole="student" complexId={teacherMosque?.complexId} mosqueId={teacherMosque?.id} mosqueName={teacherMosque?.name} circleId={originalHalqa?.id} circleName={originalHalqa?.name} circles={displayHalaqat} />;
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
      currentUser={effectiveTeacher}
      mosqueName={teacherMosque?.name || ''}
      halqaSubtitle={
        isInsideQuranDay && tempHalqaName
          ? `المعلم — حلقة ${tempHalqaName}`
          : originalHalqa
          ? `${originalHalqa.name} — ${teacherMosque?.name || ''}`
          : `المعلم — ${liveTeacher.name}`
      }
      isInsideQuranDay={isInsideQuranDay}
      distributionConfirmed={distributionConfirmed}
      phaseInfo={phaseInfo}
      activeTab={activeTab}
      title={pageTitle}
      subtitle={pageSubtitle}
      mosqueSwitcher={
        assignedMosques.length > 0 ? (
          <ActiveMosqueSwitcher
            mosques={assignedMosques}
            activeMosque={teacherMosque}
            onSelectMosque={handleSelectMosque}
          />
        ) : undefined
      }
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
        <div className="flex flex-col gap-4">
          {assignedMosques.length > 1 && (
            <MultiMosqueSwitcherBar
              mosques={assignedMosques}
              activeMosqueId={teacherMosque?.id || ''}
              onSelectMosque={handleSelectMosque}
              halqaNameByMosqueId={halqaNameByMosqueId}
            />
          )}
          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeArchive?.id || 'live'}-${isInsideQuranDay ? 'in' : 'out'}-${activeTab}-${teacherMosque?.id || 'none'}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col gap-4"
            >
              <RestoredArchiveBanner archive={activeArchive} />
            {activeTab === 'home' && (
              <TeacherDashboard
                currentUser={effectiveTeacher}
                mosque={teacherMosque}
                originalHalqa={originalHalqa}
                originalStudents={originalStudents}
                dayStudents={dayStudents}
                complexUsers={displayUsers}
                complexMosques={displayMosques}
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
                key={`${complex.id}-${schedule?.startsAt || 'none'}`}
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
        </div>
      )}
    </TeacherLayout>
    <LiveSyncToast state={syncState} />
    </>
  );
};
