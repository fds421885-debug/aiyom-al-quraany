import React, { useRef, useState } from 'react';
import {
  authenticateByNationalId,
  isValidPhoneInput,
  normalizeArabicDigits,
} from '../services/platformService';
import { UserProfile } from '../types';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { SplashLoader } from './LoadingViews';

interface AlertState {
  type: 'error' | 'success';
  title: string;
  message: string;
}

interface LoginScreenProps {
  initialError?: { title: string; message: string } | null;
  onAuthenticated: (user: UserProfile) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  initialError = null,
  onAuthenticated,
}) => {
  const [credential, setCredential] = useState<string>(() => {
    try {
      return localStorage.getItem('qd_remembered_id') || '';
    } catch {
      return '';
    }
  });
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [alert, setAlert] = useState<AlertState | null>(
    initialError
      ? { type: 'error', title: initialError.title, message: initialError.message }
      : null
  );
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = normalizeArabicDigits(credential).replace(/[\s-]/g, '').trim();
    const isValidNid = /^\d{10}$/.test(val);
    const isValidPhone = isValidPhoneInput(val);

    if (!isValidNid && !isValidPhone) {
      setAlert({
        type: 'error',
        title: 'بيانات الدخول غير مكتملة',
        message:
          'يرجى إدخال رقم هوية صحيح من 10 أرقام، أو رقم الهاتف المسجل (مثال: 05XXXXXXXX).',
      });
      return;
    }

    setIsLoading(true);
    setAlert(null);

    try {
      const result = await authenticateByNationalId(val);
      setIsLoading(false);

      if (result.user) {
        try {
          if (rememberMe) {
            localStorage.setItem('qd_remembered_id', val);
          } else {
            localStorage.removeItem('qd_remembered_id');
          }
        } catch {
          // ignore storage errors
        }

        onAuthenticated(result.user);
      } else {
        setAlert({
          type: 'error',
          title: result.errorTitle || 'تعذر تسجيل الدخول',
          message: result.errorMessage || 'يرجى المحاولة مرة أخرى.',
        });
      }
    } catch {
      setIsLoading(false);
      setAlert({
        type: 'error',
        title: 'خطأ في الاتصال',
        message: 'تعذر الوصول إلى خادم قاعدة البيانات حاليًا.',
      });
    }
  };

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col justify-between p-4 sm:p-10 lg:px-16 lg:py-10 bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="login" />
      </div>
      {isLoading && (
        <SplashLoader
          overlay
          statusMessage="جارٍ التحقق من البيانات ومزامنة الحساب..."
          stepLabel="الخطوة 1 من 2"
          percent={65}
        />
      )}

      {/* Top Brand Bar */}
      <header className="relative z-10 max-w-6xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo size={42} />
          <div className="min-w-0">
            <span className="font-headline text-title-md text-light-on-surface block leading-tight truncate">
              اليوم القرآني
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant block leading-tight truncate">
              المنصة المركزية لإدارة الاختبارات القرآنية
            </span>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-primary font-label text-label-md shrink-0 whitespace-nowrap">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            verified_user
          </span>
          <span>الدخول بالهوية أو رقم الهاتف</span>
        </span>
      </header>

      {/* Centered Login Card */}
      <main className="relative z-10 w-full max-w-lg mx-auto my-6 sm:my-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-5 sm:p-10 shadow-sm flex flex-col gap-5 sm:gap-6">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">
            مرحبًا بك في اليوم القرآني
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            أدخل رقم الهوية الوطنية أو الإقامة، أو رقم الهاتف المسجل (للإدارة والمشرفين والمنسق التعليمي والإداري وولي الأمر) للانتقال مباشرةً إلى واجهتك.
          </p>
        </div>

        {alert && (
          <div
            role="alert"
            className={`flex items-start gap-3 px-4 py-3.5 rounded-[8px] border ${
              alert.type === 'error'
                ? 'bg-light-error-container text-light-on-error-container border-light-error/20'
                : 'bg-success-container text-on-success-container border-success/20'
            }`}
          >
            <span className="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">
              {alert.type === 'error' ? 'error' : 'check_circle'}
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-lg">{alert.title}</span>
              <span className="font-body text-body-sm">{alert.message}</span>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <label className="flex flex-col gap-2">
            <span className="font-label text-label-lg text-light-on-surface">
              رقم الهوية الوطنية / الإقامة أو رقم الهاتف
            </span>
            <div className="relative flex items-center">
              <span
                className="material-symbols-outlined text-[20px] text-light-on-surface-variant absolute right-3.5 pointer-events-none"
                aria-hidden="true"
              >
                badge
              </span>
              <input
                ref={inputRef}
                id="national-id-input"
                type="tel"
                inputMode="tel"
                dir="ltr"
                maxLength={24}
                autoComplete="off"
                value={credential}
                onChange={(e) => {
                  const clean = normalizeArabicDigits(e.target.value)
                    .replace(/[^\d+]/g, '')
                    .slice(0, 20);
                  setCredential(clean);
                  if (alert) setAlert(null);
                }}
                placeholder="10 أرقام للهوية — أو رقم الهاتف المسجل 05XXXXXXXX"
                className="w-full rounded-sm border border-light-outline-variant bg-light-surface-container-lowest pr-11 pl-4 py-3 font-mono text-body-lg text-right text-light-on-surface placeholder:font-body placeholder:text-body-md placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary tabular-nums"
              />
            </div>
          </label>

          <div className="flex items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                id="remember-id"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded-sm border-light-outline-variant text-light-primary focus:ring-light-primary accent-[#004352]"
              />
              <span className="font-body text-body-md text-light-on-surface-variant">
                تذكر تسجيل الدخول
              </span>
            </label>
          </div>

          <button
            id="login-submit-btn"
            type="submit"
            disabled={isLoading}
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-sm bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 transition-colors duration-state-change"
          >
            {isLoading && (
              <span
                className="material-symbols-outlined text-[20px] animate-spin-smooth"
                aria-hidden="true"
              >
                progress_activity
              </span>
            )}
            <span className="font-label text-label-lg">
              {isLoading ? 'جاري التحقق من البيانات...' : 'تسجيل الدخول'}
            </span>
            {!isLoading && (
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_back
              </span>
            )}
          </button>
        </form>
      </main>

      <footer className="relative z-10 max-w-6xl w-full mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-body-sm text-light-on-surface-variant border-t border-light-outline-variant/60 pt-4">
        <span>منصة اليوم القرآني المستقلة • جميع الحقوق محفوظة</span>
      </footer>
    </div>
  );
};
