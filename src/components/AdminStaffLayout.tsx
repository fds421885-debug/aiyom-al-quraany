import React, { useEffect, useState } from 'react';
import { LATEST_SQL_SCHEMA } from '../data/sqlSchema';
import { AdminStaffTab, SupervisorTaskRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { BrandLogo, LivingBackground } from './BrandLogo';

interface AdminStaffLayoutProps {
  currentUser: UserProfile;
  mosqueName?: string;
  complexName?: string;
  activeTab: AdminStaffTab;
  pendingTasksCount?: number;
  myDoingTask?: SupervisorTaskRecord | null;
  title: string;
  subtitle?: string;
  statusBadge?: React.ReactNode;
  headerAction?: React.ReactNode;
  mosqueSwitcher?: React.ReactNode;
  toast: ToastMessage | null;
  schemaMissing?: boolean;
  onDismissToast: () => void;
  onShowToast: (toast: ToastMessage) => void;
  onNavigateTab: (tab: AdminStaffTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const AdminStaffLayout: React.FC<AdminStaffLayoutProps> = ({
  currentUser,
  mosqueName,
  complexName,
  activeTab,
  pendingTasksCount = 0,
  myDoingTask,
  title,
  subtitle,
  statusBadge,
  headerAction,
  mosqueSwitcher,
  toast,
  schemaMissing,
  onDismissToast,
  onShowToast,
  onNavigateTab,
  onLogout,
  children,
}) => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const navItems: Array<{
    id: AdminStaffTab;
    label: string;
    icon: string;
    badgeCount?: number;
  }> = [
    { id: 'home', label: 'الرئيسية', icon: 'dashboard' },
    { id: 'students', label: 'الطلاب', icon: 'school' },
    { id: 'halaqat', label: 'الحلقات', icon: 'menu_book' },
    { id: 'transport', label: 'النقل', icon: 'directions_bus' },
    { id: 'attendance', label: 'التحضير', icon: 'fact_check' },
    { id: 'allocation', label: 'التوزيع', icon: 'hub' },
    {
      id: 'live_tasks',
      label: 'المهام اللحظية',
      icon: 'bolt',
      badgeCount: pendingTasksCount,
    },
    { id: 'history', label: 'سجل مهامي', icon: 'history' },
    { id: 'honor_roll', label: 'لوحة الشرف', icon: 'emoji_events' },
    { id: 'accounts', label: 'الحسابات', icon: 'manage_accounts' },
    { id: 'incidents', label: 'البلاغات', icon: 'report_problem' },
  ];

  const handleCopySql = async () => {
    try {
      await navigator.clipboard?.writeText(LATEST_SQL_SCHEMA);
      onShowToast({
        type: 'success',
        text: 'تم نسخ سكربت SQL Editor المحدث بنجاح.',
      });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ للحافظة تلقائيًا.' });
    }
  };

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col lg:flex-row bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-30 bg-light-on-surface/40 lg:hidden animate-backdrop-in"
        />
      )}

      <aside
        className={`fixed top-0 right-0 z-40 h-dvh w-[260px] lg:w-[244px] xl:w-[260px] shrink-0 bg-light-surface-container-lowest/95 backdrop-blur-sm border-l border-light-outline-variant flex flex-col justify-between overflow-hidden lg:sticky lg:top-0 lg:self-start transition-transform duration-200 ease-out ${
          mobileNavOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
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
                  الإداري الميداني
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1.5 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container-low min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="إغلاق القائمة"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <nav
            className="p-2.5 flex flex-col gap-0.5 overflow-y-auto overscroll-contain flex-1 min-h-0"
            aria-label="التنقل الرئيسي"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigateTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[42px] lg:min-h-[38px] rounded-sm font-label text-label-md transition-colors duration-state-change text-right shrink-0 ${
                    active
                      ? 'bg-light-primary text-light-on-primary'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="whitespace-nowrap truncate">{item.label}</span>
                  </span>
                  {item.badgeCount !== undefined && item.badgeCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] tabular-nums shrink-0 ${
                        active
                          ? 'bg-light-on-primary/20 text-light-on-primary'
                          : 'bg-light-error text-light-on-error'
                      }`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-2.5 sm:p-3 border-t border-light-outline-variant flex flex-col gap-1.5 shrink-0 bg-light-surface-container-lowest">
          {myDoingTask && (
            <button
              type="button"
              onClick={() => onNavigateTab('live_tasks')}
              className="px-3 py-2 rounded-sm bg-warning-container text-on-warning-container border border-warning/30 text-right font-label text-label-md flex items-center justify-between gap-2"
            >
              <span className="truncate">مهمة قيد التنفيذ</span>
              <span className="material-symbols-outlined text-[17px] shrink-0">lock</span>
            </button>
          )}
          <div className="px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60">
            <span className="block font-label text-label-md text-light-on-surface truncate">
              {currentUser.name}
            </span>
            {mosqueName && (
              <span className="block text-body-sm text-light-primary truncate">{mosqueName}</span>
            )}
            {complexName && (
              <span className="block text-body-sm text-light-on-surface-variant truncate">
                {complexName}
              </span>
            )}
            <span className="block font-mono text-body-sm text-light-on-surface-variant tabular-nums">
              {currentUser.nationalId}
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[42px] rounded-sm text-light-error hover:bg-light-error-container/40 font-label text-label-md transition-colors duration-state-change"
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
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-on-surface min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
              aria-label="فتح القائمة"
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

          {(mosqueSwitcher || statusBadge || headerAction) && (
            <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
              {mosqueSwitcher}
              {statusBadge}
              {headerAction}
            </div>
          )}
        </header>

        <main className="flex-1 p-3 sm:p-5 lg:p-7 max-w-6xl w-full min-w-0 mx-auto flex flex-col gap-5 sm:gap-6">
          {schemaMissing && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 rounded border bg-warning-container text-on-warning-container border-warning/30"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[20px] shrink-0">info</span>
                <span className="font-label text-label-md">
                  بعض الجداول أو الأعمدة الجديدة غير مفعلة في قاعدة البيانات بعد. انسخ سكربت SQL المحدث ونفذه في Supabase SQL Editor.
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopySql}
                className="px-3 py-2 min-h-[40px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md shrink-0"
              >
                نسخ SQL المحدث
              </button>
            </div>
          )}

          {toast && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded border ${
                toast.type === 'error'
                  ? 'bg-light-error-container text-light-on-error-container border-light-error/20'
                  : 'bg-success-container text-on-success-container border-success/20'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {toast.type === 'error' ? 'error' : 'check_circle'}
                </span>
                <span className="font-label text-label-md">{toast.text}</span>
              </div>
              <button
                type="button"
                onClick={onDismissToast}
                className="p-1 hover:opacity-75"
                aria-label="إغلاق"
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
