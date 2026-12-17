import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  fetchPublicStudentRegistrationContext,
  PublicStudentRegistrationContext,
  submitPublicStudentRegistration,
} from '../services/platformService';
import { UserProfile } from '../types';
import { AppSelect } from './AppSelect';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { SectionSkeleton } from './LoadingViews';
import { PhoneInput } from './PhoneInput';

interface StudentRegistrationPortalProps {
  token: string;
  onExitToLogin: () => void;
}

const TRACK_OPTIONS = [
  { value: 'جزء عمّ', label: 'جزء عمّ (1 جزء)' },
  { value: 'جزءان', label: 'جزءان (2 جزء)' },
  { value: '3 أجزاء', label: '3 أجزاء' },
  { value: '5 أجزاء', label: '5 أجزاء' },
  { value: '10 أجزاء', label: '10 أجزاء' },
  { value: '15 جزءاً', label: '15 جزءاً' },
  { value: '20 جزءاً', label: '20 جزءاً' },
  { value: '25 جزءاً', label: '25 جزءاً' },
  { value: 'القرآن كاملاً (30 جزءاً)', label: 'القرآن كاملاً (30 جزءاً)' },
];

export const StudentRegistrationPortal: React.FC<StudentRegistrationPortalProps> = ({
  token,
  onExitToLogin,
}) => {
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<PublicStudentRegistrationContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [age, setAge] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [halqaId, setHalqaId] = useState('');
  const [track, setTrack] = useState('5 أجزاء');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    student: UserProfile;
    halqaName: string;
    mosqueName: string;
    complexName: string;
  } | null>(null);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await fetchPublicStudentRegistrationContext(token);
    setLoading(false);
    if (res.error || !res.data) {
      setContext(null);
      setLoadError(res.error || 'تعذر تحميل بيانات رابط التسجيل.');
      return;
    }
    setContext(res.data);
    if (res.data.halaqat.length === 1) {
      setHalqaId(res.data.halaqat[0].id);
    }
  }, [token]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const halqaOptions = useMemo(
    () =>
      (context?.halaqat || []).map((h) => ({
        value: h.id,
        label: h.name,
        subLabel: h.teacherName ? `المعلم: ${h.teacherName}` : 'بدون معلم مسند حالياً',
      })),
    [context]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!context) return;

    setSubmitError(null);
    const cleanName = name.trim();
    const cleanNid = nationalId.replace(/\D/g, '');
    const parsedAge = Number(age);

    if (!cleanName) {
      setSubmitError('يرجى إدخال اسم الطالب كاملاً.');
      return;
    }
    if (!/^\d{10}$/.test(cleanNid)) {
      setSubmitError('رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.');
      return;
    }
    if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
      setSubmitError('يرجى إدخال عمر صحيح للطالب (بين 4 و 80 سنة).');
      return;
    }
    if (!parentPhone.trim() || parentPhone.replace(/\D/g, '').length < 9) {
      setSubmitError('يرجى إدخال رقم جوال ولي الأمر بشكل صحيح.');
      return;
    }
    if (!halqaId) {
      setSubmitError('يرجى اختيار الحلقة التي ينتمي إليها الطالب.');
      return;
    }

    setSubmitting(true);
    const res = await submitPublicStudentRegistration({
      token,
      name: cleanName,
      nationalId: cleanNid,
      age: parsedAge,
      parentPhone,
      studentPhone,
      halqaId,
      track,
    });
    setSubmitting(false);

    if (res.error || !res.data) {
      setSubmitError(res.error || 'تعذر إرسال بيانات التسجيل.');
      return;
    }

    setSubmittedResult(res.data);
  };

  const handleRegisterAnother = () => {
    setName('');
    setNationalId('');
    setAge('');
    setParentPhone('');
    setStudentPhone('');
    setHalqaId(context?.halaqat.length === 1 ? context.halaqat[0].id : '');
    setTrack('5 أجزاء');
    setSubmitError(null);
    setSubmittedResult(null);
  };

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
                {context ? `تسجيل طلاب — ${context.mosqueName}` : 'بوابة تسجيل الطلاب المباشر'}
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
                تم تسجيل الطالب وإضافته للحلقة بنجاح
              </h2>
              <p className="text-body-md text-light-on-surface-variant mt-1">
                أصبحت بيانات الطالب معتمدة ومضافة مباشرة في نظام المسجد.
              </p>
            </div>

            <div className="w-full bg-light-surface-container-low border border-light-outline-variant rounded-lg p-4 text-right grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-sm">
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">اسم الطالب</span>
                <strong className="text-light-on-surface">{submittedResult.student.name}</strong>
              </div>
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">رقم الهوية</span>
                <strong dir="ltr" className="font-mono text-light-on-surface">
                  {submittedResult.student.nationalId}
                </strong>
              </div>
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">المسجد</span>
                <strong className="text-light-primary">{submittedResult.mosqueName}</strong>
              </div>
              <div>
                <span className="text-light-on-surface-variant block text-[12px]">الحلقة المسجل بها</span>
                <strong className="text-light-primary">{submittedResult.halqaName}</strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-light-on-surface-variant block text-[12px]">المسار القرآني</span>
                <strong className="text-light-on-surface">
                  {submittedResult.student.track || track}
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleRegisterAnother}
                className="min-h-[42px] px-5 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container inline-flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">person_add</span>
                <span>تسجيل طالب آخر</span>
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
        ) : context.halaqat.length === 0 ? (
          <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-8 text-center shadow-sm flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[38px] text-warning">menu_book</span>
            <h2 className="font-headline text-title-lg text-light-on-surface">
              لم تُضف حلقات في {context.mosqueName} بعد
            </h2>
            <p className="text-body-md text-light-on-surface-variant max-w-md">
              يرجى من إداري المسجد إضافة الحلقات أولاً ليتمكن الطلاب من اختيار حلقتهم عند التسجيل.
            </p>
          </section>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-5 sm:p-7 shadow-sm flex flex-col gap-4"
          >
            <div className="border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-title-lg text-light-on-surface">
                بيانات تسجيل الطالب الجديد
              </h2>
              <p className="text-body-sm text-light-on-surface-variant mt-0.5">
                أكمل البيانات التالية واختر حلقتك ليتم إضافتك مباشرة في كشوف {context.mosqueName}.
              </p>
            </div>

            {submitError && (
              <div
                role="alert"
                className="px-4 py-3 rounded-lg bg-light-error-container text-light-on-error-container text-body-sm flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
                <span>{submitError}</span>
              </div>
            )}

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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="min-w-0 flex flex-col gap-1">
                <span className="font-label text-label-md">رقم جوال الطالب (اختياري)</span>
                <PhoneInput
                  value={studentPhone}
                  onChange={setStudentPhone}
                  placeholder="05xxxxxxxx (اختياري)"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسار القرآني</span>
                <AppSelect
                  value={track}
                  onChange={setTrack}
                  options={TRACK_OPTIONS}
                  searchable={false}
                />
              </div>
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
                          <span className="text-[12px] text-light-on-surface-variant block truncate">
                            {h.teacherName ? `المعلم: ${h.teacherName}` : 'حلقة بالمسجد'}
                          </span>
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
                  options={halqaOptions}
                  placeholder="ابحث واختر حلقتك..."
                  searchable
                />
              )}
            </div>

            <div className="pt-2 border-t border-light-outline-variant flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto min-h-[46px] px-7 py-2.5 rounded-lg bg-light-primary text-light-on-primary font-headline text-title-sm hover:bg-light-primary-container disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">how_to_reg</span>
                <span>{submitting ? 'جارٍ التسجيل...' : 'إرسال والتسجيل في الحلقة'}</span>
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};
