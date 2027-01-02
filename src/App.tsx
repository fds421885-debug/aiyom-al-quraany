import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAutoRefreshOnReturn } from './hooks/useAutoRefreshOnReturn';
import { supabase } from './lib/supabase';
import { AdminAccounts } from './components/AdminAccounts';
import { AdminComplexDetail } from './components/AdminComplexDetail';
import { AdminComplexes } from './components/AdminComplexes';
import { AdminHome } from './components/AdminHome';
import { AdminLayout, ToastMessage } from './components/AdminLayout';
import { AdminStaffWorkspace } from './components/AdminStaffWorkspace';
import { AdminSupWorkspace } from './components/AdminSupWorkspace';
import { BrandLogo } from './components/BrandLogo';
import { CompanionTripView } from './components/CompanionTripView';
import { ComplexManagerWorkspace } from './components/ComplexManagerWorkspace';
import { DisplayWorkspace } from './components/DisplayWorkspace';
import { DriverPortal } from './components/DriverPortal';
import { EduCoordWorkspace } from './components/EduCoordWorkspace';
import { EduSupWorkspace } from './components/EduSupWorkspace';
import { EscortNoticeBanner } from './components/EscortNoticeBanner';
import { GroupDirectLinksPortal } from './components/GroupDirectLinksPortal';
import { SectionSkeleton, SplashLoader } from './components/LoadingViews';
import { LoginScreen } from './components/LoginScreen';
import { MultiRoleSwitcherBar } from './components/MultiRoleMosqueSwitcher';
import { ParentWorkspace } from './components/ParentWorkspace';
import { ProfileCompletionPortal } from './components/ProfileCompletionPortal';
import { SpreadsheetSharePortal } from './components/SpreadsheetSharePortal';
import {
  getMotherSyncConfig, mapMotherRole, motherAssignmentRoleLabel,
  myRoleApprovalState, MOTHER_SYNC_STORAGE_KEY,
  type MotherAssignment, type MotherSyncState,
} from './lib/motherSync';
import { useUrlTabState, writeUrlParam } from './hooks/useUrlTabState';
import { MOTHER_CREATOR_STORAGE_KEY, useMotherSyncOnMount } from './hooks/useMotherSync';
import { StudentWorkspace } from './components/StudentWorkspace';
import { TeacherWorkspace } from './components/TeacherWorkspace';
import {
  authenticateByDirectLink,
  authenticateByNationalId,
  DirectLinkGroupItem,
  fetchComplexes,
  fetchCurrentUserSession,
  markUserOffline,
  sendPresenceHeartbeat,
} from './services/platformService';
import { getCopyableJsonGuide } from './utils/jsonHelpers';
import {
  getStoredActiveRole,
  getUserEffectiveRoles,
  setStoredActiveRole,
} from './utils/mosqueHelpers';
import {
  AdminNavTab,
  ComplexRecord,
  ComplexSectionTab,
  ROLE_TO_LABEL,
  UserProfile,
  UserRole,
} from './types';

const SESSION_KEY = 'qd_active_nid';

