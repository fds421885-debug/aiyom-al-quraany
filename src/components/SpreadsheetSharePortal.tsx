import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  fetchPublicSpreadsheetShareContext,
  PublicSpreadsheetShareContext,
} from '../services/platformService';
import { ROLE_TO_LABEL } from '../types';
import { ToastMessage } from './AdminLayout';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { ComplexSpreadsheetWorkspace } from './ComplexSpreadsheetWorkspace';
import { SectionSkeleton } from './LoadingViews';

interface SpreadsheetSharePortalProps {
  token: string;
  onExitToLogin: () => void;
}

export const SpreadsheetSharePortal: React.FC<SpreadsheetSharePortalProps> = ({
  token,
  onExitToLogin,
}) => {
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<PublicSpreadsheetShareContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const loadContext = useCallback(async () => {
    const res = await fetchPublicSpreadsheetShareContext(token);
    setLoading(false);
    if (res.error || !res.data) {
      setContext(null);
      setLoadError(res.error || 'رابط جدول البيانات غير صالح أو منتهي الصلاحية.');
      return;
    }
    setLoadError(null);
    setContext(res.data);
  }, [token]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  // Realtime sync on this complex while viewer keeps the shared sheet open
  const complexId = context?.complex.id;
  useEffect(() => {
    if (!complexId || !supabase) return;
    const sb = supabase;
    let timer: number | undefined;
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void loadContext();
      }, 150);
    };

    const channel = sb
      .channel(`public-sheet-live-${complexId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users', filter: `complex_id=eq.${complexId}` },
        schedule
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mosques', filter: `complex_id=eq.${complexId}` },
        schedule
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'halaqat', filter: `complex_id=eq.${complexId}` },
        schedule
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: `key=eq.sheet_share_token:${token}` },
        schedule
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: `key=eq.spreadsheet_drafts:${complexId}` },
        schedule
      )
      .subscribe();

    const fastTopic = `complex-fast-sync-${complexId}`;
    const existingFast = sb.getChannels().find((c) => c.topic === `realtime:${fastTopic}`);
    const fastChannel = (existingFast || sb.channel(fastTopic)).on(
      'broadcast',
      { event: 'table_sync' },
      ({ payload }) => {
        const msg = payload as { table?: string } | null;
        if (
          msg?.table === 'platform_users' ||
          msg?.table === 'halaqat' ||
          msg?.table === 'mosques' ||
          msg?.table === 'spreadsheet_drafts'
        ) {
          schedule();
        }
      }
    );
    if (!existingFast) {
      fastChannel.subscribe();
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      sb.removeChannel(channel);
      if (!existingFast) {
        sb.removeChannel(fastChannel);
      }
    };
  }, [complexId, token, loadContext]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  if (loading) {
    return (
      <div dir="rtl" className="min-h-dvh bg-light-surface p-6">
        <LivingBackground />
        <div className="relative z-10 max-w-6xl mx-auto pt-8">
          <SectionSkeleton cardsCount={2} rowsCount={6} />
        </div>
      </div>
    );
  }

  if (loadError || !context) {
    return (
      <div dir="rtl" className="min-h-dvh bg-light-surface flex items-center justify-center p-6">
        <LivingBackground />
        <div className="relative z-10 max-w-md w-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 text-center flex flex-col items-center gap-4 shadow-sm">
          <BrandLogo size={46} />
          <div className="w-12 h-12 rounded-full bg-light-error-container text-light-error flex items-center justify-center">
            <span className="material-symbols-outlined text-[26px]">link_off</span>
          </div>
          <h1 className="font-headline text-title-lg text-light-on-surface">
            تعذر فتح رابط الجدول
          </h1>
          <p className="text-body-sm text-light-on-surface-variant leading-relaxed">
            {loadError || 'هذا الرابط مغلق أو انتهت صلاحيته.'}
          </p>
          <button
            type="button"
            onClick={onExitToLogin}
            className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            الذهاب إلى تسجيل الدخول
          </button>
        </div>
      </div>
    );
  }

  const roleLabel = ROLE_TO_LABEL[context.link.targetRole] || context.link.targetRole;
  const scopeDesc =
    context.link.mosqueIds.length > 0
      ? context.mosques.map((m) => m.name).join('، ')
      : 'جميع مساجد المجمع';

  return (
    <div dir="rtl" className="min-h-dvh bg-light-surface">
      <LivingBackground />
      <header className="relative z-10 bg-light-surface-container-lowest/95 border-b border-light-outline-variant px-3 sm:px-6 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <BrandLogo size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="font-headline text-title-sm sm:text-title-md text-light-on-surface truncate max-w-full">
                  {context.complex.name} — جدول البيانات التعاوني
                </h1>
                <span className="px-2 sm:px-2.5 py-0.5 rounded-sm bg-info-container text-on-info-container font-label text-[11px] sm:text-label-sm whitespace-nowrap shrink-0">
                  صلاحية: {roleLabel}
                </span>
              </div>
              <p className="text-[11px] sm:text-body-sm text-light-on-surface-variant truncate mt-0.5">
                النطاق: {scopeDesc}
                {context.link.expiresAt
                  ? ` · متاح حتى ${new Date(context.link.expiresAt).toLocaleString('ar-SA')}`
                  : ' · رابط مفتوح'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitToLogin}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]">login</span>
            <span>دخول المنصة</span>
          </button>
        </div>
      </header>

      <main className="relative z-10 max-w-[1440px] mx-auto p-3 sm:p-6">
        <ComplexSpreadsheetWorkspace
          complex={context.complex}
          mosques={context.mosques}
          halaqat={context.halaqat}
          members={context.users}
          drafts={context.drafts}
          viewerRole={context.link.targetRole}
          allowedMosqueIds={context.allowedMosqueIds}
          allowJsonUpload={false}
          allowShareLinks={false}
          onRefresh={loadContext}
          onShowToast={setToast}
        />
      </main>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-5 z-50 px-4 py-2.5 rounded-sm shadow-lg border text-body-sm font-label ${
            toast.type === 'error'
              ? 'bg-light-error-container text-light-error border-light-error/30'
              : 'bg-light-primary text-light-on-primary border-light-primary'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};
