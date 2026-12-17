import React, { useEffect, useState } from 'react';
import { EduCoordTab, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { BrandLogo, LivingBackground } from './BrandLogo';

interface EduCoordLayoutProps {
  currentUser: UserProfile;
  mosqueName: string;
  activeTab: EduCoordTab;
  pageTitle: string;
  pageSubtitle?: string;
  mosqueSwitcher?: React.ReactNode;
  statusBadge?: React.ReactNode;
  headerAction?: React.ReactNode;
  pendingApprovalsCount?: number;
  committeeSuspended?: boolean;
  toast: ToastMessage | null;
  onDismissToast: () => void;
  onSelectTab: (tab: EduCoordTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: EduCoordTab; label: string; icon: string }[] = [
  { id: 'home', label: 'الرئيسية', icon: 'dashboard' },
  { id: 'halaqat', label: 'الحلقات', icon: 'menu_book' },
  { id: 'approvals', label: 'موافقات', icon: 'fact_check' },
  { id: 'honor_roll', label: 'لوحة الشرف', icon: 'emoji_events' },
  { id: 'accounts', label: 'الحسابات', icon: 'manage_accounts' },
  { id: 'committee', label: 'اللجنة والاختبار', icon: 'groups' },
];

export const EduCoordLayout: React.FC<EduCoordLayoutProps> = ({
  currentUser,
  mosqueName,
  activeTab,
  pageTitle,
  pageSubtitle,
  mosqueSwitcher,
  statusBadge,
  headerAction,
  pendingApprovalsCount = 0,
  committeeSuspended = false,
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

  const handleNavClick = (tab: EduCoordTab) => {
    setMobileOpen(false);
    onSelectTab(tab);
  };

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col lg:flex-row bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-30 bg-light-on-surface/40 lg:hidden animate-backdrop-in"
        />
      )}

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
                  المنسق التعليمي — {mosqueName || 'المجمع'}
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

          <nav
            className="p-2.5 flex flex-col gap-0.5 overflow-y-auto overscroll-contain flex-1 min-h-0"
            aria-label="قائمة المنسق التعليمي"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 min-h-[42px] lg:min-h-[38px] rounded-sm font-label text-label-md transition-colors text-right shrink-0 ${
                    isActive
                      ? 'bg-light-primary text-light-on-primary'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'approvals' && pendingApprovalsCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums shrink-0 ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-warning-container text-on-warning-container'
                      }`}
                    >
                      {pendingApprovalsCount}
                    </span>
                  )}
                  {item.id === 'committee' && committeeSuspended && (
                    <span className="w-2.5 h-2.5 rounded-full bg-warning shrink-0" title="اللجنة معلّقة" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-2.5 sm:p-3 border-t border-light-outline-variant flex flex-col gap-1.5 shrink-0 bg-light-surface-container-lowest">
          <div className="px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60">
            <span className="font-label text-label-md text-light-on-surface block truncate">
              {currentUser.name}
            </span>
            <span className="font-mono text-[11px] text-light-on-surface-variant block tabular-nums">
              {currentUser.nationalId}
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[42px] rounded-sm text-light-error hover:bg-light-error-container/30 font-label text-label-md transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              logout
            </span>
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
              className="lg:hidden p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-on-surface shrink-0"
              aria-label="فتح القائمة"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-title text-title-md text-light-on-surface truncate">
                {pageTitle}
              </h1>
              {pageSubtitle && (
                <span className="text-body-sm text-light-on-surface-variant hidden sm:block truncate">
                  {pageSubtitle}
                </span>
              )}
            </div>
          </div>

          {(mosqueSwitcher || statusBadge || headerAction) && (
            <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
              {mosqueSwitcher}
              {statusBadge}
              {headerAction}
            </div>
          )}
        </header>

        <main className="flex-1 p-3 sm:p-5 lg:p-7 max-w-6xl w-full min-w-0 mx-auto flex flex-col gap-5 sm:gap-6">
          {toast && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded border font-label text-label-md ${
                toast.type === 'error'
                  ? 'bg-light-error-container text-light-on-error-container border-light-error/30'
                  : toast.type === 'warning'
                  ? 'bg-warning-container text-on-warning-container border-warning/30'
                  : 'bg-success-container text-on-success-container border-success/20'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={onDismissToast}
                className="p-0.5 rounded hover:bg-black/5 shrink-0"
                aria-label="إغلاق التنبيه"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
};
