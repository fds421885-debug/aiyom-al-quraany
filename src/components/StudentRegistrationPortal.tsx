import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  fetchPublicRegistrationContext,
  PublicRegistrationContext,
  PublicRegistrationHalqa,
  submitPublicRegistration,
} from '../services/platformService';
import { getSurahMeta, MADINAH_SURAHS } from '../data/madinahMushafData';
import { ROLE_TO_LABEL, UserProfile, UserRole } from '../types';
import { AlertAcknowledgeModal } from './AlertFeedback';
import { AppSelect } from './AppSelect';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { SectionSkeleton } from './LoadingViews';
import { NoTeacherBadge } from './NoTeacherBadge';
import { PhoneInput } from './PhoneInput';

interface StudentRegistrationPortalProps {
  token: string;
  onExitToLogin: () => void;
}

function formatArabicPages(pages: number): string {
  const p = Math.max(1, Math.round(pages));
  if (p === 1) return 'صفحة واحدة';
  if (p === 2) return 'صفحتان';
  if (p >= 3 && p <= 10) return `${p} صفحات`;
  return `${p} صفحة`;
}

function formatArabicJuz(juz: number): string {
  if (juz === 1) return 'جزء واحد';
  if (juz === 2) return 'جزآن';
  if (juz >= 3 && juz <= 10) return `${juz} أجزاء`;
  return `${juz} جزءاً`;
}

function computeSurahRangeSummary(startSurah: number, endSurah: number) {
  const startMeta = getSurahMeta(startSurah);
  const endMeta = getSurahMeta(endSurah);
  const isValidOrder = endSurah >= startSurah;
  const startPage = startMeta.startPage;
  const endPage = endMeta.endPage;
  const pagesCount = isValidOrder ? Math.max(1, endPage - startPage + 1) : 0;

  let amountLabel = '';
  let planMode: 'juz' | 'pages' = 'pages';
  let juzCount = 0;
  let remPages = 0;

  if (isValidOrder) {
    if (pagesCount < 20) {
      planMode = 'pages';
      remPages = pagesCount;
      amountLabel = formatArabicPages(pagesCount);
    } else if (pagesCount >= 600) {
      planMode = 'juz';
      juzCount = 30;
      amountLabel = '30 جزءاً (القرآن كاملاً)';
    } else {
      planMode = 'juz';
      juzCount = Math.floor(pagesCount / 20);
      remPages = pagesCount % 20;
      if (remPages === 0) {
        amountLabel = formatArabicJuz(juzCount);
      } else {
        const juzPart = juzCount === 1 ? 'جزء' : formatArabicJuz(juzCount);
        amountLabel = `${juzPart} و ${formatArabicPages(remPages)}`;
      }
    }
  }

  const rangeTitle =
    startSurah === endSurah
      ? `سورة ${startMeta.name}`
      : `من سورة ${startMeta.name} إلى سورة ${endMeta.name}`;

  const trackLabel = isValidOrder ? `${rangeTitle} — ${amountLabel}` : rangeTitle;

  return {
    startMeta,
    endMeta,
    isValidOrder,
    startPage,
    endPage,
    pagesCount,
    planMode,
    juzCount,
    remPages,
    amountLabel,
    rangeTitle,
    trackLabel,
  };
}

const ROLE_PORTAL_HEADER: Record<
  string,
  { pageTitlePrefix: string; formTitle: string; formSubtitle: string; anotherBtn: string }
