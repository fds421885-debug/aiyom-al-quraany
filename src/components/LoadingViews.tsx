import React from 'react';
import { BrandLogo, LivingBackground } from './BrandLogo';

interface SplashLoaderProps {
  statusMessage?: string;
  stepLabel?: string;
  percent?: number;
  overlay?: boolean;
}

export const SplashLoader: React.FC<SplashLoaderProps> = ({
  statusMessage = 'جارٍ مزامنة بيانات المجمعات واللجان...',
  stepLabel = 'الخطوة 2 من 3',
  percent = 75,
  overlay = false,
}) => {
  const safePercent = Math.max(8, Math.min(100, percent));

  const card = (
    <section className="relative z-10 max-w-md w-full bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 flex flex-col items-center text-center gap-6 shadow-sm">
      <div className="relative w-24 h-24 flex items-center justify-center">
        <svg viewBox="0 0 100 100" className="w-24 h-24 animate-spin-smooth" aria-hidden="true">
          <circle
            cx="50"
            cy="50"
            r="44"
            fill="none"
            stroke="#E1E3E3"
            strokeWidth="4"
          />
          <circle
            cx="50"
            cy="50"
            r="44"
            fill="none"
            stroke="#004352"
            strokeWidth="4"
            strokeDasharray="90 200"
            strokeLinecap="round"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <BrandLogo size={42} />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h1 className="font-headline text-headline-md text-light-on-surface">منصة اليوم القرآني</h1>
        <p className="text-body-md text-light-primary font-medium">{statusMessage}</p>
      </div>

      <div className="w-full flex flex-col gap-2">
        <div className="w-full h-2 rounded-full bg-light-surface-container-highest overflow-hidden">
          <div
            className="h-full rounded-full bg-light-primary transition-all duration-300"
            style={{ width: `${safePercent}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-body-sm text-light-on-surface-variant font-mono tabular-nums">
          <span>{stepLabel}</span>
          <span>{safePercent}%</span>
        </div>
      </div>
    </section>
  );

  if (overlay) {
    return (
      <div className="fixed inset-0 z-50 bg-light-surface/90 backdrop-blur-sm flex items-center justify-center p-4">
        <LivingBackground variant="login" />
        {card}
      </div>
    );
  }

  return (
    <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4 sm:p-8 bg-light-surface">
      <LivingBackground variant="login" />
      {card}
    </div>
  );
};

interface SectionSkeletonProps {
  cardsCount?: number;
  rowsCount?: number;
  compact?: boolean;
}

export const SectionSkeleton: React.FC<SectionSkeletonProps> = ({
  cardsCount = 3,
  rowsCount = 4,
  compact = false,
}) => {
  return (
    <div className="w-full flex flex-col gap-6" aria-busy="true" aria-label="جاري تحميل البيانات">
      {!compact && (
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="w-56 h-6 rounded bg-light-surface-container-highest animate-shimmer" />
            <div className="w-40 h-4 rounded bg-light-surface-container-high animate-shimmer" />
          </div>
          <div className="w-32 h-9 rounded-sm bg-light-surface-container-highest animate-shimmer hidden sm:block" />
        </div>
      )}

      {cardsCount > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {Array.from({ length: cardsCount }).map((_, idx) => (
            <div
              key={idx}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3"
            >
              <div className="w-28 h-4 rounded bg-light-surface-container-high animate-shimmer" />
              <div className="w-20 h-9 rounded bg-light-surface-container-highest animate-shimmer" />
              <div className="w-24 h-3 rounded bg-light-surface-container-high animate-shimmer" />
            </div>
          ))}
        </div>
      )}

      <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="w-44 h-5 rounded bg-light-surface-container-highest animate-shimmer" />
        <div className="flex flex-col gap-3">
          {Array.from({ length: rowsCount }).map((_, idx) => (
            <div
              key={idx}
              className="h-12 rounded bg-light-surface-container-low animate-shimmer"
            />
          ))}
        </div>
      </div>
    </div>
  );
};
