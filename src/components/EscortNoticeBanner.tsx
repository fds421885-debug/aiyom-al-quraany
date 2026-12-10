import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
  updateEscortLiveLocation,
  updateStudentTripProgress,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranDayScheduleRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { LiveTripNavigationCard } from './GoogleMapsWidgets';
import { ModalShell } from './ModalShell';

interface EscortNoticeBannerProps {
  currentUser: UserProfile;
}

export const EscortNoticeBanner: React.FC<EscortNoticeBannerProps> = ({ currentUser }) => {
  const [complexId, setComplexId] = useState<string>('');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [buses, setBuses] = useState<TransportBusRecord[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmedIds, setConfirmedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number } | null>(null);
  const lastGpsUploadRef = useRef<number>(0);

  const loadEscortData = useCallback(async () => {
    if (currentUser.role === 'system_admin') return;
    const resolved = await resolveManagerComplex(currentUser);
    if (!resolved.data) return;
    setComplexId(resolved.data.id);
    const snap = await fetchComplexWorkspaceSnapshot(resolved.data.id);
    if (snap.data) {
      setUsers(snap.data.users);
      setMosques(snap.data.mosques);
      setBuses(snap.data.buses);
      setSchedule(snap.data.schedule);
    }
  }, [currentUser]);

  useEffect(() => {
    loadEscortData();
  }, [loadEscortData]);

  useAutoRefreshOnReturn({
    enabled: currentUser.role !== 'system_admin' && Boolean(complexId),
    onRefresh: loadEscortData,
  });

  useEffect(() => {
    const sb = supabase;
    if (!sb || !complexId) return;
    let hadDisconnect = false;
    let timer: number | undefined;

    const scheduleLoad = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void loadEscortData();
      }, 65);
    };

    const ch = sb
      .channel(`universal-escort-${currentUser.id}-${complexId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'platform_users',
          filter: `complex_id=eq.${complexId}`,
        },
        scheduleLoad
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'transport_buses',
          filter: `complex_id=eq.${complexId}`,
        },
        scheduleLoad
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'mosques',
          filter: `complex_id=eq.${complexId}`,
        },
        scheduleLoad
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'quran_day_schedules',
          filter: `complex_id=eq.${complexId}`,
        },
        scheduleLoad
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          scheduleLoad();
        }
      });

    const fastCh = sb
      .channel(`complex-fast-sync-${complexId}`)
      .on('broadcast', { event: 'table_sync' }, ({ payload }) => {
        const table = (payload as { table?: string } | null)?.table;
        if (
          table === 'platform_users' ||
          table === 'transport_buses' ||
          table === 'mosques' ||
          table === 'quran_day_schedules'
        ) {
          scheduleLoad();
        }
      })
      .subscribe();

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      void sb.removeChannel(ch);
      void sb.removeChannel(fastCh);
    };
  }, [complexId, currentUser.id, loadEscortData]);

  const isParent = currentUser.role === 'parent';

  const accompaniedStudents = useMemo(() => {
    const allStudents = users.filter((u) => u.role === 'student' && !u.returnedAt);

    if (isParent) {
      return allStudents.filter(
        (s) =>
          (currentUser.nationalId && s.parentNationalId === currentUser.nationalId) ||
          (currentUser.phone && s.parentPhone === currentUser.phone)
      );
    }

    const directMap = new Map<string, UserProfile>();
    for (const s of allStudents) {
      if (s.companionUserId && s.companionUserId === currentUser.id) {
        directMap.set(s.id, s);
      }
    }

    // Also include bus passengers if this user is registered as the bus driver
    for (const b of buses) {
      if (
        currentUser.nationalId &&
        b.driverNationalId &&
        b.driverNationalId.trim() === currentUser.nationalId.trim()
      ) {
        for (const pid of b.passengerIds) {
          const found = allStudents.find((s) => s.id === pid);
          if (found) directMap.set(found.id, found);
        }
      }
    }

    return Array.from(directMap.values());
  }, [users, buses, currentUser, isParent]);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);

  const activeDriverBus = useMemo(
    () =>
      buses.find(
        (b) =>
          currentUser.nationalId &&
          b.driverNationalId &&
          b.driverNationalId.trim() === currentUser.nationalId.trim()
      ) || null,
    [buses, currentUser.nationalId]
  );

  const hostMosque = useMemo(() => {
    if (schedule?.hostMosqueId) {
      const m = mosqueById.get(schedule.hostMosqueId);
      if (m) return m;
    }
    return mosques.find((m) => m.mosqueType === 'مسجد رئيسي') || mosques[0] || null;
  }, [schedule, mosques, mosqueById]);

  const originMosque = useMemo(() => {
    const firstId = currentUser.mosqueId || accompaniedStudents[0]?.mosqueId;
    return firstId ? mosqueById.get(firstId) || null : null;
  }, [currentUser.mosqueId, accompaniedStudents, mosqueById]);

  const anyInTransit = accompaniedStudents.some((s) => s.tripStatus === 'في الطريق');
  const allArrived =
    accompaniedStudents.length > 0 &&
    accompaniedStudents.every((s) => s.tripStatus === 'وصل للمقر' || s.tripStatus === 'عاد');

  // Watch & broadcast browser GPS while escort trip is in transit (even if modal is collapsed)
  useEffect(() => {
    if (!anyInTransit || isParent || currentUser.role === 'system_admin') return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLiveCoords({ lat, lng });
        const now = Date.now();
        if (now - lastGpsUploadRef.current >= 8000) {
          lastGpsUploadRef.current = now;
          void updateEscortLiveLocation({ userId: currentUser.id, lat, lng });
        }
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 8000, timeout: 12000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [anyInTransit, isParent, currentUser.id, currentUser.role]);

  useEffect(() => {
    if (modalOpen) {
      setConfirmedIds((prev) =>
        prev.length > 0 ? prev : accompaniedStudents.map((s) => s.id)
      );
      setStatusMessage('');
    }
  }, [modalOpen, accompaniedStudents]);

  if (currentUser.role === 'system_admin' || accompaniedStudents.length === 0) {
    return null;
  }

  const toggleConfirmed = (id: string) => {
    setConfirmedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConfirmBoarding = () => {
    if (confirmedIds.length === 0) {
      setStatusMessage('يرجى تحديد طالب واحد على الأقل للتأكيد.');
      return;
    }
    setStatusMessage(
      `تم تأكيد ركوب ${confirmedIds.length} من أصل ${accompaniedStudents.length} — جاهز للانطلاق.`
    );
  };

  const handleTripUpdate = async (nextStatus: 'في الطريق' | 'وصل للمقر') => {
    const ids = confirmedIds.length > 0 ? confirmedIds : accompaniedStudents.map((s) => s.id);
    setBusy(true);
    const res = await updateStudentTripProgress({
      studentIds: ids,
      tripStatus: nextStatus,
    });
    setBusy(false);
    if (res.error) {
      setStatusMessage(res.error);
      return;
    }
    if (nextStatus === 'في الطريق' && liveCoords) {
      lastGpsUploadRef.current = Date.now();
      void updateEscortLiveLocation({
        userId: currentUser.id,
        lat: liveCoords.lat,
        lng: liveCoords.lng,
      });
    } else if (nextStatus === 'وصل للمقر') {
      void updateEscortLiveLocation({ userId: currentUser.id, lat: null, lng: null });
    }
    setStatusMessage(
      nextStatus === 'في الطريق'
        ? 'تم الانطلاق — جارٍ بث موقعك الحي وتتبع الرحلة لولي الأمر والإداري حتى الوصول للمقر.'
        : 'تم تأكيد الوصول للمقر بنجاح وإبلاغ إداري المسجد للتحضير.'
    );
    await loadEscortData();
  };

  const count = accompaniedStudents.length;
  const countLabel =
    count === 1 ? 'طالب واحد' : count === 2 ? 'طالبان' : `${count} طلاب`;

  const bannerText = isParent
    ? `متابعة مرافقة أبنائك (${countLabel}) — اضغط لمعرفة المرافق ورقم التواصل`
    : anyInTransit
    ? `رحلة نشطة: معك ${countLabel} في الطريق الآن — اضغط لمتابعة التتبع أو تأكيد الوصول`
    : allArrived
    ? `تم إيصال مرافقيك (${countLabel}) إلى المقر — اضغط لعرض التفاصيل`
    : `معك طلاب مرافقون في الذهاب والعودة (${countLabel}) — اضغط هنا لمعرفة مرافقيك`;

  const driverShareUrl =
    activeDriverBus?.driverToken && typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?driverToken=${encodeURIComponent(
          activeDriverBus.driverToken
        )}`
      : null;

  return (
    <>
      <AnimatePresence>
        <motion.div
          dir="rtl"
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className={`sticky top-0 z-40 w-full border-b px-4 py-2.5 ${
            anyInTransit
              ? 'bg-success-container text-on-success-container border-success/30'
              : 'bg-info-container text-on-info-container border-light-primary/25'
          }`}
        >
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="w-full max-w-7xl mx-auto flex items-center justify-between gap-3 text-right hover:opacity-90 transition-opacity"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`material-symbols-outlined text-[21px] shrink-0 ${
                  anyInTransit ? 'animate-pulse' : ''
                }`}
              >
                {activeDriverBus ? 'directions_bus' : 'directions_car'}
              </span>
              <span className="font-label text-label-md truncate">{bannerText}</span>
            </div>
            <span className="font-label text-label-md underline shrink-0 whitespace-nowrap">
              {isParent ? 'عرض بيانات المرافق' : 'عرض المرافقين'}
            </span>
          </button>
        </motion.div>
      </AnimatePresence>

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          isParent
            ? 'بيانات المرافقين والتواصل لأبنائك'
            : 'مرافقوك في الرحلة (الذهاب والعودة)'
        }
        subtitle={
          isParent
            ? 'يمكنك التواصل مباشرة مع المرافق أو السائق ومتابعة حالة الرحلة لحظياً.'
            : 'تأكد من وجود جميع الطلاب معك ثم اضغط «تأكيد» ثم «انطلاق» لتفعيل التتبع حتى الوصول.'
        }
        maxWidthClass="max-w-2xl"
      >
        <div className="flex flex-col gap-4">
          {/* Students list */}
          <div className="flex flex-col gap-2.5 max-h-[300px] overflow-y-auto pr-0.5">
            {accompaniedStudents.map((stu) => {
              const checked = confirmedIds.includes(stu.id);
              const companionUser = stu.companionUserId
                ? userById.get(stu.companionUserId)
                : undefined;
              const escortName =
                stu.companionName || companionUser?.name || stu.arrivalMethod || 'لم يُحدد بعد';
              const escortPhone = stu.companionPhone || companionUser?.phone || '';
              const stuMosque = stu.mosqueId ? mosqueById.get(stu.mosqueId)?.name : '';

              return (
                <div
                  key={stu.id}
                  onClick={() => !isParent && toggleConfirmed(stu.id)}
                  className={`p-3.5 rounded-md border flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    !isParent ? 'cursor-pointer' : ''
                  } ${
                    checked || isParent
                      ? 'bg-light-surface-container-low border-light-primary/40'
                      : 'bg-light-surface-container-lowest border-light-outline-variant'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {!isParent && (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleConfirmed(stu.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="font-title text-body-md font-semibold text-light-on-surface">
                        {stu.name}
                        {stu.age ? (
                          <span className="text-body-sm font-normal text-light-on-surface-variant mr-1.5">
                            ({stu.age} سنة)
                          </span>
                        ) : null}
                      </p>
                      <p className="text-body-sm text-light-on-surface-variant mt-0.5">
                        {stuMosque ? `${stuMosque} • ` : ''}
                        {isParent ? (
                          <span>
                            المرافق: <strong className="text-light-on-surface">{escortName}</strong>
                            {companionUser?.roleTitle ? ` (${companionUser.roleTitle})` : ''}
                          </span>
                        ) : stu.parentPhone ? (
                          <span>جوال ولي الأمر: {stu.parentPhone}</span>
                        ) : (
                          <span>لم يُسجل رقم ولي أمر</span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {(isParent ? escortPhone : stu.parentPhone) && (
                      <a
                        href={`tel:${isParent ? escortPhone : stu.parentPhone}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-info-container text-on-info-container font-label text-label-sm hover:opacity-90"
                      >
                        <span className="material-symbols-outlined text-[14px]">call</span>
                        <span>اتصال</span>
                      </a>
                    )}
                    <span
                      className={`px-2.5 py-1 rounded-full font-label text-label-sm ${
                        stu.tripStatus === 'وصل للمقر' || stu.tripStatus === 'عاد'
                          ? 'bg-success-container text-on-success-container'
                          : stu.tripStatus === 'في الطريق'
                          ? 'bg-info-container text-on-info-container'
                          : 'bg-warning-container text-on-warning-container'
                      }`}
                    >
                      {stu.tripStatus || 'بانتظار الانطلاق'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {driverShareUrl && (
            <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant flex flex-wrap items-center justify-between gap-2 text-body-sm">
              <span className="text-light-on-surface-variant">
                رابط بوابة سائق الباص ({activeDriverBus?.name}) متاح للفتح المباشر:
              </span>
              <a
                href={driverShareUrl}
                className="font-label text-label-md text-light-primary underline"
              >
                فتح بوابة السائق
              </a>
            </div>
          )}

          {/* Live Map Tracking when host mosque coordinates are set */}
          {hostMosque &&
            hostMosque.latitude != null &&
            hostMosque.longitude != null &&
            !isParent && (
              <LiveTripNavigationCard
                mapElementId={`escort-map-${currentUser.id}`}
                originLat={originMosque?.latitude ?? null}
                originLng={originMosque?.longitude ?? null}
                originTitle={originMosque?.name || 'نقطة الانطلاق'}
                destLat={hostMosque.latitude}
                destLng={hostMosque.longitude}
                destTitle={hostMosque.name}
                liveGpsCoords={liveCoords}
                height="220px"
                onStartTrip={() => handleTripUpdate('في الطريق')}
                onArriveTrip={() => handleTripUpdate('وصل للمقر')}
              />
            )}

          {statusMessage && (
            <div className="px-3.5 py-2.5 rounded-sm bg-info-container text-on-info-container font-label text-label-md">
              {statusMessage}
            </div>
          )}

          {!isParent && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-light-outline-variant">
              <span className="text-body-sm text-light-on-surface-variant">
                المحدّدون: <strong className="font-mono">{confirmedIds.length}</strong> /{' '}
                <strong className="font-mono">{accompaniedStudents.length}</strong>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmBoarding}
                  className="px-4 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:bg-light-surface-container disabled:opacity-60"
                >
                  تأكيد الركوب
                </button>
                {!anyInTransit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTripUpdate('في الطريق')}
                    className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                  >
                    {busy ? 'جارٍ التحديث...' : 'انطلاق'}
                  </button>
                )}
                {anyInTransit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTripUpdate('وصل للمقر')}
                    className="px-4 py-2 rounded-sm bg-success text-on-success font-label text-label-md hover:opacity-95 disabled:opacity-60"
                  >
                    {busy ? 'جارٍ التحديث...' : 'تأكيد الوصول للمقر'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </ModalShell>
    </>
  );
};