> = {
  student: {
    pageTitlePrefix: 'تسجيل طلاب',
    formTitle: 'بيانات تسجيل الطالب الجديد',
    formSubtitle: 'أكمل البيانات التالية واختر حلقتك ليتم إضافتك مباشرة.',
    anotherBtn: 'تسجيل طالب آخر',
  },
  teacher: {
    pageTitlePrefix: 'تسجيل معلمين',
    formTitle: 'بيانات تسجيل المعلم الجديد',
    formSubtitle:
      'أكمل بياناتك واختر الحلقة المتاحة؛ الحلقات المظللة بالرمادي مسندة بالفعل لمعلم آخر ولا يمكن اختيارها.',
    anotherBtn: 'تسجيل معلم آخر',
  },
  admin_staff: {
    pageTitlePrefix: 'تسجيل إداريين',
    formTitle: 'بيانات تسجيل الإداري الجديد',
    formSubtitle: 'أكمل بياناتك ليتم تفعيل حسابك الإداري في نطاق المسجد المحدد.',
    anotherBtn: 'تسجيل إداري آخر',
  },
  edu_coordinator: {
    pageTitlePrefix: 'تسجيل منسقين تعليميين',
    formTitle: 'بيانات تسجيل المنسق التعليمي الجديد',
    formSubtitle: 'أكمل بياناتك ليتم تفعيل حسابك التعليمي في المسجد المحدد.',
    anotherBtn: 'تسجيل منسق آخر',
  },
  edu_supervisor: {
    pageTitlePrefix: 'تسجيل مشرفين تعليميين',
    formTitle: 'بيانات تسجيل المشرف التعليمي الجديد',
    formSubtitle: 'أكمل بياناتك ليتم تفعيل حسابك الإشرافي على مستوى المجمع.',
    anotherBtn: 'تسجيل مشرف آخر',
  },
  admin_supervisor: {
    pageTitlePrefix: 'تسجيل مشرفين إداريين',
    formTitle: 'بيانات تسجيل المشرف الإداري الجديد',
    formSubtitle: 'أكمل بياناتك ليتم تفعيل حسابك الإشرافي الإداري على مستوى المجمع.',
    anotherBtn: 'تسجيل مشرف آخر',
  },
  complex_manager: {
    pageTitlePrefix: 'تسجيل مدير مجمع',
    formTitle: 'بيانات تسجيل مدير المجمع الجديد',
    formSubtitle: 'أكمل بياناتك ليتم تفعيل حساب إدارة المجمع.',
    anotherBtn: 'تسجيل حساب آخر',
  },
  display: {
    pageTitlePrefix: 'تسجيل شاشة عرض',
    formTitle: 'بيانات تسجيل حساب العارض',
    formSubtitle: 'أكمل البيانات ليتم تفعيل حساب شاشة العرض.',
    anotherBtn: 'تسجيل حساب آخر',
  },
};

