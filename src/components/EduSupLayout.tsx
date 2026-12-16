import React, { useEffect, useState } from 'react';
import { LATEST_SQL_SCHEMA } from '../data/sqlSchema';
import { EduSupTab, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { BrandLogo, LivingBackground } from './BrandLogo';

interface EduSupLayoutProps {
  currentUser: UserProfile;
  complexName?: string;
  activeTab: EduSupTab;
  pendingCommitteesCount?: number;
  delayedTransfersCount?: number;
  stumblesCount?: number;
  topBanner?: React.ReactNode;
  title: string;
  subtitle?: string;
  statusBadge?: React.ReactNode;
  headerAction?: React.ReactNode;
  toast: ToastMessage | null;
  schemaMissing?: boolean;
  onDismissToast: () => void;
  onShowToast: (toast: ToastMessage) => void;
  onNavigateTab: (tab: EduSupTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const EduSupLayout: React.FC<EduSupLayoutProps> = ({
  currentUser,
  complexName,
  activeTab,
  pendingCommitteesCount = 0,
  delayedTransfersCount = 0,
  stumblesCount = 0,
  topBanner,
  title,
  subtitle,
  statusBadge,
  headerAction,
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
    id: EduSupTab;
    label: string;
    icon: string;
    badgeCount?: number;
    keepRedWhenActive?: boolean;
  }> = [
    { id: 'home', label: 'الرئيسية', icon: 'dashboard' },
    {
      id: 'committees',
      label: 'اللجان',
      icon: 'groups',
      badgeCount: pendingCommitteesCount,
      keepRedWhenActive: true,
    },
    { id: 'attendance', label: 'التحضير', icon: 'fact_check' },
    { id: 'approved_results', label: 'النتائج المعتمدة', icon: 'verified' },
    { id: 'honor_roll', label: 'لوحة الشرف', icon: 'emoji_events' },
    { id: 'criteria', label: 'معايير التقييم', icon: 'tune' },
    {
      id: 'stumbles',
      label: 'المشاكل والتعثرات',
      icon: 'trending_down',
      badgeCount: stumblesCount,
    },
    { id: 'members_perf', label: 'أداء الأعضاء', icon: 'analytics' },
    { id: 'teachers', label: 'المعلمون', icon: 'school' },
    { id: 'mosques', label: 'المساجد', icon: 'mosque' },
    { id: 'allocation', label: 'التوزيع', icon: 'hub' },
    {
      id: 'live_ops',
      label: 'العمليات المباشرة',
      icon: 'bolt',
      badgeCount: delayedTransfersCount,
    },
    { id: 'accounts', label: 'الحسابات', icon: 'manage_accounts' },
    { id: 'reports', label: 'التقارير', icon: 'description' },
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
                  المشرف التعليمي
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
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                        active && !item.keepRedWhenActive
                          ? 'bg-light-on-primary/20 text-light-on-primary'
                          : active && item.keepRedWhenActive
                          ? 'bg-light-error text-light-on-error ring-1 ring-white/50'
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
          <div className="px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60">
            <span className="block font-label text-label-md text-light-on-surface truncate">
              {currentUser.name}
            </span>
            {complexName && (
              <span className="block text-body-sm text-light-primary truncate">{complexName}</span>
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
              className="relative lg:hidden p-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-on-surface min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
              aria-label="فتح القائمة"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
              {pendingCommitteesCount + stumblesCount + delayedTransfersCount > 0 && (
                <span
                  aria-label="تنبيهات جديدة في القائمة"
                  className="absolute -top-1 -left-1 min-w-[18px] h-[18px] px-1 rounded-full bg-light-error text-light-on-error font-mono text-[10px] font-bold flex items-center justify-center tabular-nums"
                >
                  {pendingCommitteesCount + stumblesCount + delayedTransfersCount}
                </span>
              )}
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

          {(statusBadge || headerAction) && (
            <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
              {statusBadge}
              {headerAction}
            </div>
          )}
        </header>

        <main className="flex-1 p-3 sm:p-5 lg:p-7 max-w-6xl w-full min-w-0 mx-auto flex flex-col gap-5 sm:gap-6">
          {topBanner}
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
