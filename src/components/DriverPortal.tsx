import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DRIVER_LANGUAGES, getDriverUiCopy } from '../data/driverLanguages';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  authenticateDriverByToken,
  DriverPortalContext,
  updateDriverLocationAndArrival,
} from '../services/platformService';
import { AppSelect } from './AppSelect';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { LiveTripNavigationCard } from './GoogleMapsWidgets';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SplashLoader } from './LoadingViews';

interface DriverPortalProps {
  token: string;
}

export const DriverPortal: React.FC<DriverPortalProps> = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [context, setContext] = useState<DriverPortalContext | null>(null);
  const [langCode, setLangCode] = useState('ar');
  const [liveGps, setLiveGps] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsStatusText, setGpsStatusText] = useState('');
  const [submittingArrival, setSubmittingArrival] = useState(false);
  const [thankYouSecondsLeft, setThankYouSecondsLeft] = useState<number | null>(null);
  const [expiredLocked, setExpiredLocked] = useState(false);
  const lastUploadedRef = useRef(0);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  const selectedLang = useMemo(
    () => DRIVER_LANGUAGES.find((l) => l.code === langCode) || DRIVER_LANGUAGES[0],
    [langCode]
  );

  const copy = useMemo(() => getDriverUiCopy(selectedLang.code), [selectedLang.code]);

  const languageOptions = useMemo(
    () =>
      DRIVER_LANGUAGES.map((l) => ({
        value: l.code,
        label: `${l.nativeName} — ${l.name}`,
        subLabel: l.code.toUpperCase(),
      })),
    []
  );

  const applyDriverRes = useCallback(
    (res: Awaited<ReturnType<typeof authenticateDriverByToken>>) => {
      if (res.error || !res.data) {
        setErrorMsg(res.error || 'هذا الرابط غير متوفر');
        setExpiredLocked(true);
        return;
      }

      setErrorMsg('');
      setContext(res.data);
      if (res.data.expired) {
        setExpiredLocked(true);
      } else if (res.data.bus.driverLinkExpiresAt) {
        const remaining = Math.ceil(
          (new Date(res.data.bus.driverLinkExpiresAt).getTime() - Date.now()) / 1000
        );
        if (remaining > 0) {
          setThankYouSecondsLeft(remaining);
        } else {
          setExpiredLocked(true);
        }
      }

      if (res.data.bus.currentLat != null && res.data.bus.currentLng != null) {
        setLiveGps({ lat: res.data.bus.currentLat, lng: res.data.bus.currentLng });
      }
    },
    []
  );

  const loadDriverContext = useCallback(async () => {
    setLoading(true);
    const res = await authenticateDriverByToken(token);
    setLoading(false);
    applyDriverRes(res);
  }, [token, applyDriverRes]);

  const refreshDriverContext = useCallback(async () => {
    const res = await authenticateDriverByToken(token);
    applyDriverRes(res);
  }, [token, applyDriverRes]);

  useEffect(() => {
    loadDriverContext();
  }, [loadDriverContext]);

  useAutoRefreshOnReturn({
    enabled: !loading && !expiredLocked,
    onRefresh: refreshDriverContext,
    triggerSync,
    completeSync,
    syncTitle: 'جاري تحديث بيانات الرحلة...',
    syncSubtitle: 'مزامنة تلقائية عند العودة لبوابة السائق',
    doneTitle: 'تم تحديث بيانات الرحلة لحظياً',
    doneSubtitle: 'تمت المزامنة مع قاعدة البيانات',
  });

  // Live Supabase Realtime subscription for bus/mosque/schedule updates
  useEffect(() => {
    const sb = supabase;
    const busId = context?.bus.id;
    const complexId = context?.bus.complexId;
    if (!sb || !busId || !complexId || expiredLocked) return;

    let timer: number | undefined;
    let hadDisconnect = false;

    const scheduleRefresh = (title = 'تحديث بيانات الرحلة...', done = 'تم تحديث بيانات الرحلة لحظياً') => {
      triggerSync(title, 'جاري مزامنة قاعدة البيانات لحظياً');
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void refreshDriverContext().finally(() => {
          completeSync(done, 'تمت المزامنة بدون تحديث الصفحة');
        });
      }, 65);
    };

    const channel = sb
      .channel(`driver-portal-live-${busId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transport_buses', filter: `id=eq.${busId}` },
        () => scheduleRefresh('تحديث حالة الحافلة والمسار...', 'تم تحديث حالة الحافلة لحظياً')
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mosques', filter: `complex_id=eq.${complexId}` },
        () => scheduleRefresh('تحديث موقع المسجد المستهدف...', 'تم تحديث المسارات لحظياً')
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_day_schedules', filter: `complex_id=eq.${complexId}` },
        () => scheduleRefresh('تحديث جدول اليوم القرآني...', 'تم تحديث الجدولة لحظياً')
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          scheduleRefresh('استعادة المزامنة اللحظية...', 'تم تحديث بيانات الرحلة');
        }
      });

    const fastChannel = sb
      .channel(`complex-fast-sync-${complexId}`)
      .on('broadcast', { event: 'table_sync' }, ({ payload }) => {
        const table = (payload as { table?: string } | null)?.table;
        if (
          table === 'transport_buses' ||
          table === 'mosques' ||
          table === 'quran_day_schedules'
        ) {
          scheduleRefresh();
        }
      })
      .subscribe();

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      void sb.removeChannel(channel);
      void sb.removeChannel(fastChannel);
    };
  }, [
    context?.bus.id,
    context?.bus.complexId,
    expiredLocked,
    refreshDriverContext,
    triggerSync,
    completeSync,
  ]);

  // Countdown after clicking Done ("تم") -> 60s -> permanently "هذا الرابط غير متوفر"
  useEffect(() => {
    if (thankYouSecondsLeft === null) return;
    if (thankYouSecondsLeft <= 0) {
      setExpiredLocked(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setThankYouSecondsLeft((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [thankYouSecondsLeft]);

  // Real GPS position broadcaster while portal is open & valid
  useEffect(() => {
    if (!context || expiredLocked || thankYouSecondsLeft !== null) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatusText('GPS غير مدعوم في هذا المتصفح');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLiveGps({ lat, lng });
        setGpsStatusText(`${lat}, ${lng}`);

        const now = Date.now();
        if (now - lastUploadedRef.current >= 8000) {
          lastUploadedRef.current = now;
          const res = await updateDriverLocationAndArrival(token, { lat, lng });
          if (res.data?.expired) {
            setExpiredLocked(true);
          }
        }
      },
      () => {
        setGpsStatusText('يرجى السماح بالوصول إلى الموقع الجغرافي (GPS)');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [context, expiredLocked, thankYouSecondsLeft, token]);

  const handleManualGpsShare = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLiveGps({ lat, lng });
        setGpsStatusText(`${lat}, ${lng}`);
        await updateDriverLocationAndArrival(token, { lat, lng });
      },
      () => {
        setGpsStatusText('تعذر التقاط موقع GPS حالياً');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleConfirmArrival = async () => {
    setSubmittingArrival(true);
    const res = await updateDriverLocationAndArrival(token, {
      lat: liveGps?.lat,
      lng: liveGps?.lng,
      markArrived: true,
    });
    setSubmittingArrival(false);

    if (res.data?.expired || res.error === 'هذا الرابط غير متوفر.') {
      setExpiredLocked(true);
      return;
    }
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    setThankYouSecondsLeft(60);
  };

  if (loading) {
    return (
      <SplashLoader
        statusMessage="جارٍ تجهيز بوابة رحلة السائق..."
        stepLabel="Driver Portal"
        percent={70}
      />
    );
  }

  if (expiredLocked || !context) {
    return (
      <div
        dir={selectedLang.dir}
        className="min-h-dvh relative overflow-x-clip flex flex-col items-center justify-center p-4 sm:p-6 bg-light-surface"
      >
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <LivingBackground variant="platform" />
        </div>
        <div className="relative z-10 max-w-md w-full bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 sm:p-8 text-center flex flex-col items-center gap-4 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-light-error-container text-light-on-error-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[28px]">link_off</span>
          </div>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            هذا الرابط غير متوفر
          </h1>
          <p className="text-body-md text-light-on-surface-variant">
            {errorMsg || copy.linkUnavailableDesc}
          </p>
        </div>
      </div>
    );
  }

  if (thankYouSecondsLeft !== null) {
    return (
      <div
        dir={selectedLang.dir}
        className="min-h-dvh relative overflow-x-clip flex flex-col items-center justify-center p-4 sm:p-6 bg-light-surface"
      >
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <LivingBackground variant="platform" />
        </div>
        <div className="relative z-10 max-w-md w-full bg-light-surface-container-lowest/95 border border-success/30 rounded-md p-6 sm:p-8 text-center flex flex-col items-center gap-4 shadow-sm">
          <div className="w-16 h-16 rounded-full bg-success-container text-on-success-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[34px]">check_circle</span>
          </div>
          <h1 className="font-display text-display-md text-success">{copy.thankYouTitle}</h1>
          <p className="text-body-md text-light-on-surface-variant">
            {copy.thankYouDesc} • {copy.destinationLabel}:{' '}
            <strong>{context.destinationMosque?.name || 'المقر'}</strong>
          </p>
          <span className="text-body-sm text-light-on-surface-variant">
            {copy.linkClosingIn}
          </span>
          <span className="px-4 py-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-mono text-title-md tabular-nums">
            {thankYouSecondsLeft}s
          </span>
        </div>
        <LiveSyncToast state={syncState} />
      </div>
    );
  }

  const isReturn = context.bus.tripDirection === 'return';

  return (
    <div
      dir={selectedLang.dir}
      className="min-h-dvh relative overflow-x-clip flex flex-col bg-light-surface"
    >
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      <header className="sticky top-0 z-20 bg-light-surface-container-lowest/95 backdrop-blur-sm border-b border-light-outline-variant px-3 sm:px-6 py-3">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size={36} />
            <div className="min-w-0">
              <h1 className="font-headline text-title-md text-light-on-surface truncate">
                {copy.portalTitle} — {context.bus.name}
              </h1>
              <span className="text-body-sm text-light-on-surface-variant block truncate">
                {copy.driverLabel}: {context.bus.driverName} •{' '}
                {isReturn ? copy.returnTripBadge : copy.goTripBadge}
              </span>
            </div>
          </div>

          <div className="w-full sm:w-64">
            <AppSelect
              value={langCode}
              onChange={setLangCode}
              options={languageOptions}
              searchable
              searchPlaceholder={copy.selectLang}
              aria-label={copy.selectLang}
            />
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5">
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                {copy.destinationLabel}: {context.destinationMosque?.name || 'المسجد المستهدف'}
              </h2>
              <span className="text-body-sm text-light-on-surface-variant">
                {context.destinationMosque?.address || context.destinationMosque?.location || ''}
              </span>
            </div>
            <button
              type="button"
              onClick={handleManualGpsShare}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-sm bg-info-container text-on-info-container font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[18px]">my_location</span>
              <span>GPS: {gpsStatusText || copy.updateGpsBtn}</span>
            </button>
          </div>

          <LiveTripNavigationCard
            mapElementId={`driver-portal-map-${context.bus.id}`}
            originLat={context.originMosque?.latitude ?? null}
            originLng={context.originMosque?.longitude ?? null}
            originTitle={context.originMosque?.name || context.bus.name}
            destLat={context.destinationMosque?.latitude ?? null}
            destLng={context.destinationMosque?.longitude ?? null}
            destTitle={context.destinationMosque?.name || 'الوجهة'}
            liveGpsCoords={liveGps}
            language={selectedLang.code}
            height="340px"
            labels={{
              duration: copy.etaLabel,
              distance: copy.distanceLabel,
            }}
          />

          {errorMsg && (
            <div className="p-3 rounded bg-light-error-container text-light-on-error-container text-body-sm">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={submittingArrival}
            onClick={handleConfirmArrival}
            className="w-full py-3.5 min-h-[52px] rounded-sm bg-success text-white font-headline text-title-md hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2 shadow-sm"
          >
            <span className="material-symbols-outlined text-[24px]">task_alt</span>
            <span>{submittingArrival ? copy.confirmingBtn : copy.arrivedBtn}</span>
          </button>
        </section>
      </main>
      <LiveSyncToast state={syncState} />
    </div>
  );
};