export const StudentRegistrationPortal: React.FC<StudentRegistrationPortalProps> = ({
  token,
  onExitToLogin,
}) => {
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<PublicRegistrationContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [halqaId, setHalqaId] = useState('');
  const [halqaIdsByMosque, setHalqaIdsByMosque] = useState<Record<string, string>>({});
  const [startSurah, setStartSurah] = useState<number>(78);
  const [endSurah, setEndSurah] = useState<number>(114);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    user: UserProfile;
    targetRole: UserRole;
    halqaName: string;
    mosqueName: string;
    complexName: string;
  } | null>(null);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await fetchPublicRegistrationContext(token);
    setLoading(false);
    if (res.error || !res.data) {
      setContext(null);
      setLoadError(res.error || 'تعذر تحميل بيانات رابط التسجيل.');
      return;
    }
    setContext(res.data);
    if (res.data.targetRole === 'student' && res.data.halaqat.length === 1) {
      setHalqaId(res.data.halaqat[0].id);
    }
  }, [token]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const targetRole: UserRole = context?.targetRole || 'student';
  const isStudentRole = targetRole === 'student';
  const isTeacherRole = targetRole === 'teacher';

  const halaqatByMosque = useMemo(() => {
    const map = new Map<string, PublicRegistrationHalqa[]>();
    for (const h of context?.halaqat || []) {
      const list = map.get(h.mosqueId) || [];
      list.push(h);
      map.set(h.mosqueId, list);
    }
    return map;
  }, [context]);

  const availableTeacherHalaqatCount = useMemo(
    () => (context?.halaqat || []).filter((h) => !h.hasTeacher).length,
    [context]
  );

  const studentHalqaOptions = useMemo(
    () =>
      (context?.halaqat || []).map((h) => ({
        value: h.id,
        label: h.name,
        subLabel: h.teacherName ? `المعلم: ${h.teacherName}` : undefined,
        badge: !h.hasTeacher
          ? { text: 'لا تحتوي على معلم', tone: 'error' as const }
          : undefined,
      })),
    [context]
  );

  const surahOptions = useMemo(
    () =>
      MADINAH_SURAHS.map((s) => ({
        value: String(s.number),
        label: `${s.number}. سورة ${s.name}`,
        subLabel:
          s.startPage === s.endPage
            ? `صفحة ${s.startPage}`
            : `ص ${s.startPage} – ${s.endPage}`,
      })),
    []
  );

  const rangeSummary = useMemo(
    () => computeSurahRangeSummary(startSurah, endSurah),
    [startSurah, endSurah]
  );

  const portalMeta = ROLE_PORTAL_HEADER[targetRole] || {
    pageTitlePrefix: `تسجيل ${ROLE_TO_LABEL[targetRole] || targetRole}`,
    formTitle: `بيانات تسجيل ${ROLE_TO_LABEL[targetRole] || targetRole}`,
    formSubtitle: 'أكمل البيانات التالية لإتمام التسجيل.',
    anotherBtn: 'تسجيل حساب آخر',
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!context) return;

    setSubmitError(null);
    const cleanName = name.trim();
    const cleanNid = nationalId.replace(/\D/g, '');

    if (!cleanName) {
      setSubmitError(isStudentRole ? 'يرجى إدخال اسم الطالب كاملاً.' : 'يرجى إدخال الاسم الكامل.');
      return;
    }
    if (!/^\d{10}$/.test(cleanNid)) {
      setSubmitError('رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.');
      return;
    }

    if (isStudentRole) {
      const parsedAge = Number(age);
      if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
        setSubmitError('يرجى إدخال عمر صحيح للطالب (بين 4 و 80 سنة).');
        return;
      }
      if (!parentPhone.trim() || parentPhone.replace(/\D/g, '').length < 9) {
        setSubmitError('يرجى إدخال رقم جوال ولي الأمر بشكل صحيح.');
        return;
      }
      if (!rangeSummary.isValidOrder) {
        setSubmitError('سورة النهاية يجب أن تكون نفس سورة البداية أو بعدها حسب ترتيب المصحف.');
        return;
      }
      if (!halqaId) {
        setSubmitError('يرجى اختيار الحلقة التي ينتمي إليها الطالب.');
        return;
      }

      setSubmitting(true);
      const res = await submitPublicRegistration({
        token,
        name: cleanName,
        nationalId: cleanNid,
        age: parsedAge,
        parentPhone,
        studentPhone,
        halqaId,
        track: rangeSummary.trackLabel,
        planMode: rangeSummary.planMode,
        planStartSurah: startSurah,
        planStartAyah: 1,
        planEndSurah: endSurah,
        planEndAyah: rangeSummary.endMeta.ayahCount,
        planStartPage: rangeSummary.startPage,
        planEndPage: rangeSummary.endPage,
        planPagesCount: rangeSummary.pagesCount,
      });
      setSubmitting(false);

      if (res.error || !res.data) {
        setSubmitError(res.error || 'تعذر إرسال بيانات التسجيل.');
        return;
      }
      setSubmittedResult(res.data);
      return;
    }

    if (targetRole !== 'display' && (!phone.trim() || phone.replace(/\D/g, '').length < 9)) {
      setSubmitError('يرجى إدخال رقم الجوال بشكل صحيح (مثال: 05XXXXXXXX).');
      return;
    }

    if (isTeacherRole) {
      const pickedIds = Object.values(halqaIdsByMosque).filter(Boolean);
      if (pickedIds.length === 0) {
        setSubmitError('يرجى اختيار حلقة واحدة على الأقل من الحلقات المتاحة (غير المسندة لمعلم).');
        return;
      }
      const pickedOccupied = (context.halaqat || []).find(
        (h) => pickedIds.includes(h.id) && h.hasTeacher
      );
      if (pickedOccupied) {
        setSubmitError(
          `الحلقة «${pickedOccupied.name}» مسندة بالفعل للمعلم «${
            pickedOccupied.teacherName || 'آخر'
          }». يرجى اختيار حلقة أخرى.`
        );
        return;
      }
    }

    setSubmitting(true);
    const res = await submitPublicRegistration({
      token,
      name: cleanName,
      nationalId: cleanNid,
      phone,
      halqaIdsByMosque: isTeacherRole ? halqaIdsByMosque : undefined,
    });
    setSubmitting(false);

    if (res.error || !res.data) {
      setSubmitError(res.error || 'تعذر إتمام التسجيل.');
      return;
    }

    setSubmittedResult(res.data);
    if (isTeacherRole) {
      // Reload context so newly occupied halqa turns gray for any subsequent registration
      void loadContext();
    }
  };

  const handleRegisterAnother = () => {
    setName('');
    setNationalId('');
    setPhone('');
    setAge('');
    setParentPhone('');
    setStudentPhone('');
    setHalqaId(
      context?.targetRole === 'student' && context.halaqat.length === 1
        ? context.halaqat[0].id
        : ''
    );
    setHalqaIdsByMosque({});
    setStartSurah(78);
    setEndSurah(114);
    setSubmitError(null);
    setSubmittedResult(null);
  };

  const teacherNeedsHalqaMissing =
    isTeacherRole && (context?.halaqat.length || 0) === 0;
  const studentNeedsHalqaMissing =
    isStudentRole && (context?.halaqat.length || 0) === 0;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-light-surface text-light-on-surface relative overflow-x-hidden"
    >
      <LivingBackground variant="platform" />

      <main className="relative z-10 max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-6">
        <header className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl px-5 py-4 sm:px-6 sm:py-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <BrandLogo size={38} />
            <div className="min-w-0">
              <h1 className="font-headline text-lg sm:text-xl font-bold text-light-on-surface leading-relaxed">
                {context
                  ? `${portalMeta.pageTitlePrefix} — ${context.mosqueName}`
                  : 'بوابة التسجيل المباشر'}
              </h1>
              {context && (
                <p className="text-xs sm:text-sm text-light-on-surface-variant truncate">
                  {context.complexName}
                  {context.mosqueLocation ? ` · ${context.mosqueLocation}` : ''}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onExitToLogin}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">login</span>
            <span>تسجيل الدخول</span>
          </button>
        </header>

        {loading ? (
          <SectionSkeleton cardsCount={1} rowsCount={4} compact />
        ) : loadError || !context ? (
          <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-8 text-center shadow-sm flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-light-error-container text-light-on-error-container flex items-center justify-center">
              <span className="material-symbols-outlined text-[26px]">link_off</span>
            </div>
            <h2 className="font-headline text-lg font-bold text-light-on-surface">
              رابط التسجيل غير متاح حالياً
            </h2>
            <p className="text-sm text-light-on-surface-variant max-w-md leading-relaxed">
              {loadError || 'تعذر التحقق من رابط التسجيل.'}
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={loadContext}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-light-outline-variant hover:bg-light-surface-container-low font-label text-sm font-medium inline-flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">refresh</span>
                <span>إعادة المحاولة</span>
              </button>
              <button
                type="button"
                onClick={onExitToLogin}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-sm font-medium"
              >
                الذهاب لتسجيل الدخول
              </button>
            </div>
          </section>
        ) : submittedResult ? (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-light-surface-container-lowest/95 border border-success/35 rounded-xl p-6 sm:p-8 shadow-sm flex flex-col items-center text-center gap-4"
          >
            <div className="w-16 h-16 rounded-full bg-success-container text-on-success-container flex items-center justify-center">
              <span className="material-symbols-outlined text-[34px]">check_circle</span>
            </div>
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تم تسجيل {ROLE_TO_LABEL[submittedResult.targetRole] || 'الحساب'} وتفعيله بنجاح
              </h2>
              <p className="text-body-md text-light-on-surface-variant mt-1">
                أصبح الحساب معتمداً ومضافاً مباشرة في النظام ويمكن تسجيل الدخول به الآن.
              </p>
            </div>

            <div className="w-full bg-light-surface-container-low border border-light-outline-variant rounded-lg p-4 text-right grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-sm">
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">الاسم</span>
                <strong className="text-light-on-surface">{submittedResult.user.name}</strong>
              </div>
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">رقم الهوية</span>
                <strong dir="ltr" className="font-mono text-light-on-surface">
                  {submittedResult.user.nationalId}
                </strong>
              </div>
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">النطاق / المسجد</span>
                <strong className="text-light-primary">{submittedResult.mosqueName}</strong>
              </div>
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">
                  {submittedResult.targetRole === 'student' || submittedResult.targetRole === 'teacher'
                    ? 'الحلقة'
                    : 'الصفة'}
                </span>
                <strong className="text-light-primary">{submittedResult.halqaName}</strong>
              </div>
              {submittedResult.targetRole === 'student' && (
                <div className="sm:col-span-2">
                  <span className="text-light-on-surface-variant block text-[12px]">
                    مقرر التسميع
                  </span>
                  <strong className="text-light-on-surface">
                    {submittedResult.user.track || rangeSummary.trackLabel}
                  </strong>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleRegisterAnother}
                className="min-h-[42px] px-5 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container inline-flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">person_add</span>
                <span>{portalMeta.anotherBtn}</span>
              </button>
              <button
                type="button"
                onClick={onExitToLogin}
                className="min-h-[42px] px-4 py-2.5 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-md"
              >
                صفحة تسجيل الدخول
              </button>
            </div>
          </motion.section>
        ) : studentNeedsHalqaMissing || teacherNeedsHalqaMissing ? (
          <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-8 text-center shadow-sm flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[38px] text-warning">menu_book</span>
            <h2 className="font-headline text-title-lg text-light-on-surface">
              لم تُضف حلقات في {context.mosqueName} بعد
            </h2>
            <p className="text-body-md text-light-on-surface-variant max-w-md">
              يرجى من إدارة المسجد إضافة الحلقات أولاً ليتمكن المنتسبون من اختيار الحلقة عند التسجيل.
            </p>
          </section>
        ) : (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-5 sm:p-7 shadow-sm flex flex-col gap-4"
          >
            <div className="border-b border-light-outline-variant pb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-headline text-title-lg text-light-on-surface">
                  {portalMeta.formTitle}
                </h2>
                <p className="text-body-sm text-light-on-surface-variant mt-0.5">
                  {portalMeta.formSubtitle}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-info-container text-on-info-container font-label text-label-sm shrink-0">
                {ROLE_TO_LABEL[targetRole] || targetRole}
              </span>
            </div>

            <AlertAcknowledgeModal
              toast={submitError ? { type: 'error', text: submitError } : null}
              onDismiss={() => setSubmitError(null)}
            />

            {isStudentRole ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <label className="sm:col-span-2 flex flex-col gap-1">
                    <span className="font-label text-label-md">اسم الطالب الثلاثي أو الرباعي *</span>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="مثال: عبد الله محمد الأحمد"
                      className="h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">العمر *</span>
                    <input
                      type="number"
                      min={4}
                      max={80}
                      required
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      placeholder="مثال: 13"
                      className="h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">رقم الهوية (10 أرقام) *</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      required
                      value={nationalId}
                      onChange={(e) => setNationalId(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="10xxxxxxxx"
                      dir="ltr"
                      className="h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
                    />
                  </label>

                  <div className="min-w-0 flex flex-col gap-1">
                    <span className="font-label text-label-md">رقم جوال ولي الأمر *</span>
                    <PhoneInput
                      value={parentPhone}
                      onChange={setParentPhone}
                      placeholder="05xxxxxxxx"
                      required
                    />
                  </div>
                </div>

                <div className="min-w-0 flex flex-col gap-1">
                  <span className="font-label text-label-md">رقم جوال الطالب (اختياري)</span>
                  <PhoneInput
                    value={studentPhone}
                    onChange={setStudentPhone}
                    placeholder="05xxxxxxxx (اختياري)"
                  />
                </div>

                <div className="flex flex-col gap-2.5 p-3.5 rounded-md border border-light-outline-variant bg-light-surface-container-low/45">
                  <div className="flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px] text-light-primary">
                      menu_book
                    </span>
                    <span className="font-label text-label-md text-light-on-surface">
                      نطاق التسميع (حسب ترتيب المصحف) *
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        يبدأ من سورة
                      </span>
                      <AppSelect
                        value={String(startSurah)}
                        onChange={(val) => {
                          const nextS = Number(val) || 1;
                          setStartSurah(nextS);
                          if (nextS > endSurah) {
                            setEndSurah(nextS);
                          }
                        }}
                        options={surahOptions}
                        searchable
                        placeholder="اختر سورة البداية..."
                        searchPlaceholder="ابحث باسم السورة..."
                      />
                    </div>

                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        وحتى سورة
                      </span>
                      <AppSelect
                        value={String(endSurah)}
                        onChange={(val) => {
                          const nextE = Number(val) || 1;
                          setEndSurah(nextE);
                        }}
                        options={surahOptions}
                        searchable
                        placeholder="اختر سورة النهاية..."
                        searchPlaceholder="ابحث باسم السورة..."
                      />
                    </div>
                  </div>

                  {rangeSummary.isValidOrder ? (
                    <div className="mt-0.5 px-3 py-2.5 rounded-sm bg-info-container/80 border border-light-primary/20 text-on-info-container flex flex-wrap items-center justify-between gap-2 text-body-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="material-symbols-outlined text-[18px] shrink-0">
                          auto_stories
                        </span>
                        <span className="font-label">
                          المقدار:{' '}
                          <strong className="font-bold">{rangeSummary.amountLabel}</strong>
                          {rangeSummary.planMode === 'pages' && (
                            <span className="text-[12px] opacity-85 mr-1.5">(أقل من جزء)</span>
                          )}
                        </span>
                      </div>
                      <span className="text-[12px] opacity-85 font-mono tabular-nums whitespace-nowrap">
                        ص {rangeSummary.startPage}–{rangeSummary.endPage}
                        {rangeSummary.planMode === 'juz'
                          ? ` • ${formatArabicPages(rangeSummary.pagesCount)}`
                          : ''}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-0.5 px-3 py-2 rounded-sm bg-light-error-container text-light-error font-label text-label-sm flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[17px] shrink-0">
                        error
                      </span>
                      <span>
                        سورة النهاية يجب أن تكون نفس سورة البداية أو بعدها حسب ترتيب المصحف.
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <span className="font-label text-label-md">اختر حلقتك في المسجد *</span>
                  {context.halaqat.length <= 8 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {context.halaqat.map((h) => {
                        const selected = halqaId === h.id;
                        return (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => setHalqaId(h.id)}
                            className={`text-right p-3 rounded-md border transition-colors flex items-center justify-between gap-2 ${
                              selected
                                ? 'bg-info-container/70 border-light-primary text-light-on-surface ring-1 ring-light-primary'
                                : 'bg-light-surface-container-low/60 border-light-outline-variant hover:border-light-primary/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <strong className="font-headline text-body-md block truncate">
                                {h.name}
                              </strong>
                              {h.teacherName ? (
                                <span className="text-[12px] text-light-on-surface-variant block truncate">
                                  المعلم: {h.teacherName}
                                </span>
                              ) : (
                                <NoTeacherBadge compact className="mt-1" />
                              )}
                            </div>
                            <span
                              className={`material-symbols-outlined text-[20px] shrink-0 ${
                                selected ? 'text-light-primary' : 'text-light-outline-variant'
                              }`}
                            >
                              {selected ? 'radio_button_checked' : 'radio_button_unchecked'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <AppSelect
                      value={halqaId}
                      onChange={setHalqaId}
                      options={studentHalqaOptions}
                      placeholder="ابحث واختر حلقتك..."
                      searchable
                    />
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="sm:col-span-2 flex flex-col gap-1">
                    <span className="font-label text-label-md">الاسم الكامل *</span>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="الاسم الثلاثي أو الرباعي"
                      className="h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">رقم الهوية (10 أرقام) *</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      required
                      value={nationalId}
                      onChange={(e) => setNationalId(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="10xxxxxxxx"
                      dir="ltr"
                      className="h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
                    />
                  </label>

                  <div className="min-w-0 flex flex-col gap-1">
                    <span className="font-label text-label-md">
                      {targetRole === 'display' ? 'رقم الجوال (اختياري)' : 'رقم الجوال *'}
                    </span>
                    <PhoneInput
                      value={phone}
                      onChange={setPhone}
                      placeholder="05xxxxxxxx"
                      required={targetRole !== 'display'}
                    />
                  </div>
                </div>

                {isTeacherRole ? (
                  <div className="flex flex-col gap-3">
                    {availableTeacherHalaqatCount === 0 && (
                      <div className="p-3.5 rounded-sm bg-warning-container text-on-warning-container text-body-sm flex items-start gap-2">
                        <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
                          info
                        </span>
                        <span>
                          جميع الحلقات الحالية مسندة لمعلمين بالفعل (تظهر باللون الرمادي). يرجى التواصل مع إدارة المسجد لإضافة حلقة جديدة متاحة.
                        </span>
                      </div>
                    )}

                    {context.mosques.map((m) => {
                      const mHalaqat = halaqatByMosque.get(m.id) || [];
                      const selectedHid = halqaIdsByMosque[m.id] || '';
                      return (
                        <div
                          key={m.id}
                          className="flex flex-col gap-2 p-3.5 rounded-md border border-light-outline-variant bg-light-surface-container-low/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-label text-label-md text-light-on-surface">
                              {context.mosques.length > 1
                                ? `اختر الحلقة المتاحة في «${m.name}»:`
                                : 'اختر الحلقة المتاحة في المسجد *'}
                            </span>
                            {selectedHid && (
                              <button
                                type="button"
                                onClick={() =>
                                  setHalqaIdsByMosque((prev) => ({ ...prev, [m.id]: '' }))
                                }
                                className="text-[12px] font-label text-light-primary hover:underline"
                              >
                                إلغاء الاختيار
                              </button>
                            )}
                          </div>

                          {mHalaqat.length === 0 ? (
                            <p className="text-body-sm text-light-on-surface-variant">
                              لا توجد حلقات مسجلة في هذا المسجد حالياً.
                            </p>
                          ) : mHalaqat.length <= 8 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {mHalaqat.map((h) => {
                                const occupied = h.hasTeacher;
                                const selected = !occupied && selectedHid === h.id;
                                return (
                                  <button
                                    key={h.id}
                                    type="button"
                                    disabled={occupied}
                                    aria-disabled={occupied}
                                    onClick={() => {
                                      if (occupied) return;
                                      setHalqaIdsByMosque((prev) => ({
                                        ...prev,
                                        [m.id]: prev[m.id] === h.id ? '' : h.id,
                                      }));
                                    }}
                                    className={`text-right p-3 rounded-md border transition-colors flex items-center justify-between gap-2 ${
                                      occupied
                                        ? 'bg-neutral-200/80 dark:bg-neutral-700/50 border-neutral-300 dark:border-neutral-600 text-neutral-500 cursor-not-allowed opacity-85'
                                        : selected
                                          ? 'bg-info-container/75 border-light-primary text-light-on-surface ring-1 ring-light-primary'
                                          : 'bg-light-surface-container-lowest border-light-outline-variant hover:border-light-primary/60'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <strong
                                        className={`font-headline text-body-md block truncate ${
                                          occupied ? 'text-neutral-600' : 'text-light-on-surface'
                                        }`}
                                      >
                                        {h.name}
                                      </strong>
                                      {occupied ? (
                                        <span className="text-[12px] block truncate mt-0.5 text-neutral-600 font-medium">
                                          المعلم: {h.teacherName || 'مسندة لمعلم آخر'}
                                        </span>
                                      ) : (
                                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                          <span className="text-[12px] text-success font-medium">
                                            متاحة للاختيار
                                          </span>
                                          <NoTeacherBadge compact />
                                        </div>
                                      )}
                                    </div>
                                    <span
                                      className={`material-symbols-outlined text-[20px] shrink-0 ${
                                        occupied
                                          ? 'text-neutral-500'
                                          : selected
                                            ? 'text-light-primary'
                                            : 'text-light-outline-variant'
                                      }`}
                                    >
                                      {occupied
                                        ? 'lock'
                                        : selected
                                          ? 'radio_button_checked'
                                          : 'radio_button_unchecked'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <AppSelect
                              value={selectedHid}
                              onChange={(val) =>
                                setHalqaIdsByMosque((prev) => ({ ...prev, [m.id]: val }))
                              }
                              options={mHalaqat.map((h) => ({
                                value: h.id,
                                label: h.name,
                                disabled: h.hasTeacher,
                                subLabel: h.hasTeacher
                                  ? `المعلم: ${h.teacherName || 'مسندة لمعلم آخر'} (مشغولة)`
                                  : 'متاحة للاختيار',
                                badge: !h.hasTeacher
                                  ? { text: 'لا تحتوي على معلم', tone: 'error' as const }
                                  : undefined,
                              }))}
                              placeholder="اختر حلقة متاحة..."
                              searchable
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-md bg-light-surface-container-low border border-light-outline-variant text-body-sm text-light-on-surface-variant flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-light-primary">
                      verified_user
                    </span>
                    <span>
                      النطاق المعتمد للحساب: <strong>{context.complexName}</strong> —{' '}
                      <strong>{context.mosqueName}</strong>
                    </span>
                  </div>
                )}
              </>
            )}

            <div className="pt-2 border-t border-light-outline-variant flex justify-end">
              <button
                type="submit"
                disabled={submitting || (isTeacherRole && availableTeacherHalaqatCount === 0)}
                className="w-full sm:w-auto min-h-[46px] px-7 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-headline text-title-sm hover:bg-light-primary-container disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">how_to_reg</span>
                <span>{submitting ? 'جارٍ التسجيل...' : 'إرسال وإتمام التسجيل'}</span>
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};
