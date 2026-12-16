import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BrandLogo } from './BrandLogo';

interface ComplexWelcomeShowcaseProps {
  complexName?: string | null;
  playKey: number | string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  settleDurationMs?: number;
  paused?: boolean;
}

export function formatWelcomeComplexPhrase(rawName?: string | null): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) {
    return 'مجمع اليوم القرآني يرحب بكم';
  }
  const hasPrefix = trimmed.startsWith('مجمع ') || trimmed === 'مجمع';
  const fullName = hasPrefix ? trimmed : `مجمع ${trimmed}`;
  return `${fullName} يرحب بكم`;
}

export const ComplexWelcomeShowcase: React.FC<ComplexWelcomeShowcaseProps> = ({
  complexName,
  playKey,
  subtitle = 'نسعد بتشريفكم في رحاب القرآن الكريم ونتمنى لجميع طلابنا التوفيق والسداد',
  actionLabel,
  onAction,
  settleDurationMs,
  paused = false,
}) => {
  const reducedMotion = useReducedMotion();
  const welcomePhrase = formatWelcomeComplexPhrase(complexName);

  return (
    <motion.section
      key={playKey}
      initial={reducedMotion ? false : { opacity: 0, scale: 0.975 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={reducedMotion ? undefined : { opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      className="relative flex-1 min-h-[58dvh] rounded-lg border border-light-outline-variant/80 bg-light-surface-container-lowest overflow-hidden flex flex-col items-center justify-center px-5 py-10 sm:px-10 sm:py-14 text-center shadow-sm"
    >
      {/* Multi-layered Luminous Jewel Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 18% 22%, rgba(216, 243, 230, 0.85) 0%, transparent 46%), radial-gradient(circle at 82% 24%, rgba(219, 245, 255, 0.88) 0%, transparent 46%), radial-gradient(circle at 50% 85%, rgba(254, 243, 199, 0.85) 0%, transparent 52%), radial-gradient(circle at 85% 80%, rgba(255, 219, 208, 0.55) 0%, transparent 40%)',
        }}
      />

      {/* Ambient expanding glow halos that settle gracefully */}
      <motion.div
        aria-hidden="true"
        initial={reducedMotion ? false : { opacity: 0, scale: 0.65 }}
        animate={{ opacity: 0.9, scale: 1 }}
        transition={{ duration: 1.25, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute w-[min(86vw,640px)] aspect-square rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(15,92,110,0.09) 0%, rgba(19,111,74,0.07) 38%, rgba(217,119,6,0.06) 64%, transparent 74%)',
        }}
      />

      {/* Subtle corner geometric accents */}
      <motion.svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        initial={reducedMotion ? false : { opacity: 0, scale: 0.7, rotate: -18 }}
        animate={{ opacity: 0.24, scale: 1, rotate: 0 }}
        transition={{ duration: 1.15, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute top-4 right-4 sm:top-7 sm:right-8 w-20 h-20 sm:w-28 sm:h-28 text-[#0F5C6E]"
        fill="none"
      >
        <rect x="24" y="24" width="72" height="72" rx="6" stroke="currentColor" strokeWidth="1.5" />
        <rect
          x="24"
          y="24"
          width="72"
          height="72"
          rx="6"
          transform="rotate(45 60 60)"
          stroke="#D97706"
          strokeWidth="1.5"
        />
        <circle cx="60" cy="60" r="16" stroke="#136F4A" strokeWidth="1.5" />
      </motion.svg>

      <motion.svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        initial={reducedMotion ? false : { opacity: 0, scale: 0.7, rotate: 18 }}
        animate={{ opacity: 0.22, scale: 1, rotate: 0 }}
        transition={{ duration: 1.15, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute bottom-4 left-4 sm:bottom-7 sm:left-8 w-20 h-20 sm:w-28 sm:h-28 text-[#C86442]"
        fill="none"
      >
        <rect x="24" y="24" width="72" height="72" rx="6" stroke="currentColor" strokeWidth="1.5" />
        <rect
          x="24"
          y="24"
          width="72"
          height="72"
          rx="6"
          transform="rotate(45 60 60)"
          stroke="#0F5C6E"
          strokeWidth="1.5"
        />
        <circle cx="60" cy="60" r="16" stroke="#D97706" strokeWidth="1.5" />
      </motion.svg>

      {/* Main Centered Welcome Content */}
      <div className="relative z-10 max-w-4xl w-full flex flex-col items-center gap-5 sm:gap-6">
        {/* Radial Geometric Crest + Logo */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, scale: 0.65, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
          className="relative flex items-center justify-center"
        >
          <motion.div
            aria-hidden="true"
            initial={reducedMotion ? false : { opacity: 0, rotate: -35, scale: 0.8 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            transition={{ duration: 1.1, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
            className="w-28 h-28 sm:w-32 sm:h-32 rounded-full p-1.5 flex items-center justify-center shadow-sm"
            style={{
              background:
                'conic-gradient(from 45deg, #0F5C6E, #136F4A, #D97706, #C86442, #0F5C6E)',
            }}
          >
            <div className="w-full h-full rounded-full bg-light-surface-container-lowest flex items-center justify-center">
              <BrandLogo size={66} />
            </div>
          </motion.div>
        </motion.div>

        {/* Ornamental Tri-Color Divider */}
        <motion.div
          aria-hidden="true"
          initial={reducedMotion ? false : { opacity: 0, scaleX: 0 }}
          animate={{ opacity: 1, scaleX: 1 }}
          transition={{ duration: 0.7, delay: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="h-1 w-44 sm:w-64 rounded-full origin-center"
          style={{
            background:
              'linear-gradient(90deg, rgba(15,92,110,0.15) 0%, #0F5C6E 25%, #136F4A 50%, #D97706 75%, rgba(200,100,66,0.15) 100%)',
          }}
        />

        {/* Hero Complex Name Greeting */}
        <motion.h2
          initial={reducedMotion ? false : { opacity: 0, y: 24, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.72, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="font-display font-bold leading-tight text-balance px-2 bg-gradient-to-l from-[#004352] via-[#136F4A] to-[#B45309] bg-clip-text text-transparent"
          style={{ fontSize: 'clamp(1.85rem, 4.4vw, 3.75rem)' }}
        >
          {welcomePhrase}
        </motion.h2>

        {/* Warm Ahlan Wa Sahlan Line */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 20, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.72, ease: [0.16, 1, 0.3, 1] }}
          className="flex items-center justify-center gap-3 sm:gap-5 px-4"
        >
          <span
            aria-hidden="true"
            className="hidden sm:inline-block h-0.5 w-12 rounded-full bg-gradient-to-l from-[#D97706] to-transparent"
          />
          <p
            className="font-headline font-bold leading-snug bg-gradient-to-r from-[#0F5C6E] via-[#C86442] to-[#D97706] bg-clip-text text-transparent"
            style={{ fontSize: 'clamp(1.5rem, 3.4vw, 2.85rem)' }}
          >
            أهلاً وسهلاً
          </p>
          <span
            aria-hidden="true"
            className="hidden sm:inline-block h-0.5 w-12 rounded-full bg-gradient-to-r from-[#D97706] to-transparent"
          />
        </motion.div>

        {/* Calm Settled Subtext */}
        {subtitle && (
          <motion.p
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.96, ease: [0.16, 1, 0.3, 1] }}
            className="font-body text-body-lg sm:text-headline-sm text-light-on-surface-variant max-w-2xl leading-relaxed"
          >
            {subtitle}
          </motion.p>
        )}

        {/* Optional Action (e.g. skip straight to live slides on startup) */}
        {actionLabel && onAction && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 1.15, ease: [0.16, 1, 0.3, 1] }}
            className="pt-2"
          >
            <button
              type="button"
              onClick={onAction}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors whitespace-nowrap shrink-0"
            >
              <span>{actionLabel}</span>
              <span className="material-symbols-outlined text-[18px]">arrow_back</span>
            </button>
          </motion.div>
        )}
      </div>

      {/* Smooth Settle Progress Strip at Bottom Edge */}
      {typeof settleDurationMs === 'number' && settleDurationMs > 0 && !paused && !reducedMotion && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 inset-x-0 h-1 bg-light-surface-container-high/70 overflow-hidden"
        >
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: settleDurationMs / 1000, ease: 'linear' }}
            className="h-full w-full origin-right"
            style={{
              background:
                'linear-gradient(90deg, #0F5C6E 0%, #136F4A 45%, #D97706 78%, #C86442 100%)',
            }}
          />
        </div>
      )}
    </motion.section>
  );
};
