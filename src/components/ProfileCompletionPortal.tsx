import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  fetchPublicProfileCompletionContext,
  PublicProfileCompletionContext,
  submitPublicProfileCompletion,
} from '../services/platformService';
import { ROLE_TO_LABEL, UserProfile } from '../types';
import {
  getAccountMissingFields,
  getRoleSheetFieldSpec,
  isPlaceholderNationalId,
} from '../utils/spreadsheetHelpers';
import { AlertAcknowledgeModal } from './AlertFeedback';
import { AppSelect, AppSelectOption } from './AppSelect';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { SectionSkeleton } from './LoadingViews';
import { PhoneInput } from './PhoneInput';

interface ProfileCompletionPortalProps {
  token: string;
  onExitToLogin: () => void;
}

export const ProfileCompletionPortal: React.FC<ProfileCompletionPortalProps> = ({
  token,
  onExitToLogin,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<PublicProfileCompletionContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable form state seeded from the existing record
  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [mosqueId, setMosqueId] = useState('');
  const [halqaId, setHalqaId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completedUser, setCompletedUser] = useState<UserProfile | null>(null);
  const [wasAlreadyDone, setWasAlreadyDone] = useState(false);

  const hydrateFromUser = useCallback((u: UserProfile) => {
    setName(u.name || '');
    setNationalId(isPlaceholderNationalId(u.nationalId, u.role) ? '' : u.nationalId || '');
    setPhone(u.phone || '');
    setAge(u.age ? String(u.age) : '');
    setParentPhone(u.parentPhone || '');
    setMosqueId(u.mosqueId || u.mosqueIds?.[0] || '');
    setHalqaId(u.halqaId || '');
  }, []);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await fetchPublicProfileCompletionContext(token);
    setLoading(false);
    if (res.error || !res.data) {
      setContext(null);
      setLoadError(res.error || 'تعذر فتح رابط إكمال البيانات.');
      return;
    }
    setContext(res.data);
    hydrateFromUser(res.data.targetUser);
    if (res.data.alreadyCompleted) {
      setWasAlreadyDone(true);
      setCompletedUser(res.data.targetUser);
    }
  }, [token, hydrateFromUser]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const role = context?.targetUser.role || 'student';
  const roleLabel = ROLE_TO_LABEL[role] || role;
  const spec = getRoleSheetFieldSpec(role);
  const isStudent = role === 'student';
  const isTeacher = role === 'teacher';

  const parsedAge = age.trim() ? Math.round(Number(age.trim())) : undefined;
  const effectiveDraftProfile = useMemo<UserProfile | null>(() => {
    if (!context) return null;
    return {
      ...context.targetUser,
      name: name.trim(),
      nationalId: nationalId.replace(/\D/g, ''),
      phone: phone.trim(),
      parentPhone: parentPhone.trim(),
      age: parsedAge && Number.isFinite(parsedAge) ? parsedAge : undefined,
      mosqueId: mosqueId || undefined,
      mosqueIds: mosqueId ? [mosqueId] : [],
      halqaId: halqaId || undefined,
    };
  }, [context, name, nationalId, phone, parentPhone, parsedAge, mosqueId, halqaId]);

  const missingFields = useMemo(
    () => (effectiveDraftProfile ? getAccountMissingFields(effectiveDraftProfile) : []),
    [effectiveDraftProfile]
  );

  const missingName = !name.trim();
  const missingNid =
    spec.needsNationalId && !/^\d{10}$/.test(nationalId.replace(/\D/g, ''));
  const missingPhone =
    spec.phoneMode === 'required' && phone.replace(/\D/g, '').length < 9;
  const missingAge =
    spec.needsAge && (!parsedAge || !Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80);
  const missingParentPhone =
    spec.needsParentPhone && parentPhone.replace(/\D/g, '').length < 9;
  const missingMosque = spec.mosqueMode === 'select' && !mosqueId;
  const missingHalqa = spec.needsHalqa && !halqaId;

  const mosqueOptions = useMemo<AppSelectOption[]>(
    () =>
      (context?.mosques || []).map((m) => ({
        value: m.id,
        label: m.name,
        subLabel: m.location || undefined,
      })),
    [context]
  );

  const availableHalaqat = useMemo(() => {
    const all = context?.halaqat || [];
    if (!mosqueId) return all;
    return all.filter((h) => h.mosqueId === mosqueId);
  }, [context, mosqueId]);

  const halqaOptions = useMemo<AppSelectOption[]>(() => {
    const reservedSet = new Set(context?.reservedTeacherHalqaIds || []);
    const teacherMap = context?.teacherNamesByHalqaId || {};
    const mosqueById = new Map((context?.mosques || []).map((m) => [m.id, m.name]));

    return availableHalaqat.map((h) => {
      const tName = teacherMap[h.id];
      const occupiedForTeacher = isTeacher && reservedSet.has(h.id);
      const mPrefix = !mosqueId ? `${mosqueById.get(h.mosqueId) || ''} — ` : '';
      return {
        value: h.id,
        label: `${mPrefix}${h.name}`,
        disabled: occupiedForTeacher,
        subLabel: occupiedForTeacher
          ? `مشغولة — المعلم: ${tName || 'آخر'}`
          : tName
            ? `المعلم: ${tName}`
            : undefined,
        badge: !tName ? { text: 'لا تحتوي على معلم', tone: 'error' as const } : undefined,
      };
    });
  }, [availableHalaqat, context, isTeacher, mosqueId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!context) return;
    setSubmitError(null);

    if (missingFields.length > 0) {
      setSubmitError(`يرجى إكمال الحقول المحددة باللون الأحمر: ${missingFields.join('، ')}.`);
      return;
    }

    const patch: Parameters<typeof submitPublicProfileCompletion>[0]['patch'] = {
      name: name.trim(),
    };

    if (spec.needsNationalId) {
      patch.nationalId = nationalId.replace(/\D/g, '');
    }
    if (spec.phoneMode !== 'not_needed') {
      patch.phone = phone.trim();
    }
    if (spec.needsAge) {
      patch.age = parsedAge ?? null;
    }
    if (spec.needsParentPhone) {
      patch.parentPhone = parentPhone.trim();
    }
    if (spec.mosqueMode === 'select') {
      patch.mosqueId = mosqueId || null;
    }
    if (spec.needsHalqa) {
      patch.halqaId = halqaId || null;
    }

    setSubmitting(true);
    const res = await submitPublicProfileCompletion({ token, patch });
    setSubmitting(false);

    if (res.error || !res.data) {
      setSubmitError(res.error || 'تعذر حفظ البيانات، يرجى التحقق والمحاولة مرة أخرى.');
      return;
    }

    if (res.data.isStillIncomplete) {
      setSubmitError(
        `لا تزال هناك حقول ناقصة: ${res.data.remainingMissingFields.join('، ')}.`
      );
      return;
    }

    setCompletedUser(res.data.user);
    setWasAlreadyDone(false);
  };

  const fieldCardClass = (isMissing: boolean) =>
    `flex flex-col gap-1.5 rounded-lg border p-3.5 transition-all duration-300 ${
      isMissing
        ? 'bg-light-error-container/30 border-light-error/65 shadow-[0_0_0_1px_rgba(186,26,26,0.08)]'
        : 'bg-success-container/20 border-success/35'
    }`;

  const fieldHeaderStatus = (isMissing: boolean, optional?: boolean) => {
    if (optional && isMissing) {
      return (
        <span className="text-[11px] font-label text-light-on-surface-variant">اختياري</span>
      );
    }
    if (isMissing) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-label font-semibold text-light-error">
          <span className="material-symbols-outlined text-[14px]">error</span>
          مطلوب
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-label font-medium text-success">
        <span className="material-symbols-outlined text-[14px]">check_circle</span>
        مكتمل
      </span>
    );
  };

  const resolvedMosqueName = useMemo(() => {
    const mid = completedUser?.mosqueId || mosqueId;
    return context?.mosques.find((m) => m.id === mid)?.name || '';
  }, [completedUser, context, mosqueId]);

  const resolvedHalqaName = useMemo(() => {
    const hid = completedUser?.halqaId || halqaId;
    return (
      completedUser?.halqaName || context?.halaqat.find((h) => h.id === hid)?.name || ''
    );
  }, [completedUser, context, halqaId]);

  return (
    <div
      dir="rtl"
      className="min-h-dvh bg-light-surface text-light-on-surface relative overflow-x-hidden"
    >
      <LivingBackground variant="platform" />

      <main className="relative z-10 max-w-xl mx-auto px-4 sm:px-6 py-7 sm:py-12 flex flex-col gap-5">
        {/* Clean Minimal Header */}
        <motion.header
          initial={prefersReducedMotion ? false : { opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl px-4 sm:px-6 py-4 shadow-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size={38} />
            <div className="min-w-0">
              <h1 className="font-headline text-base sm:text-lg font-bold text-light-on-surface truncate">
                {isStudent ? 'استكمال بيانات الطالب' : `استكمال بيانات ${roleLabel}`}
              </h1>
              <p className="text-xs sm:text-sm text-light-on-surface-variant truncate">
                {context?.complexName || 'منصة الحلقات القرآنية'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitToLogin}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-xs sm:text-sm whitespace-nowrap shrink-0 transition-colors"
          >
            دخول المنصة
          </button>
        </motion.header>

        <AnimatePresence mode="wait">
          {loading ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <SectionSkeleton cardsCount={1} rowsCount={4} compact />
            </motion.div>
          ) : loadError || !context ? (
            <motion.section
              key="error"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-7 text-center shadow-sm flex flex-col items-center gap-3.5"
            >
              <div className="w-14 h-14 rounded-full bg-light-error-container text-light-error flex items-center justify-center">
                <span className="material-symbols-outlined text-[30px]">link_off</span>
              </div>
              <h2 className="font-headline text-title-md text-light-on-surface">
                الرابط غير متاح حالياً
              </h2>
              <p className="text-body-sm text-light-on-surface-variant max-w-sm leading-relaxed">
                {loadError || 'تعذر التحقق من رابط إكمال البيانات.'}
              </p>
              <button
                type="button"
                onClick={onExitToLogin}
                className="mt-1 min-h-[42px] px-5 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors"
              >
                الذهاب إلى تسجيل الدخول
              </button>
            </motion.section>
          ) : completedUser ? (
            <motion.section
              key="success"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.9, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="bg-light-surface-container-lowest/95 border border-success/40 rounded-2xl p-7 sm:p-9 text-center shadow-md flex flex-col items-center gap-4"
            >
              {/* Animated Checkmark Emblem */}
              <motion.div
                initial={prefersReducedMotion ? false : { scale: 0.4, rotate: -18, opacity: 0 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{
                  type: 'spring',
                  stiffness: 260,
                  damping: 18,
                  delay: 0.08,
                }}
                className="relative w-20 h-20 rounded-full bg-success-container text-success flex items-center justify-center shadow-sm"
              >
                {!prefersReducedMotion && (
                  <motion.span
                    initial={{ scale: 0.9, opacity: 0.7 }}
                    animate={{ scale: 1.45, opacity: 0 }}
                    transition={{ duration: 1.1, ease: 'easeOut' }}
                    className="absolute inset-0 rounded-full border-2 border-success"
                  />
                )}
                <svg
                  viewBox="0 0 24 24"
                  className="w-10 h-10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <motion.path
                    d="M5 12.5l4.5 4.5L19 7.5"
                    initial={prefersReducedMotion ? false : { pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.45, delay: 0.22, ease: 'easeOut' }}
                  />
                </svg>
              </motion.div>

              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.25 }}
                className="flex flex-col gap-1.5"
              >
                <h2 className="font-headline text-xl sm:text-2xl font-bold text-light-on-surface">
                  {wasAlreadyDone ? 'البيانات مكتملة ومُرسلة مسبقاً' : 'تم الإرسال بنجاح'}
                </h2>
                <p className="text-body-sm sm:text-body-md text-light-on-surface-variant max-w-md leading-relaxed">
                  {wasAlreadyDone
                    ? 'تم استكمال جميع البيانات المطلوبة مسبقاً والحساب مفعّل الآن في المنصة.'
                    : 'شكراً لك! تم استكمال وحفظ جميع البيانات وتحديثها في المنصة مباشرة، ويمكنك إغلاق هذه الصفحة.'}
                </p>
              </motion.div>

              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.35 }}
                className="w-full rounded-xl border border-success/25 bg-success-container/25 p-4 text-right grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-sm"
              >
                <div>
                  <span className="block text-[11px] text-light-on-surface-variant">الاسم</span>
                  <strong className="text-light-on-surface">{completedUser.name}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-light-on-surface-variant">الصفة</span>
                  <strong className="text-light-on-surface">{roleLabel}</strong>
                </div>
                {resolvedMosqueName && (
                  <div>
                    <span className="block text-[11px] text-light-on-surface-variant">
                      المسجد
                    </span>
                    <strong className="text-light-primary">{resolvedMosqueName}</strong>
                  </div>
                )}
                {resolvedHalqaName && (
                  <div>
                    <span className="block text-[11px] text-light-on-surface-variant">
                      الحلقة
                    </span>
                    <strong className="text-light-primary">{resolvedHalqaName}</strong>
                  </div>
                )}
              </motion.div>
            </motion.section>
          ) : (
            <motion.form
              key="form"
              onSubmit={handleSubmit}
              noValidate
              initial={prefersReducedMotion ? false : { opacity: 0, y: 18, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: -18, scale: 0.96 }
              }
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-2xl p-5 sm:p-7 shadow-sm flex flex-col gap-4"
            >
              {/* Friendly intro */}
              <div className="flex flex-col gap-2 pb-3 border-b border-light-outline-variant/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md sm:text-title-lg text-light-on-surface">
                    {context.targetUser.name || 'إكمال البيانات المطلوبة'}
                  </h2>
                  <span className="text-label-sm font-label text-light-primary">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-body-sm text-light-on-surface-variant leading-relaxed">
                  {isStudent
                    ? 'عزيزي ولي الأمر، جميع البيانات المسجلة تظهر جاهزة بالأسفل. يرجى إكمال الخانات المحددة باللون الأحمر فقط ثم الضغط على إرسال.'
                    : 'جميع البيانات المسجلة تظهر جاهزة بالأسفل. يرجى إكمال الخانات المحددة باللون الأحمر فقط ثم الضغط على إرسال.'}
                </p>

                {/* Live remaining indicator */}
                <AnimatePresence mode="wait">
                  {missingFields.length > 0 ? (
                    <motion.div
                      key="missing-bar"
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2 }}
                      className="mt-1 px-3 py-2 rounded-lg bg-light-error-container/45 border border-light-error/35 text-light-error text-xs sm:text-sm font-label flex items-start gap-2"
                    >
                      <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
                        edit_note
                      </span>
                      <span>
                        البيانات الناقصة المطلوب إكمالها:{' '}
                        <strong className="font-bold">{missingFields.join('، ')}</strong>
                      </span>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="ready-bar"
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2 }}
                      className="mt-1 px-3 py-2 rounded-lg bg-success-container/60 border border-success/35 text-on-success-container text-xs sm:text-sm font-label flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[18px] text-success shrink-0">
                        task_alt
                      </span>
                      <span>ممتاز! أصبحت جميع البيانات مكتملة وجاهزة للإرسال.</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <AlertAcknowledgeModal
                toast={submitError ? { type: 'error', text: submitError } : null}
                onDismiss={() => setSubmitError(null)}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Full Name */}
                <label className={`sm:col-span-2 ${fieldCardClass(missingName)}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-light-on-surface">
                      الاسم الكامل
                    </span>
                    {fieldHeaderStatus(missingName)}
                  </div>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="اكتب الاسم الكامل..."
                    className="h-11 px-3 rounded-md border border-light-outline-variant/80 bg-light-surface-container-lowest text-body-md outline-none focus:border-light-primary transition-colors"
                  />
                </label>

                {/* National ID */}
                {spec.needsNationalId && (
                  <label className={fieldCardClass(missingNid)}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-light-on-surface">
                        رقم الهوية (10 أرقام)
                      </span>
                      {fieldHeaderStatus(missingNid)}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      dir="ltr"
                      value={nationalId}
                      onChange={(e) =>
                        setNationalId(e.target.value.replace(/\D/g, '').slice(0, 10))
                      }
                      placeholder="10xxxxxxxx"
                      className="h-11 px-3 rounded-md border border-light-outline-variant/80 bg-light-surface-container-lowest font-mono text-body-md outline-none focus:border-light-primary transition-colors"
                    />
                  </label>
                )}

                {/* Age (Student only) */}
                {spec.needsAge && (
                  <label className={fieldCardClass(missingAge)}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-light-on-surface">
                        العمر
                      </span>
                      {fieldHeaderStatus(missingAge)}
                    </div>
                    <input
                      type="number"
                      min={4}
                      max={80}
                      dir="ltr"
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      placeholder="مثال: 12"
                      className="h-11 px-3 rounded-md border border-light-outline-variant/80 bg-light-surface-container-lowest font-mono text-body-md outline-none focus:border-light-primary transition-colors"
                    />
                  </label>
                )}

                {/* Phone */}
                {spec.phoneMode !== 'not_needed' && (
                  <div className={`min-w-0 ${fieldCardClass(missingPhone)}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-light-on-surface">
                        {isStudent ? 'رقم جوال الطالب' : 'رقم الجوال'}
                      </span>
                      {fieldHeaderStatus(missingPhone, spec.phoneMode === 'optional')}
                    </div>
                    <PhoneInput
                      value={phone}
                      onChange={setPhone}
                      placeholder={spec.phoneMode === 'optional' ? '05xxxxxxxx (اختياري)' : '05xxxxxxxx'}
                      required={spec.phoneMode === 'required'}
                    />
                  </div>
                )}

                {/* Parent Phone (Student only) */}
                {spec.needsParentPhone && (
                  <div className={`min-w-0 ${fieldCardClass(missingParentPhone)}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-light-on-surface">
                        رقم جوال ولي الأمر
                      </span>
                      {fieldHeaderStatus(missingParentPhone)}
                    </div>
                    <PhoneInput
                      value={parentPhone}
                      onChange={setParentPhone}
                      placeholder="05xxxxxxxx"
                      required
                    />
                  </div>
                )}

                {/* Mosque */}
                {spec.mosqueMode === 'complex_wide' ? (
                  <div className="sm:col-span-2 rounded-lg border border-success/35 bg-success-container/20 px-3.5 py-3 flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-light-on-surface">
                      النطاق: جميع مساجد {context.complexName}
                    </span>
                    {fieldHeaderStatus(false)}
                  </div>
                ) : spec.mosqueMode === 'select' ? (
                  <div className={`min-w-0 ${fieldCardClass(missingMosque)}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-light-on-surface">
                        المسجد
                      </span>
                      {fieldHeaderStatus(missingMosque)}
                    </div>
                    <AppSelect
                      value={mosqueId}
                      onChange={(val) => {
                        setMosqueId(val);
                        if (halqaId) {
                          const h = context.halaqat.find((item) => item.id === halqaId);
                          if (h && val && h.mosqueId !== val) {
                            setHalqaId('');
                          }
                        }
                      }}
                      options={mosqueOptions}
                      placeholder="اختر المسجد..."
                      searchable={mosqueOptions.length > 5}
                      variant={missingMosque ? 'error' : 'default'}
                    />
                  </div>
                ) : null}

                {/* Halqa */}
                {spec.needsHalqa && (
                  <div className={`min-w-0 ${fieldCardClass(missingHalqa)}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-light-on-surface">
                        الحلقة
                      </span>
                      {fieldHeaderStatus(missingHalqa)}
                    </div>
                    <AppSelect
                      value={halqaId}
                      onChange={(val) => {
                        setHalqaId(val);
                        const h = context.halaqat.find((item) => item.id === val);
                        if (h && h.mosqueId !== mosqueId) {
                          setMosqueId(h.mosqueId);
                        }
                      }}
                      options={halqaOptions}
                      placeholder="اختر الحلقة..."
                      searchable={halqaOptions.length > 5}
                      variant={missingHalqa ? 'error' : 'default'}
                    />
                  </div>
                )}
              </div>

              {/* Submit Action */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full min-h-[48px] px-6 py-3 rounded-xl font-headline text-base font-bold inline-flex items-center justify-center gap-2 transition-all duration-300 shadow-sm disabled:opacity-60 ${
                    missingFields.length === 0
                      ? 'bg-success text-white hover:opacity-95'
                      : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                  }`}
                >
                  {submitting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                      <span>جارٍ الإرسال والحفظ...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[20px]">send</span>
                      <span>إرسال وإكمال البيانات</span>
                    </>
                  )}
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};
