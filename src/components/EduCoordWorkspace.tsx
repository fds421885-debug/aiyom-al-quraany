import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useUrlTabState } from '../hooks/useUrlTabState';
import { AnimatePresence, motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  ComplexRecord,
  EduCoordTab,
  EvaluationCriterionRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  UserProfile,
} from '../types';
import {
  formatUserMosquesLabel,
  getStoredActiveMosqueId,
  resolveUserMosques,
  setStoredActiveMosqueId,
  userBelongsToMosque,
} from '../utils/mosqueHelpers';
import { ActiveMosqueSwitcher } from './ActiveMosqueSwitcher';
import { ToastMessage } from './AdminLayout';
import { useMergedMotherStructure } from '../hooks/useMotherSync';
import { RestoredArchiveBanner } from './ComplexQuranDay';
import { EduCoordApprovals } from './EduCoordApprovals';
import { EduCoordCommittee } from './EduCoordCommittee';
import { EduCoordDashboard } from './EduCoordDashboard';
import { EduCoordHalaqat } from './EduCoordHalaqat';
import { EduCoordLayout } from './EduCoordLayout';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { ScopedAccountsManager } from './ScopedAccountsManager';

interface EduCoordWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const EduCoordWorkspace: React.FC<EduCoordWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useUrlTabState<EduCoordTab>('tab', 'home', ['home', 'halaqat', 'approvals', 'honor_roll', 'accounts', 'committee']);
  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [criteria, setCriteria] = useState<EvaluationCriterionRecord[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [addHalqaModalOpen, setAddHalqaModalOpen] = useState(false);
  const [selectedMosqueId, setSelectedMosqueId] = useState<string>(() =>
    getStoredActiveMosqueId(currentUser.id)
  );

  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { nowMs, setNowMs, phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
    forceFastTick: activeTab === 'committee' && !activeArchive,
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
      setCommittees(snap.data.committees);
      setUsers(snap.data.users);
      setCriteria(snap.data.criteria);
      setSchedule(snap.data.schedule);
      setActiveArchive(snap.data.activeArchive || null);
      setLatestArchive(snap.data.latestArchive || null);
      setNowMs(Date.now());
    }
  }, [currentUser, setNowMs]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useComplexRealtimeSync({
    complexId: complex?.id,
    currentUserId: currentUser.id,
    mode: 'edu_coordinator',
    setComplex,
    setMosques,
    setHalaqat,
    setCommittees,
    setUsers,
    setCriteria,
    setSchedule,
    refreshKey: `${activeTab}:${activeArchive?.id || ''}`,
    onArchiveChange: loadWorkspace,
    onRefreshAll: loadWorkspace,
    triggerSync,
    completeSync,
  });

  // Live structure from القاعدة الأساسية merged into the operational
  // lists (archive views keep their historical structure untouched).
  const mergedStructure = useMergedMotherStructure(mosques, halaqat, {
    complexId: complex?.id,
    complexName: complex?.name,
  });
  const displayMosques = activeArchive ? activeArchive.mosques : mergedStructure.mosques;
  const displayHalaqat = activeArchive ? activeArchive.halaqat : mergedStructure.halaqat;
  const displayCommittees = activeArchive ? activeArchive.committees : committees;
  const displayUsers = activeArchive ? activeArchive.users : users;

  const liveCurrentUser = useMemo(
    () =>
      displayUsers.find(
        (u) =>
          u.id === currentUser.id ||
          (currentUser.nationalId && u.nationalId === currentUser.nationalId)
      ) || currentUser,
    [displayUsers, currentUser]
  );

  const assignedMosques = useMemo(
    () => resolveUserMosques(liveCurrentUser, displayMosques, displayHalaqat),
    [liveCurrentUser, displayMosques, displayHalaqat]
  );

  const coordMosque = useMemo(() => {
    if (assignedMosques.length === 0) {
      return displayMosques.find((m) => m.id === liveCurrentUser.mosqueId) || null;
    }
    return assignedMosques.find((m) => m.id === selectedMosqueId) || assignedMosques[0];
  }, [assignedMosques, selectedMosqueId, displayMosques, liveCurrentUser.mosqueId]);

  useEffect(() => {
    if (coordMosque?.id && coordMosque.id !== selectedMosqueId) {
      setSelectedMosqueId(coordMosque.id);
      setStoredActiveMosqueId(liveCurrentUser.id, coordMosque.id);
    }
  }, [coordMosque?.id, selectedMosqueId, liveCurrentUser.id]);

  const handleSelectMosque = (nextMosqueId: string) => {
    if (!nextMosqueId || nextMosqueId === coordMosque?.id) return;
    setSelectedMosqueId(nextMosqueId);
    setStoredActiveMosqueId(liveCurrentUser.id, nextMosqueId);
    setAddHalqaModalOpen(false);
  };

  const mosqueHalaqat = useMemo(
    () => (coordMosque ? displayHalaqat.filter((h) => h.mosqueId === coordMosque.id) : []),
    [displayHalaqat, coordMosque]
  );

  const mosqueUsers = useMemo(
    () =>
      coordMosque
        ? displayUsers.filter((u) => {
            if (u.role === 'student') return u.mosqueId === coordMosque.id;
            return userBelongsToMosque(u, coordMosque.id, displayHalaqat);
          })
        : [],
    [displayUsers, coordMosque, displayHalaqat]
  );

  const effectiveCoordUser = useMemo(
    () => (coordMosque ? { ...liveCurrentUser, mosqueId: coordMosque.id } : liveCurrentUser),
    [liveCurrentUser, coordMosque]
  );

  const myCommittee = useMemo(() => {
    return (
      displayCommittees.find(
        (c) =>
          (c.memberIds || []).includes(liveCurrentUser.id) ||
          c.leadTeacherId === liveCurrentUser.id ||
          c.id === liveCurrentUser.quranCommitteeId
      ) || null
    );
  }, [displayCommittees, liveCurrentUser.id, liveCurrentUser.quranCommitteeId]);

  const committeeMembersLabel = useMemo(() => {
    if (!myCommittee) return '';
    const map = new Map(displayUsers.map((u) => [u.id, u]));
    const mMap = new Map(displayMosques.map((m) => [m.id, m]));
    const ids = Array.from(
      new Set([...(myCommittee.memberIds || []), ...(myCommittee.leadTeacherId ? [myCommittee.leadTeacherId] : [])])
    );
    const list = ids
      .map((id) => map.get(id))
      .filter((u): u is UserProfile => Boolean(u))
      .map((u) => {
        const mNames = formatUserMosquesLabel(u, mMap, undefined, '');
        return `${u.name}${mNames ? ` (${mNames})` : ''}`;
      });
    return list.length > 0 ? `المنسقان: ${list.join(' • ')}` : myCommittee.sheikhNames;
  }, [myCommittee, displayUsers, displayMosques]);

  const committeeSuspended = Boolean(
    myCommittee &&
      myCommittee.supervisorDecision !== 'closed' &&
      myCommittee.supervisorDecision !== 'continue_solo' &&
      ((myCommittee.memberIds || []).length < 2 || myCommittee.supervisorDecision === 'pending')
  );

  const pendingApprovalsCount = useMemo(
    () =>
      mosqueUsers.filter((u) => u.role === 'student' && u.planApprovalStatus === 'pending').length,
    [mosqueUsers]
  );

  const branchLabel = coordMosque?.branchName || coordMosque?.name || complex?.name || 'المجمع';
  const statusBadge = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 whitespace-nowrap ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  let pageTitle = `لوحة المنسق التعليمي — ${branchLabel}`;
  let pageSubtitle: string | undefined = 'جميع الإحصائيات والبيانات مقتصرة على مجمعك ومسجدك';
  let headerAction: React.ReactNode = null;

  if (activeTab === 'halaqat') {
    pageTitle = `حلقات المسجد — ${branchLabel}`;
    pageSubtitle = 'اضغط على الحلقة، المعلم، أو الطالب لعرض التفاصيل والأداء في اليوم القرآني';
    headerAction = activeArchive ? null : (
      <button
        type="button"
        onClick={() => setAddHalqaModalOpen(true)}
        className="px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0 whitespace-nowrap"
      >
        إضافة حلقة
      </button>
    );
  } else if (activeTab === 'approvals') {
    pageTitle = 'موافقات خطط الطلاب — مسجدي فقط';
    pageSubtitle =
      'اعتماد مشاركة الطلاب ينقلهم للإداري لتحديد النقل، والرفض يعيدهم للمعلم مع ملاحظة اختيارية';
    headerAction = null;
  } else if (activeTab === 'honor_roll') {
    pageTitle = `لوحة الشرف والسحب العشوائي — ${branchLabel}`;
    pageSubtitle = 'ترتيب الطلاب الأوائل وإجراء السحب العشوائي من غير العشرة الأوائل';
    headerAction = null;
  } else if (activeTab === 'accounts') {
    pageTitle = `الحسابات — ${branchLabel}`;
    pageSubtitle = 'إضافة وتعديل وحذف حسابات الطلاب والمعلمين في مسجدك فقط';
    headerAction = null;
  } else if (activeTab === 'committee') {
    pageTitle = myCommittee
      ? `${myCommittee.name} — الاختبار المتزامن`
      : 'اللجنة والاختبار المتزامن';
    pageSubtitle = committeeMembersLabel || 'بانتظار توزيع اللجنة';
    headerAction = myCommittee ? (
      <span
        className={`px-3 py-1.5 rounded-sm border font-label text-label-md shrink-0 whitespace-nowrap ${
          committeeSuspended
            ? 'bg-warning-container text-on-warning-container border-warning/30'
            : myCommittee.supervisorDecision === 'closed'
            ? 'bg-light-error-container text-light-on-error-container border-light-error/30'
            : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant'
        }`}
      >
        {committeeSuspended
          ? 'حالة اللجنة: معطلة (نقص منسق)'
          : myCommittee.supervisorDecision === 'closed'
          ? 'حالة اللجنة: مغلقة'
          : myCommittee.supervisorDecision === 'continue_solo'
          ? 'حالة اللجنة: نشطة (منسق واحد)'
          : 'حالة اللجنة: مكتملة (منسقان)'}
      </span>
    ) : null;
  }

  return (
    <>
    <EduCoordLayout
      currentUser={effectiveCoordUser}
      mosqueName={branchLabel}
      activeTab={activeTab}
      pageTitle={pageTitle}
      pageSubtitle={pageSubtitle}
      mosqueSwitcher={
        assignedMosques.length > 0 ? (
          <ActiveMosqueSwitcher
            mosques={assignedMosques}
            activeMosque={coordMosque}
            onSelectMosque={handleSelectMosque}
          />
        ) : undefined
      }
      statusBadge={statusBadge}
      headerAction={headerAction}
      pendingApprovalsCount={pendingApprovalsCount}
      committeeSuspended={committeeSuspended}
      toast={toast}
      onDismissToast={() => setToast(null)}
      onSelectTab={setActiveTab}
      onLogout={onLogout}
    >
      {loading ? (
        <SectionSkeleton />
      ) : !complex || !coordMosque ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[38px] text-light-primary">mosque</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            حسابك غير مرتبط بمسجد أو مجمع بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            يرجى التواصل مع مدير المجمع لربط حسابك ({currentUser.nationalId}) بالمسجد المطلوب.
          </p>
        </section>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeArchive?.id || 'live'}-${activeTab}-${coordMosque.id}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            className="flex flex-col gap-4"
          >
            <RestoredArchiveBanner archive={activeArchive} />

            {activeTab === 'home' && (
              <EduCoordDashboard
                mosque={coordMosque}
                mosqueHalaqat={mosqueHalaqat}
                mosqueUsers={mosqueUsers}
                allUsers={displayUsers}
                allMosques={displayMosques}
              />
            )}

            {activeTab === 'halaqat' && (
              <EduCoordHalaqat
                complexId={complex.id}
                complexName={complex.name}
                mosque={coordMosque}
                mosqueHalaqat={mosqueHalaqat}
                mosqueUsers={mosqueUsers}
                allUsers={displayUsers}
                addHalqaModalOpen={addHalqaModalOpen}
                onCloseAddHalqaModal={() => setAddHalqaModalOpen(false)}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'approvals' && (
              <EduCoordApprovals
                mosque={coordMosque}
                mosqueHalaqat={mosqueHalaqat}
                mosqueUsers={mosqueUsers}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'honor_roll' && (
              <HonorRollBoard
                users={displayUsers}
                mosques={displayMosques}
                title="لوحة الشرف"
                subtitle="الترتيب التلقائي حسب سرعة التسميع والاختبار والدرجة — مع إمكانية السحب العشوائي من خارج العشرة الأوائل"
                variant="full"
                showEmptyState
                enableDraw
              />
            )}

            {activeTab === 'accounts' && (
              <ScopedAccountsManager
                complexId={complex.id}
                complexName={complex.name}
                mosques={displayMosques}
                halaqat={displayHalaqat}
                users={displayUsers}
                currentUserId={currentUser.id}
                allowedRoles={['student', 'teacher']}
                lockedMosqueId={coordMosque.id}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'committee' && (
              <EduCoordCommittee
                complexId={complex.id}
                currentUser={effectiveCoordUser}
                committee={myCommittee}
                mosques={displayMosques}
                allUsers={displayUsers}
                criteria={criteria}
                schedule={activeArchive ? null : schedule}
                nowMs={nowMs}
                readOnlyArchive={Boolean(activeArchive)}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </EduCoordLayout>
    <LiveSyncToast state={syncState} />
    </>
  );
};
