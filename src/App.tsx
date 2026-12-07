import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AdminAccounts } from './components/AdminAccounts';
import { AdminComplexDetail } from './components/AdminComplexDetail';
import { AdminComplexes } from './components/AdminComplexes';
import { AdminHome } from './components/AdminHome';
import { AdminLayout, ToastMessage } from './components/AdminLayout';
import { AdminSupWorkspace } from './components/AdminSupWorkspace';
import { BrandLogo, LivingBackground } from './components/BrandLogo';
import { ComplexManagerWorkspace } from './components/ComplexManagerWorkspace';
import { EduSupWorkspace } from './components/EduSupWorkspace';
import { SectionSkeleton, SplashLoader } from './components/LoadingViews';
import { LoginScreen } from './components/LoginScreen';
import {
  authenticateByDirectLink,
  authenticateByNationalId,
  markUserOffline,
  sendPresenceHeartbeat,
} from './services/platformService';
import {
  AdminNavTab,
  ComplexRecord,
  ComplexSectionTab,
  ROLE_TO_LABEL,
  UserProfile,
} from './types';

const SESSION_KEY = 'qd_active_nid';

export default function App() {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(true);
  const [loginError, setLoginError] = useState<{ title: string; message: string } | null>(null);

  // System Admin Navigation State
  const [activeTab, setActiveTab] = useState<AdminNavTab>('home');
  const [selectedComplex, setSelectedComplex] = useState<ComplexRecord | null>(null);
  const [complexSection, setComplexSection] = useState<ComplexSectionTab>('overview');
  const [createComplexOpen, setCreateComplexOpen] = useState(false);
  const [linksModalOpen, setLinksModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [adminTabSwitching, setAdminTabSwitching] = useState(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const handleAuthenticated = useCallback((user: UserProfile) => {
    setCurrentUser(user);
    setLoginError(null);
    setActiveTab('home');
    setSelectedComplex(null);
    setComplexSection('overview');
    try {
      sessionStorage.setItem(SESSION_KEY, user.nationalId);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    const initAuth = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlId = params.get('id');
        const urlToken = params.get('token');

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
        if (savedNid && /^\d{10}$/.test(savedNid)) {
          const res = await authenticateByNationalId(savedNid);
          if (!active) return;
          if (res.user) {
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

  // Live presence heartbeat while logged in
  useEffect(() => {
    if (!currentUser) return;
    const interval = window.setInterval(() => {
      sendPresenceHeartbeat(currentUser.id);
    }, 60000);
    return () => window.clearInterval(interval);
  }, [currentUser]);

  const handleLogout = async () => {
    const uid = currentUser?.id;
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    setCurrentUser(null);
    setToast(null);
    setSchemaMissing(false);
    if (uid) {
      await markUserOffline(uid);
    }
  };

  const quotaBanner = mapsQuotaExceeded ? (
    <div
      role="alert"
      dir="rtl"
      className="sticky top-0 z-50 w-full bg-warning-container text-on-warning-container border-b border-warning/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2 text-body-sm">
        <span className="material-symbols-outlined text-[18px]">warning</span>
        <span>
          تم بلوغ الحد المجاني لحصة استخدام خرائط جوجل (Google Maps API Quota). يرجى مراجعة تفاصيل الحصة والربط السحابي لإعادة التفعيل.
        </span>
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-label text-light-primary"
        >
          تفاصيل الحصة وحل المشكلة
        </a>
      </div>
      <button
        type="button"
        onClick={() => setMapsQuotaExceeded(false)}
        className="p-1 rounded-sm hover:bg-light-on-surface/10"
        aria-label="إغلاق تنبيه الخرائط"
      >
        <span className="material-symbols-outlined text-[18px]">close</span>
      </button>
    </div>
  ) : null;

  if (bootstrapping) {
    return (
      <SplashLoader
        statusMessage="جارٍ التحقق من الجلسة ومزامنة البيانات..."
        stepLabel="الخطوة 1 من 2"
        percent={55}
      />
    );
  }

  if (!currentUser) {
    return (
      <>
        {quotaBanner}
        <LoginScreen initialError={loginError} onAuthenticated={handleAuthenticated} />
      </>
    );
  }

  if (currentUser.role === 'complex_manager') {
    return (
      <>
        {quotaBanner}
        <ComplexManagerWorkspace currentUser={currentUser} onLogout={handleLogout} />
      </>
    );
  }

  if (currentUser.role === 'admin_supervisor') {
    return (
      <>
        {quotaBanner}
        <AdminSupWorkspace currentUser={currentUser} onLogout={handleLogout} />
      </>
    );
  }

  if (currentUser.role === 'edu_supervisor') {
    return (
      <>
        {quotaBanner}
        <EduSupWorkspace currentUser={currentUser} onLogout={handleLogout} />
      </>
    );
  }

  // Non-system-admin authenticated landing view (until remaining role dashboards are added)
  if (currentUser.role !== 'system_admin') {
    return (
      <div className="min-h-screen relative overflow-hidden flex flex-col justify-between p-6 sm:p-10 bg-light-surface">
        <LivingBackground variant="platform" />
        <header className="relative z-10 max-w-4xl w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo size={40} />
            <div>
              <span className="font-headline text-title-md text-light-on-surface block leading-tight">
                اليوم القرآني
              </span>
              <span className="font-body text-body-sm text-light-primary block leading-tight">
                {ROLE_TO_LABEL[currentUser.role] || currentUser.roleTitle}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-error font-label text-label-md"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            <span>تسجيل الخروج</span>
          </button>
        </header>

        <main className="relative z-10 max-w-lg w-full mx-auto bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 flex flex-col gap-4 text-center shadow-sm">
          <div className="w-12 h-12 mx-auto rounded-full bg-success-container text-on-success-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[26px]">verified_user</span>
          </div>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            مرحبًا، {currentUser.name}
          </h1>
          <p className="text-body-md text-light-on-surface-variant">{currentUser.redirectMessage}</p>
          <div className="bg-light-surface-container-low border border-light-outline-variant rounded p-4 text-right flex flex-col gap-1.5 text-body-sm">
            <div>
              <span className="text-light-on-surface-variant">الصفة: </span>
              <strong className="text-light-primary">
                {ROLE_TO_LABEL[currentUser.role] || currentUser.roleTitle}
              </strong>
            </div>
            <div>
              <span className="text-light-on-surface-variant">رقم الهوية: </span>
              <span className="font-mono tabular-nums">{currentUser.nationalId}</span>
            </div>
            {currentUser.assignedComplex && (
              <div>
                <span className="text-light-on-surface-variant">المجمع: </span>
                <strong>{currentUser.assignedComplex}</strong>
              </div>
            )}
          </div>
        </main>

        <footer className="relative z-10 max-w-4xl w-full mx-auto text-center text-body-sm text-light-on-surface-variant">
          منصة اليوم القرآني المستقلة
        </footer>
      </div>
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
      pageSubtitle = 'اختر مجمعًا لعرض تفاصيله أو أنشئ مجمعًا جديدًا مع ربط مديره';
      headerAction = (
        <button
          type="button"
          onClick={() => setCreateComplexOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          <span>إنشاء مجمع</span>
        </button>
      );
    } else if (complexSection === 'overview') {
      pageTitle = `${selectedComplex.name} — إدارة الأقسام والنسخ الاحتياطي`;
      pageSubtitle =
        'اختر أحد التبويبات المربعة لإدارة المساجد والمشرفين والمعلمين وأولياء الأمور والطلاب';
      headerAction = (
        <button
          type="button"
          onClick={() => setSelectedComplex(null)}
          className="px-3 py-2 rounded-sm border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low"
        >
          العودة للمجمعات
        </button>
      );
    } else {
      const sectionNames: Record<Exclude<ComplexSectionTab, 'overview'>, string> = {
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
          className="px-3 py-2 rounded-sm border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low"
        >
          تفاصيل المجمع
        </button>
      );
    }
  } else if (activeTab === 'accounts') {
    pageTitle = 'إدارة الحسابات وروابط الدخول المباشر';
    pageSubtitle = 'إنشاء وتعديل وحذف الحسابات وتوليد روابط دخول مباشر لمجموعة مخصصة أو أفراد';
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

  return (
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
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </AdminLayout>
    </>
  );
}
