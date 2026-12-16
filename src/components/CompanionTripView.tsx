import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import {
  fetchComplexWorkspaceSnapshot,
  phonesMatch,
  resolveManagerComplex,
  updateStudentTripProgress,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranDayScheduleRecord,
  ROLE_TO_LABEL,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';

interface CompanionTripViewProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const CompanionTripView: React.FC<CompanionTripViewProps> = ({
  currentUser,
  onLogout,
}) => {
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [buses, setBuses] = useState<TransportBusRecord[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [complexId, setComplexId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string>('');
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  const loadData = useCallback(async () => {
    const resolved = await resolveManagerComplex(currentUser);
    if (!resolved.data) {
      setLoading(false);
      return;
    }
    setComplexId(resolved.data.id);
    const snap = await fetchComplexWorkspaceSnapshot(resolved.data.id);
    setLoading(false);
    if (snap.data) {
      setMosques(snap.data.mosques);
      setUsers(snap.data.users);
      setBuses(snap.data.buses);
      setSchedule(snap.data.schedule);
    }
  }, [currentUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useComplexRealtimeSync({
    complexId: complexId || undefined,
    currentUserId: currentUser.id,
    mode: 'companion',
    setMosques,
    setUsers,
    setBuses,
    setSchedule,
    onRefreshAll: loadData,
    triggerSync,
    completeSync,
  });

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);

  const hostMosque = useMemo(() => {
    if (schedule?.hostMosqueId) {
      const m = mosques.find((x) => x.id === schedule.hostMosqueId);
      if (m) return m;
    }
    return mosques.find((m) => m.mosqueType === 'مسجد رئيسي') || mosques[0] || null;
  }, [schedule, mosques]);

  const relevantStudents = useMemo(() => {
    const students = users.filter((u) => u.role === 'student');
    if (currentUser.role === 'parent') {
      return students.filter(
        (s) =>
          (currentUser.nationalId &&
            s.parentNationalId?.trim() === currentUser.nationalId.trim()) ||
          phonesMatch(currentUser.phone, s.parentPhone)
      );
    }
    if (currentUser.role === 'teacher') {
      const accompanied = students.filter(
        (s) => s.transportAssignment === 'teacher' && s.companionUserId === currentUser.id
      );
      return accompanied.length > 0
        ? accompanied
        : students.filter((s) => s.halqaId && s.halqaId === currentUser.halqaId);
    }
    if (
      currentUser.role === 'edu_coordinator' ||
      currentUser.role === 'coordinator' ||
      currentUser.role === 'admin_staff'
    ) {
      return students.filter((s) => s.companionUserId === currentUser.id);
    }
    if (currentUser.role === 'student') {
      return students.filter((s) => s.id === currentUser.id);
    }
    return [];
  }, [users, currentUser]);

  const userMosque =
    (currentUser.mosqueId && mosqueById.get(currentUser.mosqueId)) ||
    (relevantStudents[0]?.mosqueId && mosqueById.get(relevantStudents[0].mosqueId)) ||
    null;

  const activeBus = useMemo(() => {
    for (const s of relevantStudents) {
      if (s.transportAssignment === 'bus') {
        const found = buses.find(
          (b) => b.passengerIds.includes(s.id) || b.mosqueId === s.mosqueId
        );
        if (found) return found;
      }
    }
    return null;
  }, [relevantStudents, buses]);

  const handleTripAction = async (
    studentIds: string[],
    nextStatus: 'في الطريق' | 'وصل للمقر'
  ) => {
    if (studentIds.length === 0) return;
    setBusy(true);
    const res = await updateStudentTripProgress({
      studentIds,
      tripStatus: nextStatus,
    });
    setBusy(false);
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    setFeedback(
      nextStatus === 'في الطريق'
        ? 'تم تسجيل انطلاق الرحلة وإبلاغ الإداري بنجاح.'
        : 'تم تأكيد الوصول للمقر وإبلاغ إداري المسجد للتحضير.'
    );
    await loadData();
  };

  const renderTransportBanner = (stu: UserProfile) => {
    if (stu.transportAssignment === 'teacher') {
      return `مرافق للمعلم: ${stu.companionName || 'المعلم المرافق'}${
        stu.companionPhone ? ` — جواله: ${stu.companionPhone}` : ''
      }`;
    }
    if (stu.transportAssignment === 'edu_coordinator') {
      return `مرافق للمنسق التعليمي: ${stu.companionName || 'المنسق التعليمي'}${
        stu.companionPhone ? ` — جواله: ${stu.companionPhone}` : ''
      }`;
    }
    if (stu.transportAssignment === 'admin_staff') {
      return `مرافق للإداري: ${stu.companionName || 'إداري المسجد'}${
        stu.companionPhone ? ` — جواله: ${stu.companionPhone}` : ''
      }`;
    }
    if (stu.transportAssignment === 'bus') {
      return `${stu.arrivalMethod || 'باص المسجد'}${
        stu.companionPhone ? ` — جوال السائق: ${stu.companionPhone}` : ''
      }`;
    }
    if (stu.transportAssignment === 'parent') {
      return 'مع ولي الأمر';
    }
    return 'بانتظار تحديد وسيلة النقل من الإداري';
  };

  const isStaffCompanionRole =
    currentUser.role === 'teacher' ||
    currentUser.role === 'edu_coordinator' ||
    currentUser.role === 'coordinator' ||
    currentUser.role === 'admin_staff';

  const isTripTrackerRole =
    currentUser.role === 'parent' ||
    isStaffCompanionRole ||
    currentUser.role === 'student';

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col justify-between p-3 sm:p-8 bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      <header className="relative z-10 max-w-4xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 pb-4 sm:pb-6">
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
          onClick={onLogout}
          className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-error font-label text-label-md"
        >
          <span className="material-symbols-outlined text-[18px]">logout</span>
          <span>تسجيل الخروج</span>
        </button>
      </header>

      <main className="relative z-10 max-w-4xl w-full mx-auto flex-1 flex flex-col gap-5">
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div>
            <h1 className="font-headline text-headline-sm text-light-on-surface">
              مرحبًا، {currentUser.name}
            </h1>
            <p className="text-body-md text-light-on-surface-variant">
              {currentUser.assignedComplex ? `${currentUser.assignedComplex} • ` : ''}
              رقم الهوية: <span className="font-mono">{currentUser.nationalId}</span>
            </p>
          </div>
          {hostMosque && (
            <span className="px-3.5 py-1.5 rounded-full bg-info-container text-on-info-container font-label text-label-md">
              المقر المستضيف: {hostMosque.name}
            </span>
          )}
        </section>

        {feedback && (
          <div className="px-4 py-3 rounded border bg-success-container text-on-success-container border-success/25 font-label text-label-md">
            {feedback}
          </div>
        )}

        {isTripTrackerRole && !loading && (
          <>
            <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                {currentUser.role === 'parent'
                  ? `متابعة الأبناء في اليوم القرآني (${relevantStudents.length})`
                  : isStaffCompanionRole
                  ? `الطلاب المرافقون والمرتبطون بك (${relevantStudents.length})`
                  : 'تفاصيل رحلتي لليوم القرآني'}
              </h2>

              {relevantStudents.length === 0 ? (
                <p className="text-body-md text-light-on-surface-variant">
                  لا توجد بيانات طلاب أو رحلات مرتبطة بحسابك حالياً.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {relevantStudents.map((stu) => {
                    const canControlTrip =
                      (currentUser.role === 'parent' &&
                        stu.transportAssignment === 'parent') ||
                      (isStaffCompanionRole &&
                        stu.companionUserId === currentUser.id);
                    return (
                      <div
                        key={stu.id}
                        className="p-4 rounded border border-light-outline-variant bg-light-surface-container-low/60 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <strong className="font-headline text-title-md text-light-on-surface">
                              {stu.name}
                            </strong>
                            <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-[12px]">
                              {stu.tripStatus || 'بانتظار الانطلاق'}
                            </span>
                            {stu.temporaryHalqaName && (
                              <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[12px]">
                                حلقة {stu.temporaryHalqaName}
                              </span>
                            )}
                          </div>
                          <span className="text-body-md text-light-primary font-label">
                            {renderTransportBanner(stu)}
                          </span>
                        </div>

                        {canControlTrip && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={
                                busy ||
                                stu.tripStatus === 'في الطريق' ||
                                stu.tripStatus === 'عائد' ||
                                stu.tripStatus === 'وصل للمقر' ||
                                stu.tripStatus === 'عاد'
                              }
                              onClick={() => handleTripAction([stu.id], 'في الطريق')}
                              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                            >
                              انطلق
                            </button>
                            <button
                              type="button"
                              disabled={
                                busy ||
                                stu.tripStatus === 'وصل للمقر' ||
                                stu.tripStatus === 'عاد'
                              }
                              onClick={() => handleTripAction([stu.id], 'وصل للمقر')}
                              className="px-4 py-2 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md disabled:opacity-50"
                            >
                              وصول
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {hostMosque && (
              <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    مقر اليوم القرآني المستضيف
                  </h2>
                  <p className="text-body-sm text-light-on-surface-variant">
                    {activeBus
                      ? `${activeBus.name} (${activeBus.status}) → ${hostMosque.name}`
                      : `${userMosque?.name || 'مسجد الانطلاق'} → ${hostMosque.name}`}
                  </p>
                </div>
                {isStaffCompanionRole &&
                  relevantStudents.some((s) => s.companionUserId === currentUser.id) && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleTripAction(
                            relevantStudents
                              .filter((s) => s.companionUserId === currentUser.id)
                              .map((s) => s.id),
                            'في الطريق'
                          )
                        }
                        className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
                      >
                        انطلق بالطلاب
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleTripAction(
                            relevantStudents
                              .filter((s) => s.companionUserId === currentUser.id)
                              .map((s) => s.id),
                            'وصل للمقر'
                          )
                        }
                        className="px-4 py-2 min-h-[42px] rounded-sm bg-success text-white font-label text-label-md disabled:opacity-50"
                      >
                        تأكيد الوصول للمقر
                      </button>
                    </div>
                  )}
              </section>
            )}
          </>
        )}
      </main>

      <footer className="relative z-10 max-w-4xl w-full mx-auto text-center text-body-sm text-light-on-surface-variant pt-6">
        منصة اليوم القرآني المستقلة
      </footer>
      <LiveSyncToast state={syncState} />
    </div>
  );
};
