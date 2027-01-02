import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  fetchAllAccounts,
  fetchComplexes,
  fetchLivePlatformStats,
} from '../services/platformService';
import { AdminNavTab, ComplexRecord, LivePlatformStats, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';

interface AdminHomeProps {
  onNavigateTab: (tab: AdminNavTab) => void;
  onShowToast: (toast: ToastMessage) => void;
  onSchemaMissing: (missing: boolean) => void;
}

const INITIAL_STATS: LivePlatformStats = {
  studentsTotal: 0,
  studentsOnline: 0,
  teachersTotal: 0,
  teachersOnline: 0,
  supervisorsTotal: 0,
  supervisorsOnline: 0,
  managersTotal: 0,
  managersOnline: 0,
  complexesCount: 0,
};

function calcPct(online: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((online / total) * 1000) / 10;
}

export const AdminHome: React.FC<AdminHomeProps> = ({
  onNavigateTab,
  onShowToast,
  onSchemaMissing,
}) => {
  const [stats, setStats] = useState<LivePlatformStats>(INITIAL_STATS);
  const [accounts, setAccounts] = useState<UserProfile[]>([]);
  const [complexes, setComplexes] = useState<ComplexRecord[]>([]);
  const [honorComplexId, setHonorComplexId] = useState<string>('all');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  const loadStats = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      const [res, accRes, compRes] = await Promise.all([
        fetchLivePlatformStats(),
        fetchAllAccounts(),
        fetchComplexes(),
      ]);
      setLoading(false);
      setRefreshing(false);
      if (res.schemaMissing) onSchemaMissing(true);
      if (accRes.data) setAccounts(accRes.data);
      if (compRes.data) setComplexes(compRes.data);
      if (res.data) {
        setStats(res.data);
        if (manual) {
          onShowToast({ type: 'success', text: 'تم تحديث إحصائيات المتصلين الآن لحظيًا من قاعدة البيانات.' });
        }
      } else if (res.error && manual) {
        onShowToast({ type: 'error', text: res.error });
      }
    },
    [onSchemaMissing, onShowToast]
  );

  const complexFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'جميع المجمعات' },
      ...complexes.map((c) => ({ value: c.id, label: c.name })),
    ],
    [complexes]
  );

  const filteredHonorUsers = useMemo(
    () =>
      honorComplexId === 'all'
        ? accounts
        : accounts.filter((u) => u.complexId === honorComplexId),
    [accounts, honorComplexId]
  );

  useAutoRefreshOnReturn({
    onRefresh: () => loadStats(false),
    triggerSync,
    completeSync,
    syncTitle: 'تحديث إحصائيات المتصلين...',
    syncSubtitle: 'مزامنة تلقائية عند العودة للتبويب',
    doneTitle: 'تم تحديث الإحصائيات لحظياً',
    doneSubtitle: 'تمت المزامنة مع قاعدة البيانات',
  });

  useEffect(() => {
    loadStats(false);

    const sb = supabase;
    if (!sb) return;

    let timer: number | undefined;
    let hadDisconnect = false;
    const scheduleRefresh = (title = 'تحديث إحصائيات المتصلين...') => {
      triggerSync(title, 'جاري مزامنة قاعدة البيانات لحظياً');
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void loadStats(false).finally(() => {
          completeSync('تم تحديث الإحصائيات لحظياً', 'تمت المزامنة بدون تحديث الصفحة');
        });
      }, 40);
    };

    const channel = sb
      .channel('admin-home-live-stats')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users' },
        () => scheduleRefresh()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'complexes' },
        () => scheduleRefresh()
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          scheduleRefresh('استعادة المزامنة اللحظية...');
        }
      });

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      sb.removeChannel(channel);
    };
  }, [loadStats, triggerSync, completeSync]);

  const stPct = calcPct(stats.studentsOnline, stats.studentsTotal);
  const tcPct = calcPct(stats.teachersOnline, stats.teachersTotal);
  const spPct = calcPct(stats.supervisorsOnline, stats.supervisorsTotal);

  if (loading) {
    return (
      <>
        <SectionSkeleton cardsCount={3} rowsCount={4} />
        <LiveSyncToast state={syncState} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Live Stats Grid: Students, Teachers, Supervisors (Total vs Online) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        {/* Students Card */}
        <LiveUpdatePulse
          watch={`${stats.studentsTotal}-${stats.studentsOnline}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded bg-info-container text-on-info-container flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                  school
                </span>
              </div>
              <div className="min-w-0">
                <span className="font-label text-label-md text-light-on-surface-variant block">
                  الطلاب
                </span>
                <strong className="font-headline text-headline-lg text-light-on-surface tabular-nums">
                  <LiveAnimatedNumber value={stats.studentsTotal} localeFormat />
                </strong>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums shrink-0">
              متصل الآن: <strong><LiveAnimatedNumber value={stats.studentsOnline} localeFormat /></strong>
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-body-sm text-light-on-surface-variant">
              <span>نسبة التواجد اللحظي</span>
              <span className="font-mono tabular-nums">
                <LiveAnimatedNumber value={stPct} decimals={1} suffix="%" />
              </span>
            </div>
            <div className="h-2.5 bg-light-surface-container rounded-full overflow-hidden">
              <div
                className="h-full bg-light-primary rounded-full transition-all duration-700 ease-out"
                style={{ width: `${Math.min(100, stPct)}%` }}
              />
            </div>
          </div>
        </LiveUpdatePulse>

        {/* Teachers Card */}
        <LiveUpdatePulse
          watch={`${stats.teachersTotal}-${stats.teachersOnline}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                  co_present
                </span>
              </div>
              <div className="min-w-0">
                <span className="font-label text-label-md text-light-on-surface-variant block">
                  المعلمون
                </span>
                <strong className="font-headline text-headline-lg text-light-on-surface tabular-nums">
                  <LiveAnimatedNumber value={stats.teachersTotal} localeFormat />
                </strong>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums shrink-0">
              متصل الآن: <strong><LiveAnimatedNumber value={stats.teachersOnline} localeFormat /></strong>
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-body-sm text-light-on-surface-variant">
              <span>نسبة التواجد اللحظي</span>
              <span className="font-mono tabular-nums">
                <LiveAnimatedNumber value={tcPct} decimals={1} suffix="%" />
              </span>
            </div>
            <div className="h-2.5 bg-light-surface-container rounded-full overflow-hidden">
              <div
                className="h-full bg-light-secondary rounded-full transition-all duration-700 ease-out"
                style={{ width: `${Math.min(100, tcPct)}%` }}
              />
            </div>
          </div>
        </LiveUpdatePulse>

        {/* Supervisors Card */}
        <LiveUpdatePulse
          watch={`${stats.supervisorsTotal}-${stats.supervisorsOnline}`}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded bg-warning-container text-on-warning-container flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                  supervisor_account
                </span>
              </div>
              <div className="min-w-0">
                <span className="font-label text-label-md text-light-on-surface-variant block">
                  المشرفون والمنسقون
                </span>
                <strong className="font-headline text-headline-lg text-light-on-surface tabular-nums">
                  <LiveAnimatedNumber value={stats.supervisorsTotal} localeFormat />
                </strong>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums shrink-0">
              متصل الآن:{' '}
              <strong><LiveAnimatedNumber value={stats.supervisorsOnline} localeFormat /></strong>
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-body-sm text-light-on-surface-variant">
              <span>نسبة التواجد اللحظي</span>
              <span className="font-mono tabular-nums">
                <LiveAnimatedNumber value={spPct} decimals={1} suffix="%" />
              </span>
            </div>
            <div className="h-2.5 bg-light-surface-container rounded-full overflow-hidden">
              <div
                className="h-full bg-success rounded-full transition-all duration-700 ease-out"
                style={{ width: `${Math.min(100, spPct)}%` }}
              />
            </div>
          </div>
        </LiveUpdatePulse>
      </section>

      {/* Summary & Quick Actions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              توزيع المتصلين الآن حسب الفئة
            </h2>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => loadStats(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container text-light-on-surface font-label text-label-md hover:bg-light-surface-container-high disabled:opacity-60"
            >
              <span
                className={`material-symbols-outlined text-[16px] ${
                  refreshing ? 'animate-spin-smooth' : ''
                }`}
                aria-hidden="true"
              >
                refresh
              </span>
              <span>تحديث لحظي</span>
            </button>
          </div>
          <div className="overflow-x-auto border border-light-outline-variant rounded">
            <table className="w-full text-right">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                <tr>
                  <th className="px-4 py-3 font-medium">الفئة</th>
                  <th className="px-4 py-3 font-medium">العدد الإجمالي</th>
                  <th className="px-4 py-3 font-medium">المتصلون الآن</th>
                  <th className="px-4 py-3 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant text-body-md">
                <tr>
                  <td className="px-4 py-3 font-medium">الطلاب</td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    <LiveAnimatedNumber value={stats.studentsTotal} localeFormat />
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-success font-medium">
                    <LiveAnimatedNumber value={stats.studentsOnline} localeFormat />
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md">
                      نشط
                    </span>
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-medium">المعلمون</td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    <LiveAnimatedNumber value={stats.teachersTotal} localeFormat />
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-success font-medium">
                    <LiveAnimatedNumber value={stats.teachersOnline} localeFormat />
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md">
                      نشط
                    </span>
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-medium">
                    المشرفون (تعليمي / إداري / منسق / إداري)
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    <LiveAnimatedNumber value={stats.supervisorsTotal} localeFormat />
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-success font-medium">
                    <LiveAnimatedNumber value={stats.supervisorsOnline} localeFormat />
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md">
                      نشط
                    </span>
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-medium">مدراء المجمعات</td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    <LiveAnimatedNumber value={stats.managersTotal} localeFormat />
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-success font-medium">
                    <LiveAnimatedNumber value={stats.managersOnline} localeFormat />
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-label-md">
                      متابع
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col justify-between gap-4">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            الانتقال السريع لإدارة المنصة
          </h2>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => onNavigateTab('complexes')}
              className="w-full text-right p-4 rounded border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary flex items-center justify-between gap-3 transition-colors duration-state-change"
            >
              <div className="flex items-center gap-3">
                <span className="material-symbols-outlined text-[24px] text-light-primary">
                  domain
                </span>
                <div>
                  <strong className="block font-title text-title-md text-light-on-surface">
                    إدارة المجمعات
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant">
                    إنشاء المجمعات، المساجد، المشرفين، والنسخ الاحتياطي
                  </span>
                </div>
              </div>
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant">
                arrow_back
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('accounts')}
              className="w-full text-right p-4 rounded border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary flex items-center justify-between gap-3 transition-colors duration-state-change"
            >
              <div className="flex items-center gap-3">
                <span className="material-symbols-outlined text-[24px] text-light-secondary">
                  manage_accounts
                </span>
                <div>
                  <strong className="block font-title text-title-md text-light-on-surface">
                    الحسابات وروابط الدخول المباشر
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant">
                    إدارة الحسابات وإضافة مدراء منصة وتوليد روابط الدخول المباشر
                  </span>
                </div>
              </div>
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant">
                arrow_back
              </span>
            </button>
          </div>
          <div className="text-body-sm text-light-on-surface-variant bg-info-container/40 rounded p-3">
            عدد المجمعات المسجلة حاليًا:{' '}
            <strong className="text-light-primary font-mono tabular-nums">
              <LiveAnimatedNumber value={stats.complexesCount} />
            </strong>{' '}
            مجمعات نشطة.
          </div>
        </div>
      </section>

      {/* Platform-wide Honor Roll */}
      <section className="flex flex-col gap-3">
        {complexes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-light-surface-container-lowest/90 border border-light-outline-variant rounded-md px-4 py-2.5">
            <span className="font-label text-label-md text-light-on-surface-variant">
              نطاق عرض لوحة الشرف:
            </span>
            <div className="w-full sm:w-64">
              <AppSelect
                value={honorComplexId}
                onChange={setHonorComplexId}
                options={complexFilterOptions}
              />
            </div>
          </div>
        )}
        <HonorRollBoard
          users={filteredHonorUsers}
          title="لوحة الشرف المباشرة عبر المنصة"
          subtitle="ترتيب الطلاب المختبرين حسب سرعة التسميع والاختبار والدرجة المعتمدة"
          maxEntries={10}
          variant="compact"
          showEmptyState
        />
      </section>
      <LiveSyncToast state={syncState} />
    </div>
  );
};
