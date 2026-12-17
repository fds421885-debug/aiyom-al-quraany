import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { TeacherTab, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { QuranDayPhaseInfo } from './ComplexQuranDay';

interface TeacherLayoutProps {
  currentUser: UserProfile;
  mosqueName: string;
  halqaSubtitle: string;
  isInsideQuranDay: boolean;
  distributionConfirmed: boolean;
  phaseInfo?: QuranDayPhaseInfo;
  activeTab: TeacherTab;
  title: string;
  subtitle?: string;
  mosqueSwitcher?: React.ReactNode;
  headerAction?: React.ReactNode;
  rejectedCount?: number;
  transferringStudents?: UserProfile[];
  toast: ToastMessage | null;
  onDismissToast: () => void;
  onSelectTab: (tab: TeacherTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const TeacherLayout: React.FC<TeacherLayoutProps> = ({
  currentUser,
  mosqueName,
  halqaSubtitle,
  isInsideQuranDay,
  distributionConfirmed,
  phaseInfo,
  activeTab,
  title,
  subtitle,
  mosqueSwitcher,
  headerAction,
  rejectedCount = 0,
  transferringStudents = [],
  toast,
  onDismissToast,
  onSelectTab,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const navItems: Array<{
    id: TeacherTab;
    label: string;
    icon: string;
    badge?: number;
    highlight?: boolean;
  }> = isInsideQuranDay
    ? [
        { id: 'home', label: 'الرئيسية', icon: 'dashboard' },
        ...(distributionConfirmed
          ? [{ id: 'recitation' as TeacherTab, label: 'قراءة', icon: 'menu_book', highlight: true }]
          : []),
      ]
    : [
        { id: 'home', label: 'الرئيسية', icon: 'dashboard' },
        { id: 'students', label: 'الطلاب', icon: 'school' },
        {
          id: 'nominations',
          label: 'المرشحون',
          icon: 'how_to_reg',
          badge: rejectedCount > 0 ? rejectedCount : undefined,
        },
      ];

  const handleNavClick = (tab: TeacherTab) => {
    setMobileOpen(false);
    onSelectTab(tab);
  };

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col lg:flex-row bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 z-30 bg-light-on-surface/40 lg:hidden"
          />
        )}
      </AnimatePresence>

      <aside
        className={`fixed top-0 right-0 z-40 h-dvh w-[260px] lg:w-[244px] xl:w-[260px] shrink-0 bg-light-surface-container-lowest/95 backdrop-blur-sm border-l border-light-outline-variant flex flex-col justify-between overflow-hidden lg:sticky lg:top-0 lg:self-start transition-transform duration-200 ease-out ${
          mobileOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          <div className="h-16 px-4 border-b border-light-outline-variant flex items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo size={34} />
              <div className="min-w-0">
                <span className="font-headline text-title-md text-light-on-surface block leading-tight truncate">
                  اليوم القرآني
                </span>
                <span className="font-body text-body-sm text-light-primary block leading-tight truncate">
                  {halqaSubtitle || `المعلم — ${currentUser.name}`}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-sm text-light-on-surface-variant hover:bg-light-surface-container-low"
              aria-label="إغلاق القائمة"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <nav className="p-2.5 flex flex-col gap-0.5" aria-label="قائمة المعلم">
              <AnimatePresence initial={false}>
                {navItems.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <motion.button
                      key={item.id}
                      layout
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 12 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 min-h-[42px] lg:min-h-[38px] rounded-sm font-label text-label-md transition-colors text-right shrink-0 ${
                        isActive
                          ? 'bg-light-primary text-light-on-primary'
                          : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="material-symbols-outlined text-[18px] shrink-0">
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums shrink-0 ${
                            isActive
                              ? 'bg-light-on-primary/20 text-light-on-primary'
                              : 'bg-light-error-container text-light-on-error-container'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                      {item.highlight && !isActive && (
                        <span className="w-2 h-2 rounded-full bg-success animate-pulse shrink-0" />
                      )}
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            </nav>

            {isInsideQuranDay && !distributionConfirmed && (
              <div className="mx-3 mb-3 p-3 rounded-sm bg-warning-container/60 border border-warning/25 text-on-warning-container text-body-sm">
                <div className="flex items-center gap-1.5 font-label text-label-sm mb-1">
                  <span className="material-symbols-outlined text-[16px]">lock_clock</span>
                  <span>تبويب «قراءة» مغلق مؤقتاً</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  سيظهر تبويب «قراءة» تلقائياً فور تأكيد المشرف التعليمي لـ «تم التوزيع».
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="p-2.5 sm:p-3 border-t border-light-outline-variant flex flex-col gap-1.5 shrink-0 bg-light-surface-container-lowest">
          <div className="px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60 text-body-sm">
            <span className="font-label text-light-on-surface block truncate">
              {currentUser.name}
            </span>
            <span className="text-[11px] text-light-on-surface-variant block truncate">
              {mosqueName || 'المسجد'}
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[42px] rounded-sm text-light-error hover:bg-light-error-container/30 font-label text-label-md"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        <header className="min-h-16 py-2 bg-light-surface-container-lowest/95 backdrop-blur-sm border-b border-light-outline-variant px-3 sm:px-6 flex flex-wrap items-center justify-between gap-2 sm:gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-sm border border-light-outline-variant bg-light-surface-container-low shrink-0"
              aria-label="القائمة"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-title text-title-md text-light-on-surface truncate">{title}</h1>
              {subtitle && (
                <span className="text-body-sm text-light-on-surface-variant hidden sm:block truncate">
                  {subtitle}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
            {mosqueSwitcher}
            {headerAction}
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-label text-label-md whitespace-nowrap ${
                isInsideQuranDay
                  ? 'bg-success-container text-on-success-container'
                  : phaseInfo
                  ? phaseInfo.badgeClass
                  : 'bg-light-surface-container-high text-light-on-surface-variant'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isInsideQuranDay
                    ? 'bg-success animate-pulse'
                    : phaseInfo?.isLastMinute
                    ? 'bg-white animate-ping'
                    : 'bg-light-outline'
                }`}
              />
              <span>
                {isInsideQuranDay
                  ? 'داخل اليوم القرآني'
                  : phaseInfo
                  ? phaseInfo.badgeText
                  : 'خارج اليوم القرآني'}
              </span>
            </span>
          </div>
        </header>

        {/* Compact non-blocking animated transfer status bar (disappears automatically when Admin Staff delivers student) */}
        <AnimatePresence>
          {transferringStudents.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="overflow-hidden border-b border-light-primary/20 bg-info-container/85 text-on-info-container"
            >
              <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center gap-2 text-body-sm">
                <motion.span
                  animate={{ x: [0, -5, 0] }}
                  transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
                  className="material-symbols-outlined text-[18px] text-light-primary shrink-0"
                >
                  directions_walk
                </motion.span>
                <span className="font-label text-label-md">
                  حركة النقل الجارية ({transferringStudents.length}):
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {transferringStudents.map((stu) => {
                    const dest =
                      stu.recitationStatus === 'سمّع كاملاً'
                        ? `لجنة ${stu.assignedCommittee || 'الاختبار'}`
                        : stu.assignedCommittee || 'حلقتك';
                    return (
                      <span
                        key={stu.id}
                        className="px-2 py-0.5 rounded-full bg-light-surface-container-lowest/90 border border-light-primary/25 text-light-primary font-label text-label-sm"
                      >
                        {stu.name} ← {dest} (بانتظار الإداري)
                      </span>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Toast Feedback */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="fixed bottom-4 left-4 right-4 sm:right-auto sm:min-w-[320px] sm:max-w-md z-50"
            >
              <div
                className={`px-4 py-3 rounded-md border shadow-md flex items-center justify-between gap-3 ${
                  toast.type === 'error'
                    ? 'bg-light-error-container text-light-on-error-container border-light-error/30'
                    : toast.type === 'warning'
                    ? 'bg-warning-container text-on-warning-container border-warning/30'
                    : 'bg-success-container text-on-success-container border-success/30'
                }`}
              >
                <span className="font-label text-label-md">{toast.text}</span>
                <button
                  type="button"
                  onClick={onDismissToast}
                  className="p-0.5 opacity-80 hover:opacity-100"
                  aria-label="إغلاق التنبيه"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <main className="flex-1 p-3 sm:p-5 lg:p-7 max-w-6xl w-full min-w-0 mx-auto">{children}</main>
      </div>
    </div>
  );
};