class WorkspaceErrorBoundary extends React.Component<
  {
    onReset: () => void;
    onLogout: () => void;
    children: React.ReactNode;
  },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: {
    onReset: () => void;
    onLogout: () => void;
    children: React.ReactNode;
  }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error): { hasError: boolean; errorMsg: string } {
    return { hasError: true, errorMsg: error?.message || '' };
  }

  componentDidCatch() {
    // Catch unexpected render crashes so the workspace never closes abruptly
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-dvh flex items-center justify-center p-6 bg-light-surface"
        >
          <div className="max-w-md w-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 text-center flex flex-col items-center gap-4 shadow-sm">
            <div className="w-14 h-14 rounded-full bg-light-error-container text-light-error flex items-center justify-center">
              <span className="material-symbols-outlined text-[28px]">error</span>
            </div>
            <h2 className="font-headline text-title-md text-light-on-surface">
              حدث خطأ غير متوقع أثناء عرض الصفحة
            </h2>
            <p className="text-body-sm text-light-on-surface-variant">
              يمكنك إعادة تحميل الواجهة دون الحاجة لتسجيل الخروج.
            </p>
            {this.state.errorMsg && (
              <p className="text-label-sm font-mono text-light-error bg-light-error-container/50 px-3 py-1.5 rounded-sm w-full break-words">
                {this.state.errorMsg}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorMsg: '' });
                  this.props.onReset();
                }}
                className="px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={this.props.onLogout}
                className="px-4 py-2.5 rounded-sm border border-light-outline-variant text-light-error font-label text-label-md hover:bg-light-error-container/30"
              >
                تسجيل الخروج
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(true);
  const [loginError, setLoginError] = useState<{ title: string; message: string } | null>(null);

  // System Admin Navigation State
  // Exact-screen return: tab/section/complex live in the URL query, so
  // location.href (the returnUrl sent to القاعدة الأساسية) restores
  // this exact tab after register/edit/disable there.
  const [activeTab, setActiveTab] = useUrlTabState<AdminNavTab>(
    'tab',
    'home',
    ['home', 'complexes', 'accounts'],
    { enabled: currentUser?.role === 'system_admin' },
  );
  const [selectedComplex, setSelectedComplex] = useState<ComplexRecord | null>(null);
  const [complexSection, setComplexSection] = useUrlTabState<ComplexSectionTab>(
    'section',
    'overview',
    ['overview', 'data_sheet', 'mosques', 'supervisors', 'teachers', 'parents', 'students'],
    { enabled: currentUser?.role === 'system_admin' && activeTab === 'complexes' },
  );
  const [createComplexOpen, setCreateComplexOpen] = useState(false);
  const [complexJsonUploadOpen, setComplexJsonUploadOpen] = useState(false);
  const [complexJsonGuideOpen, setComplexJsonGuideOpen] = useState(false);
  const [linksModalOpen, setLinksModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [adminTabSwitching, setAdminTabSwitching] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [driverToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('driverToken');
  });
  const [groupPortalId, setGroupPortalId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('group');
  });
  const [studentRegToken, setStudentRegToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('reg') || params.get('studentReg');
  });
  const [sheetToken, setSheetToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('sheet');
  });
  const [completionToken, setCompletionToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('complete');
  });

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    const onGmpQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('platform-quota-exceeded', onQuotaExceeded);
    window.addEventListener('gmp-quota-exceeded', onGmpQuotaExceeded);
    return () => {
      window.removeEventListener('platform-quota-exceeded', onQuotaExceeded);
      window.removeEventListener('gmp-quota-exceeded', onGmpQuotaExceeded);
    };
  }, []);

  const prefersReducedMotion = useReducedMotion();
  const [authTransition, setAuthTransition] = useState<{
    mode: 'entering' | 'leaving';
    userName?: string;
    roleTitle?: string;
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const [activeRole, setActiveRole] = useState<UserRole | null>(null);
  // Second-role approval state from القاعدة الأساسية light copy:
  // pending renders locked in the top switcher; approval syncs in
  // (20s poll + mother-sync-updated) and opens without re-login.
  const [myApproval, setMyApproval] = useState<{
    pending: MotherAssignment[]; rejected: MotherAssignment[];
    active: MotherAssignment[];
  }>({ pending: [], rejected: [], active: [] });
  useEffect(() => {
    if (!currentUser) { setMyApproval({ pending: [], rejected: [], active: [] }); return; }
    const read = () => {
      try {
        const raw = window.localStorage.getItem(MOTHER_SYNC_STORAGE_KEY);
        if (!raw) return;
        const state = JSON.parse(raw) as MotherSyncState;
        setMyApproval(myRoleApprovalState(
          { people: state.people ?? {}, assignments: state.assignments ?? {},
            complexes: state.complexes ?? {}, mosques: state.mosques ?? {},
            deletedPersonIds: state.deletedPersonIds ?? {},
            lastAppliedSeq: state.lastAppliedSeq ?? 0 },
          { motherPersonId: currentUser.motherPersonId ?? null,
            nationalId: currentUser.nationalId ?? null,
            phone: currentUser.phone ?? null },
        ));
      } catch { /* copy not ready yet */ }
    };
    read();
    window.addEventListener('mother-sync-updated', read);
    const timer = window.setInterval(read, 20000);
    return () => {
      window.removeEventListener('mother-sync-updated', read);
      window.clearInterval(timer);
    };
  }, [currentUser]);

  // Mother sync runner: global after login (every workspace, not only
  // student screens) + refresh on focus/return from the mother.
  useMotherSyncOnMount(Boolean(currentUser));

  // Creator snapshot for scoped registration invites (رابط التسجيل).
  useEffect(() => {
    try {
      if (!currentUser) {
        window.sessionStorage.removeItem(MOTHER_CREATOR_STORAGE_KEY);
        return;
      }
      window.sessionStorage.setItem(
        MOTHER_CREATOR_STORAGE_KEY,
        JSON.stringify({
          // Full creator identity for registration-invites: local id +
          // mother person_id + name + phone + active/primary role +
          // Arabic title («مدير النظام» = system_admin = platform_admin
          // in القاعدة الأساسية; canonicalised in motherSync).
          id: currentUser.id,
          motherPersonId: currentUser.motherPersonId ?? null,
          name: currentUser.name,
          phone: currentUser.phone ?? '',
          mobile: currentUser.phone ?? '',
          nationalId: currentUser.nationalId ?? '',
          role: activeRole ?? currentUser.role,
          primaryRole: currentUser.role,
          roleTitle: currentUser.roleTitle ?? null,
          complexId: currentUser.complexId ?? null,
          complexName: currentUser.assignedComplex ?? null,
          // Mosque scope is KNOWN only when unique: a multi-mosque
          // account must choose which of his mosques a link is for,
          // so no single mosqueId is claimed here (mosqueIds carries
          // the full list for restriction + server caps).
          mosqueId:
            (currentUser.mosqueIds?.length ?? 0) > 1
              ? null
              : currentUser.mosqueId ?? currentUser.mosqueIds?.[0] ?? null,
          mosqueName: null,
          mosqueIds: currentUser.mosqueIds ?? (currentUser.mosqueId ? [currentUser.mosqueId] : []),
          circleId: currentUser.halqaId ?? null,
          circleName: currentUser.halqaName ?? null,
        })
      );
    } catch {
      // sessionStorage blocked: invite creation will surface its real
      // error in the UI (no generic-link fallback).
    }
  }, [currentUser, activeRole]);

  // ?complexId= captures the opened complex; restore it on return.
  const complexRestoreAttemptedRef = useRef(false);
  useEffect(() => {
    if (currentUser?.role !== 'system_admin') return;
    // Do not erase ?complexId= before the restore below has read it.
    if (
      !selectedComplex &&
      !complexRestoreAttemptedRef.current &&
      new URLSearchParams(window.location.search).has('complexId')
    ) {
      return;
    }
    writeUrlParam('complexId', selectedComplex?.id ?? null);
  }, [currentUser?.role, selectedComplex?.id]);
  useEffect(() => {
    if (currentUser?.role !== 'system_admin' || selectedComplex) return;
    const complexId = new URLSearchParams(window.location.search).get('complexId');
    if (!complexId) return;
    complexRestoreAttemptedRef.current = true;
    let active = true;
    void fetchComplexes().then((res) => {
      if (!active) return;
      const found = res.data?.find((c) => c.id === complexId);
      if (found) setSelectedComplex(found);
    });
    return () => {
      active = false;
    };
  }, [currentUser?.role, selectedComplex]);

  const resolveInitialRole = useCallback((user: UserProfile): UserRole => {
    const roles = getUserEffectiveRoles(user);
    const stored = getStoredActiveRole(user.id);
    if (stored && roles.includes(stored)) return stored;
    return user.role;
  }, []);

  const handleSelectRole = useCallback(
    (nextRole: UserRole) => {
      if (!currentUser) return;
      setActiveRole(nextRole);
      setStoredActiveRole(currentUser.id, nextRole);
    },
    [currentUser]
  );

  const handleAuthenticated = useCallback(
    (user: UserProfile) => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      setLoginError(null);
      // Returning from القاعدة الأساسية via returnUrl (?tab=…&section=…):
      // keep the exact screen instead of resetting to home.
      if (!new URLSearchParams(window.location.search).has('tab')) {
        setActiveTab('home');
        setSelectedComplex(null);
        setComplexSection('overview');
      }
      setActiveRole(resolveInitialRole(user));
      try {
        sessionStorage.setItem(SESSION_KEY, user.nationalId || user.phone || '');
      } catch {
        // ignore storage errors
      }

      if (prefersReducedMotion) {
        setCurrentUser(user);
        return;
      }

      setAuthTransition({
        mode: 'entering',
        userName: user.name,
        roleTitle: user.roleTitle,
      });

      transitionTimerRef.current = window.setTimeout(() => {
        setCurrentUser(user);
        transitionTimerRef.current = window.setTimeout(() => {
          setAuthTransition(null);
        }, 280);
      }, 420);
    },
    [prefersReducedMotion, resolveInitialRole]
  );

  useEffect(() => {
    let active = true;
    const initAuth = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlStudentReg = params.get('reg') || params.get('studentReg');
        const urlGroup = params.get('group');
        const urlSheet = params.get('sheet');
        const urlId = params.get('id');
        const urlToken = params.get('token');

        if (urlStudentReg || urlGroup || urlSheet) {
          if (active) setBootstrapping(false);
          return;
        }

        if (urlId && urlToken) {
          const res = await authenticateByDirectLink(urlId, urlToken);
          window.history.replaceState({}, document.title, window.location.pathname);
          if (!active) return;
          if (res.user) {
            handleAuthenticated(res.user);
          } else {
            setLoginError({
              title: res.errorTitle || 'رابط الدخول غير صالح',
              message: res.errorMessage || 'تعذر التحقق من رابط الدخول المباشر.',
            });
          }
          setBootstrapping(false);
          return;
        }

        const savedNid = sessionStorage.getItem(SESSION_KEY);
        if (savedNid && savedNid.replace(/\D/g, '').length >= 8) {
          const res = await authenticateByNationalId(savedNid);
          if (!active) return;
          if (res.user) {
            setActiveRole(resolveInitialRole(res.user));
            setCurrentUser(res.user);
          } else {
            sessionStorage.removeItem(SESSION_KEY);
          }
        }
      } catch {
        // ignore startup auth errors
      }
      if (active) setBootstrapping(false);
    };

    initAuth();
    return () => {
      active = false;
    };
  }, [handleAuthenticated]);

  // Live presence heartbeat while logged in (only when tab is visible to save DB quota)
  useEffect(() => {
    if (!currentUser) return;
    const ping = () => {
      if (document.visibilityState === 'visible') {
        sendPresenceHeartbeat(currentUser.id);
      }
    };
    const interval = window.setInterval(ping, 120000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendPresenceHeartbeat(currentUser.id);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [currentUser]);

  const syncCurrentUserFromDb = useCallback(async () => {
    if (!currentUser?.id) return;
    const res = await fetchCurrentUserSession(currentUser.id);
    if (res.user) {
      const next = res.user;
      setCurrentUser((prev) => {
        if (!prev || prev.id !== next.id) return prev;
        const changed =
          prev.name !== next.name ||
          prev.nationalId !== next.nationalId ||
          prev.phone !== next.phone ||
          prev.role !== next.role ||
          prev.roleTitle !== next.roleTitle ||
          prev.complexId !== next.complexId ||
          prev.assignedComplex !== next.assignedComplex ||
          prev.mosqueId !== next.mosqueId ||
          JSON.stringify(prev.mosqueIds || []) !== JSON.stringify(next.mosqueIds || []) ||
          JSON.stringify(prev.roleAssignments || []) !== JSON.stringify(next.roleAssignments || []) ||
          prev.halqaId !== next.halqaId ||
          prev.halqaName !== next.halqaName ||
          prev.quranCommitteeId !== next.quranCommitteeId ||
          prev.assignedCommittee !== next.assignedCommittee ||
          prev.isActive !== next.isActive;
        return changed ? next : prev;
      });
      setActiveRole((prevRole) => {
        const eff = getUserEffectiveRoles(next);
        if (prevRole && eff.includes(prevRole)) return prevRole;
        return resolveInitialRole(next);
      });
    } else if (res.errorTitle === 'انتهت صلاحية الجلسة') {
      try {
        sessionStorage.removeItem(SESSION_KEY);
      } catch {
        // ignore
      }
      setActiveRole(null);
      setCurrentUser(null);
      setLoginError({
        title: res.errorTitle,
        message: res.errorMessage || 'تم إيقاف الحساب من قِبل مدير النظام.',
      });
    }
  }, [currentUser?.id, resolveInitialRole]);

  useAutoRefreshOnReturn({
    enabled: Boolean(currentUser?.id) && !driverToken,
    onRefresh: syncCurrentUserFromDb,
  });

  useEffect(() => {
    const sb = supabase;
    const uid = currentUser?.id;
    const cid = currentUser?.complexId;
    if (!sb || !uid || driverToken) return;

    const ch = sb
      .channel(`current-user-session-${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users', filter: `id=eq.${uid}` },
        () => {
          void syncCurrentUserFromDb();
        }
      );

    if (cid) {
      ch.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.user_mosque_ids:${cid}`,
        },
        () => {
          void syncCurrentUserFromDb();
        }
      );
    }

    ch.subscribe();

    return () => {
      void sb.removeChannel(ch);
    };
  }, [currentUser?.id, currentUser?.complexId, driverToken, syncCurrentUserFromDb]);

  const handleLogout = async () => {
    if (authTransition?.mode === 'leaving') return;
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
    }
    const uid = currentUser?.id;
    const leavingName = currentUser?.name;

    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }

    if (prefersReducedMotion) {
      setCurrentUser(null);
      setToast(null);
      setSchemaMissing(false);
      if (uid) {
        await markUserOffline(uid);
      }
      return;
    }

    setAuthTransition({
      mode: 'leaving',
      userName: leavingName,
    });

    const offlinePromise = uid ? markUserOffline(uid).catch(() => undefined) : Promise.resolve();

    await Promise.all([
      offlinePromise,
      new Promise<void>((resolve) => {
        transitionTimerRef.current = window.setTimeout(resolve, 420);
      }),
    ]);

    setCurrentUser(null);
    setToast(null);
    setActiveRole(null);
    setSchemaMissing(false);

    transitionTimerRef.current = window.setTimeout(() => {
      setAuthTransition(null);
    }, 240);
  };

  const gmpQuotaBanner = gmpQuotaExceeded ? (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  const quotaBanner =
    quotaExceeded && currentUser?.role === 'system_admin' ? (
      <div
        role="alert"
        dir="rtl"
        className="sticky top-0 z-50 w-full bg-warning-container text-on-warning-container border-b border-warning/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2 text-body-sm">
          <span className="material-symbols-outlined text-[18px]">warning</span>
          <span>
            تم بلوغ الحد المجاني لحصة الاستخدام السحابي. يرجى مراجعة تفاصيل الحصة والربط السحابي لإعادة التفعيل.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setQuotaExceeded(false)}
          className="p-1 rounded-sm hover:bg-light-on-surface/10"
          aria-label="إغلاق تنبيه الحصة المجانية"
        >
          <span className="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>
    ) : null;

  if (driverToken) {
    return <DriverPortal token={driverToken} />;
  }

  if (studentRegToken) {
    // Registration links open القاعدة الأساسية /register DIRECTLY — no
    // intermediate Yawm page. Return goes to the Yawm home (not back to
    // this ?reg= link, which would redirect again).
    const motherBase = getMotherSyncConfig().baseUrl;
    if (motherBase) {
      const target = new URL(`${motherBase}/register`);
      target.searchParams.set('invite', studentRegToken);
      target.searchParams.set('reg', studentRegToken);
      target.searchParams.set('platform', 'yawm');
      target.searchParams.set(
        'return',
        `${window.location.origin}${window.location.pathname}`,
      );
      window.location.replace(target.toString());
    }
    return (
      <div dir="rtl" className="min-h-dvh flex items-center justify-center p-4 bg-light-surface">
        <p className="text-body-md text-light-on-surface-variant">
          {motherBase
            ? 'جارٍ التحويل إلى التسجيل في القاعدة الأساسية…'
            : 'لم يُضبط رابط القاعدة الأساسية بعد، فلا يمكن فتح التسجيل.'}
        </p>
      </div>
    );
  }

  if (sheetToken) {
    return (
      <SpreadsheetSharePortal
        token={sheetToken}
        onExitToLogin={() => {
          window.history.replaceState({}, document.title, window.location.pathname);
          setSheetToken(null);
        }}
      />
    );
  }

  if (completionToken) {
    return (
      <ProfileCompletionPortal
        token={completionToken}
        onExitToLogin={() => {
          window.history.replaceState({}, document.title, window.location.pathname);
          setCompletionToken(null);
        }}
      />
    );
  }

  if (groupPortalId) {
    return (
      <GroupDirectLinksPortal
        groupId={groupPortalId}
        onOpenAccount={async (item: DirectLinkGroupItem) => {
          const res = await authenticateByDirectLink(item.nationalId, item.token);
          if (!res.user) {
            return (
              res.errorMessage ||
              res.errorTitle ||
              'تعذر فتح هذا الحساب حاليًا.'
            );
          }
          window.history.replaceState({}, document.title, window.location.pathname);
          setGroupPortalId(null);
          handleAuthenticated(res.user);
          return null;
        }}
        onExitToLogin={() => {
          window.history.replaceState({}, document.title, window.location.pathname);
          setGroupPortalId(null);
        }}
      />
    );
  }

  const authTransitionOverlay = (
    <AnimatePresence>
      {authTransition && (
        <motion.div
          key={`auth-overlay-${authTransition.mode}`}
          dir="rtl"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-light-surface/95 backdrop-blur-md p-6"
        >
          <motion.div
            aria-hidden="true"
            initial={{ scale: 0.75, opacity: 0 }}
            animate={{ scale: 1.15, opacity: 0.55 }}
            exit={{ scale: 1.35, opacity: 0 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className={`pointer-events-none absolute w-[420px] h-[420px] rounded-full blur-3xl ${
              authTransition.mode === 'entering'
                ? 'bg-info-container'
                : 'bg-light-surface-variant'
            }`}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 1.04, y: -10 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="relative flex flex-col items-center text-center gap-4 max-w-sm w-full"
          >
            <motion.div
              initial={{ scale: 0.85, rotate: authTransition.mode === 'entering' ? -6 : 6 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 22 }}
              className="p-3 rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant shadow-md"
            >
              <BrandLogo size={52} />
            </motion.div>

            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                {authTransition.mode === 'entering'
                  ? `أهلاً بك، ${authTransition.userName || 'مستخدم المنصة'}`
                  : 'تم تسجيل الخروج بأمان'}
              </h2>
              <p className="text-body-sm text-light-on-surface-variant">
                {authTransition.mode === 'entering'
                  ? `جارٍ فتح واجهة ${authTransition.roleTitle || 'اليوم القرآني'}...`
                  : 'جارٍ الانتقال إلى صفحة تسجيل الدخول...'}
              </p>
            </div>

            <div className="w-48 h-1.5 rounded-full bg-light-surface-container-high overflow-hidden">
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: '0%' }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                className={`h-full w-full rounded-full ${
                  authTransition.mode === 'entering' ? 'bg-light-primary' : 'bg-brand-terracotta'
                }`}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const renderAnimatedView = (
    viewKey: string,
    content: React.ReactNode,
    variant: 'splash' | 'login' | 'workspace'
  ) => {
    const initialAnim = prefersReducedMotion
      ? { opacity: 1 }
      : variant === 'login'
      ? { opacity: 0, y: 18, scale: 0.985 }
      : variant === 'workspace'
      ? { opacity: 0, y: 12, scale: 0.992 }
      : { opacity: 0 };

    const exitAnim = prefersReducedMotion
      ? { opacity: 1 }
      : variant === 'login'
      ? { opacity: 0, y: -14, scale: 0.985 }
      : variant === 'workspace'
      ? { opacity: 0, scale: 0.99 }
      : { opacity: 0 };

    const availableRoles = currentUser
      ? [...new Set([
          ...getUserEffectiveRoles(currentUser),
          ...myApproval.active
            .map((a) => mapMotherRole(a.role))
            .filter((r): r is UserRole => Boolean(r)),
        ])]
      : [];
    const currentEffectiveRole =
      activeRole && availableRoles.includes(activeRole) ? activeRole : currentUser?.role;
    const showGlobalRoleBar =
      variant === 'workspace' &&
      Boolean(currentUser) &&
      (availableRoles.length > 1 ||
        myApproval.pending.length > 0 ||
        myApproval.rejected.length > 0) &&
      Boolean(currentEffectiveRole);

    return (
      <>
        {variant !== 'splash' && gmpQuotaBanner}
        {authTransitionOverlay}
        {showGlobalRoleBar && currentEffectiveRole && (
          <>
            {availableRoles.length > 1 && (
              <MultiRoleSwitcherBar
                roles={availableRoles}
                activeRole={currentEffectiveRole}
                onSelectRole={handleSelectRole}
              />
            )}
            {(myApproval.pending.length > 0 || myApproval.rejected.length > 0) && (
              <div dir="rtl" className="flex flex-wrap items-center justify-center gap-2 px-4 py-2 bg-light-surface-container-low border-b border-light-outline-variant">
                {myApproval.pending.map((a) => (
                  <span key={a.id} aria-disabled="true"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-light-outline-variant bg-light-surface-container px-4 py-1.5 font-label text-label-md text-light-on-surface-variant opacity-80 cursor-not-allowed">
                    <span className="material-symbols-outlined text-[18px]">lock</span>
                    {motherAssignmentRoleLabel(a)}
                    {[a.mosque_name, a.complex_name].filter(Boolean).length
                      ? ` — ${[a.mosque_name, a.complex_name].filter(Boolean).join(' — ')}` : ''}
                    : في انتظار موافقة المشرف
                  </span>
                ))}
                {myApproval.rejected.map((a) => (
                  <span key={a.id} role="status"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-light-error/40 bg-light-error/10 px-4 py-1.5 font-label text-label-md text-light-error">
                    طلب دور «{motherAssignmentRoleLabel(a)}» رُفض من المشرف
                  </span>
                ))}
              </div>
            )}
          </>
        )}
        <AnimatePresence mode="wait">
          <motion.div
            key={viewKey}
            initial={initialAnim}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={exitAnim}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="min-h-screen"
          >
            <WorkspaceErrorBoundary
              onReset={() => void syncCurrentUserFromDb()}
              onLogout={() => void handleLogout()}
            >
              {content}
            </WorkspaceErrorBoundary>
          </motion.div>
        </AnimatePresence>
      </>
    );
  };

  if (bootstrapping) {
    return renderAnimatedView(
      'bootstrapping',
      <SplashLoader
        statusMessage="جارٍ التحقق من الجلسة ومزامنة البيانات..."
        stepLabel="الخطوة 1 من 2"
        percent={55}
      />,
      'splash'
    );
  }

  if (!currentUser) {
    return renderAnimatedView(
      'login-screen',
      <LoginScreen initialError={loginError} onAuthenticated={handleAuthenticated} />,
      'login'
    );
  }

  const availableRoles = [...new Set([
    ...getUserEffectiveRoles(currentUser),
    ...myApproval.active
      .map((a) => mapMotherRole(a.role))
      .filter((r): r is UserRole => Boolean(r)),
  ])];
  const effectiveRole: UserRole =
    activeRole && availableRoles.includes(activeRole) ? activeRole : currentUser.role;
  const approvedAssignment = myApproval.active.find(
    (a) => mapMotherRole(a.role) === effectiveRole,
  );
  const effectiveUser: UserProfile =
    effectiveRole === currentUser.role && !approvedAssignment
      ? currentUser
      : {
          ...currentUser,
          role: effectiveRole,
          roleTitle: ROLE_TO_LABEL[effectiveRole] || currentUser.roleTitle,
          ...(approvedAssignment
            ? {
                complexId: (approvedAssignment.complex_id as string | null) ?? currentUser.complexId,
                assignedComplex: (approvedAssignment.complex_name as string | null) ?? currentUser.assignedComplex,
                mosqueId: (approvedAssignment.mosque_id as string | null) ?? currentUser.mosqueId,
                mosqueIds: approvedAssignment.mosque_id
                  ? [approvedAssignment.mosque_id as string]
                  : currentUser.mosqueIds,
                halqaId: (approvedAssignment.halaqa_id as string | null) ?? currentUser.halqaId,
              }
            : {}),
        };

  if (effectiveRole === 'complex_manager') {
    return renderAnimatedView(
      `ws-complex-${currentUser.id}-${effectiveRole}`,
      <>
        <EscortNoticeBanner currentUser={effectiveUser} />
        <ComplexManagerWorkspace currentUser={effectiveUser} onLogout={handleLogout} />
      </>,
      'workspace'
    );
  }

  if (effectiveRole === 'admin_supervisor') {
    return renderAnimatedView(
      `ws-admin-sup-${currentUser.id}-${effectiveRole}`,
      <>
        <EscortNoticeBanner currentUser={effectiveUser} />
        <AdminSupWorkspace currentUser={effectiveUser} onLogout={handleLogout} />
      </>,
      'workspace'
    );
  }

  if (effectiveRole === 'edu_supervisor' || effectiveRole === 'supervisor') {
    return renderAnimatedView(
      `ws-edu-sup-${currentUser.id}-${effectiveRole}`,
      <>
        <EscortNoticeBanner currentUser={effectiveUser} />
        <EduSupWorkspace currentUser={effectiveUser} onLogout={handleLogout} />
      </>,
      'workspace'
    );
  }

  if (effectiveRole === 'admin_staff') {
    return renderAnimatedView(
      `ws-admin-staff-${currentUser.id}-${effectiveRole}`,
      <>
        <EscortNoticeBanner currentUser={effectiveUser} />
        <AdminStaffWorkspace currentUser={effectiveUser} onLogout={handleLogout} />
      </>,
      'workspace'
    );
  }

  if (effectiveRole === 'edu_coordinator' || effectiveRole === 'coordinator') {
    return renderAnimatedView(
      `ws-edu-coord-${currentUser.id}-${effectiveRole}`,
      <>
        <EscortNoticeBanner currentUser={effectiveUser} />
        <EduCoordWorkspace currentUser={effectiveUser} onLogout={handleLogout} />
      </>,
      'workspace'
    );
  }

  if (effectiveRole === 'teacher') {
    return renderAnimatedView(
      `ws-teacher-${currentUser.id}-${effectiveRole}`,
      <>
        <EscortNoticeBanner currentUser={effectiveUser} />
        <TeacherWorkspace currentUser={effectiveUser} onLogout={handleLogout} />
      </>,
      'workspace'
    );
  }

  if (effectiveRole === 'parent') {
    return renderAnimatedView(
      `ws-parent-${currentUser.id}`,
      <ParentWorkspace currentUser={effectiveUser} onLogout={handleLogout} />,
      'workspace'
    );
  }

  if (effectiveRole === 'student') {
    return renderAnimatedView(
      `ws-student-${currentUser.id}`,
      <StudentWorkspace currentUser={effectiveUser} onLogout={handleLogout} />,
      'workspace'
    );
  }

  if (effectiveRole === 'display') {
    return renderAnimatedView(
      `ws-display-${currentUser.id}-${effectiveRole}`,
      <DisplayWorkspace currentUser={effectiveUser} onLogout={handleLogout} />,
      'workspace'
    );
  }

  // Non-system-admin fallback views (Evaluator/General)
  if (currentUser.role !== 'system_admin') {
    return renderAnimatedView(
      `ws-companion-${currentUser.id}`,
      <>
        <EscortNoticeBanner currentUser={currentUser} />
        <CompanionTripView currentUser={currentUser} onLogout={handleLogout} />
      </>,
      'workspace'
    );
  }

  // System Admin Workspace Header & Action Resolution
  let pageTitle = 'لوحة مدير النظام — الرئيسية';
  let pageSubtitle: string | undefined = 'الإحصائيات الحية للمستخدمين والمتصلين الآن عبر المنصة';
  let headerAction: React.ReactNode = (
    <span className="hidden sm:inline-flex px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md">
      متصل
    </span>
  );

  if (activeTab === 'complexes') {
    if (!selectedComplex) {
      pageTitle = 'إدارة المجمعات القرآنية';
      pageSubtitle = 'اختر مجمعًا لعرض تفاصيله أو أنشئ مجمعًا جديدًا';
      headerAction = (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateComplexOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>إنشاء مجمع</span>
          </button>
        </div>
      );
    } else if (complexSection === 'overview') {
      pageTitle = `${selectedComplex.name} — إدارة الأقسام والنسخ الاحتياطي`;
      pageSubtitle =
        'اختر أحد التبويبات المربعة لإدارة المساجد والمشرفين والمعلمين وأولياء الأمور والطلاب';
      headerAction = (
        <button
          type="button"
          onClick={() => setSelectedComplex(null)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low transition-colors shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
          <span>رجوع للمجمعات</span>
        </button>
      );
    } else {
      const sectionNames: Record<Exclude<ComplexSectionTab, 'overview'>, string> = {
        data_sheet: 'تعديل جداول البيانات',
        mosques: 'مساجد المجمع',
        supervisors: 'المشرفون والمنسقون',
        teachers: 'معلمو المجمع',
        parents: 'أولياء أمور المجمع',
        students: 'طلاب المجمع',
      };
      pageTitle = `${sectionNames[complexSection]} — ${selectedComplex.name}`;
      pageSubtitle = undefined;
      headerAction = (
        <button
          type="button"
          onClick={() => setComplexSection('overview')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low transition-colors shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
          <span>رجوع لتفاصيل المجمع</span>
        </button>
      );
    }
  } else if (activeTab === 'accounts') {
    pageTitle = 'إدارة الحسابات وروابط الدخول المباشر';
    pageSubtitle = 'الحسابات وروابط الدخول المباشر';
    headerAction = (
      <button
        type="button"
        onClick={() => setLinksModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
      >
        <span className="material-symbols-outlined text-[18px]">link</span>
        <span>إنشاء ونسخ الروابط</span>
      </button>
    );
  }

  const transitionKey =
    activeTab === 'complexes' && selectedComplex
      ? `complex-${selectedComplex.id}-${complexSection === 'overview' ? 'overview' : 'sub'}`
      : activeTab;

  return renderAnimatedView(
    `ws-system-admin-${currentUser.id}`,
    <>
      {quotaBanner}
      <AdminLayout
      currentUser={currentUser}
      activeTab={activeTab}
      title={pageTitle}
      subtitle={pageSubtitle}
      headerAction={headerAction}
      toast={toast}
      schemaMissing={schemaMissing}
      onDismissToast={() => setToast(null)}
      onShowToast={setToast}
      onNavigateTab={(tab) => {
        if (tab !== activeTab || selectedComplex) {
          setAdminTabSwitching(true);
          window.setTimeout(() => setAdminTabSwitching(false), 160);
        }
        setActiveTab(tab);
        if (tab !== 'complexes') {
          setSelectedComplex(null);
          setComplexSection('overview');
        } else {
          setSelectedComplex(null);
        }
      }}
      onLogout={handleLogout}
    >
      {adminTabSwitching ? (
        <SectionSkeleton cardsCount={3} rowsCount={4} />
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={transitionKey}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            {activeTab === 'home' && (
            <AdminHome
              onNavigateTab={(tab) => {
                setActiveTab(tab);
                setSelectedComplex(null);
              }}
              onShowToast={setToast}
              onSchemaMissing={setSchemaMissing}
            />
          )}

          {activeTab === 'complexes' && !selectedComplex && (
            <AdminComplexes
              createModalOpen={createComplexOpen}
              onCloseCreateModal={() => setCreateComplexOpen(false)}
              onOpenCreateModal={() => setCreateComplexOpen(true)}
              jsonUploadModalOpen={complexJsonUploadOpen}
              onCloseJsonUploadModal={() => setComplexJsonUploadOpen(false)}
              onOpenJsonUploadModal={() => setComplexJsonUploadOpen(true)}
              jsonGuideModalOpen={complexJsonGuideOpen}
              onCloseJsonGuideModal={() => setComplexJsonGuideOpen(false)}
              onOpenJsonGuideModal={() => setComplexJsonGuideOpen(true)}
              onOpenComplex={(c) => {
                setSelectedComplex(c);
                setComplexSection('overview');
              }}
              onShowToast={setToast}
              onSchemaMissing={setSchemaMissing}
            />
          )}

          {activeTab === 'complexes' && selectedComplex && (
            <AdminComplexDetail
              complex={selectedComplex}
              activeSection={complexSection}
              onChangeSection={setComplexSection}
              onBackToComplexes={() => setSelectedComplex(null)}
              onShowToast={setToast}
              onSchemaMissing={setSchemaMissing}
            />
          )}

            {activeTab === 'accounts' && (
              <AdminAccounts
                linksModalOpen={linksModalOpen}
                onCloseLinksModal={() => setLinksModalOpen(false)}
                onShowToast={setToast}
                onSchemaMissing={setSchemaMissing}
                currentUserId={currentUser.id}
                onPreviewGroupLink={(gid) => {
                  const nextUrl = `${window.location.pathname}?group=${encodeURIComponent(gid)}`;
                  window.history.replaceState({}, document.title, nextUrl);
                  setGroupPortalId(gid);
                }}
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </AdminLayout>
    </>,
    'workspace'
  );
}
