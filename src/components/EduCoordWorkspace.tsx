import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { supabase } from '../lib/supabase';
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
  QuranDayScheduleRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { computeQuranDayPhase } from './ComplexQuranDay';
import { EduCoordApprovals } from './EduCoordApprovals';
import { EduCoordCommittee } from './EduCoordCommittee';
import { EduCoordDashboard } from './EduCoordDashboard';
import { EduCoordHalaqat } from './EduCoordHalaqat';
import { EduCoordLayout } from './EduCoordLayout';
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
  const [activeTab, setActiveTab] = useState<EduCoordTab>('home');
  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [criteria, setCriteria] = useState<EvaluationCriterionRecord[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [addHalqaModalOpen, setAddHalqaModalOpen] = useState(false);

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
      setNowMs(Date.now());
    }
  }, [currentUser]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // 1-second tick when on committee tab for smooth countdown clock, 15s otherwise
  useEffect(() => {
    const ms = activeTab === 'committee' ? 1000 : 15000;
    const id = window.setInterval(() => setNowMs(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [activeTab]);

  // Real-time synchronization for dual-coordinator live exams & approvals
  useEffect(() => {
    if (!supabase || !complex?.id) return;
    const channel = supabase
      .channel(`edu-coord-live-${complex.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_committees', filter: `complex_id=eq.${complex.id}` },
        () => loadWorkspace()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users', filter: `complex_id=eq.${complex.id}` },
        () => loadWorkspace()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'halaqat', filter: `complex_id=eq.${complex.id}` },
        () => loadWorkspace()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'evaluation_criteria', filter: `complex_id=eq.${complex.id}` },
        () => loadWorkspace()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_day_schedules', filter: `complex_id=eq.${complex.id}` },
        () => loadWorkspace()
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [complex?.id, loadWorkspace]);

  const coordMosque = useMemo(
    () =>
      mosques.find((m) => m.id === currentUser.mosqueId) ||
      mosques[0] ||
      null,
    [mosques, currentUser.mosqueId]
  );

  const mosqueUsers = useMemo(
    () => (coordMosque ? users.filter((u) => u.mosqueId === coordMosque.id) : []),
    [users, coordMosque]
  );

  const mosqueHalaqat = useMemo(
    () => (coordMosque ? halaqat.filter((h) => h.mosqueId === coordMosque.id) : []),
    [halaqat, coordMosque]
  );

  const myCommittee = useMemo(() => {
    return (
      committees.find(
        (c) =>
          (c.memberIds || []).includes(currentUser.id) ||
          c.leadTeacherId === currentUser.id ||
          c.id === currentUser.quranCommitteeId
      ) || null
    );
  }, [committees, currentUser.id, currentUser.quranCommitteeId]);

  const committeeMembersLabel = useMemo(() => {
    if (!myCommittee) return '';
    const map = new Map(users.map((u) => [u.id, u]));
    const mMap = new Map(mosques.map((m) => [m.id, m.branchName || m.name]));
    const ids = Array.from(
      new Set([...(myCommittee.memberIds || []), ...(myCommittee.leadTeacherId ? [myCommittee.leadTeacherId] : [])])
    );
    const list = ids
      .map((id) => map.get(id))
      .filter((u): u is UserProfile => Boolean(u))
      .map((u) => `${u.name}${u.mosqueId && mMap.get(u.mosqueId) ? ` (${mMap.get(u.mosqueId)})` : ''}`);
    return list.length > 0 ? `المنسقان: ${list.join(' • ')}` : myCommittee.sheikhNames;
  }, [myCommittee, users, mosques]);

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

  const phaseInfo = computeQuranDayPhase(schedule, nowMs);
  const branchLabel = coordMosque?.branchName || coordMosque?.name || complex?.name || 'المجمع';

  let pageTitle = `لوحة المنسق التعليمي — ${branchLabel}`;
  let pageSubtitle: string | undefined = 'جميع الإحصائيات والبيانات مقتصرة على مجمعك ومسجدك';
  let headerAction: React.ReactNode = (
    <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md shrink-0 whitespace-nowrap">
      {phaseInfo.phase === 'live'
        ? 'اليوم القرآني جارٍ الآن'
        : phaseInfo.phase === 'upcoming'
        ? 'اليوم القرآني قريباً'
        : 'جاهز للمتابعة'}
    </span>
  );

  if (activeTab === 'halaqat') {
    pageTitle = `حلقات المسجد — ${branchLabel}`;
    pageSubtitle = 'اضغط على الحلقة، المعلم، أو الطالب لعرض التفاصيل والأداء في اليوم القرآني';
    headerAction = (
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
    <EduCoordLayout
      currentUser={currentUser}
      mosqueName={branchLabel}
      activeTab={activeTab}
      pageTitle={pageTitle}
      pageSubtitle={pageSubtitle}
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
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
          >
            {activeTab === 'home' && (
              <EduCoordDashboard
                mosque={coordMosque}
                mosqueHalaqat={mosqueHalaqat}
                mosqueUsers={mosqueUsers}
              />
            )}

            {activeTab === 'halaqat' && (
              <EduCoordHalaqat
                complexId={complex.id}
                complexName={complex.name}
                mosque={coordMosque}
                mosqueHalaqat={mosqueHalaqat}
                mosqueUsers={mosqueUsers}
                allUsers={users}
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

            {activeTab === 'accounts' && (
              <ScopedAccountsManager
                complexId={complex.id}
                complexName={complex.name}
                mosques={mosques}
                halaqat={halaqat}
                users={users}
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
                currentUser={currentUser}
                committee={myCommittee}
                mosques={mosques}
                allUsers={users}
                criteria={criteria}
                schedule={schedule}
                nowMs={nowMs}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </EduCoordLayout>
  );
};
