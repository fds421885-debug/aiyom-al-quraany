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
  fullBleed?: boolean;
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
  fullBleed = true,
}) => {
  const reducedMotion = useReducedMotion();
  const welcomePhrase = formatWelcomeComplexPhrase(complexName);

  return (
    <motion.section
      key={playKey}
      initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, scale: 1.03, y: -12 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className={`relative w-full flex-1 flex flex-col items-center justify-center bg-light-surface-container-lowest overflow-x-clip overflow-y-visible text-center px-5 py-12 sm:px-12 sm:py-16 ${
        fullBleed
          ? 'min-h-full rounded-none border-0'
          : 'min-h-[70dvh] rounded-lg border border-light-outline-variant/80 shadow-sm'
      }`}
    >
      {/* Full-Viewport Luminous Multi-Color Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 14% 18%, rgba(216, 243, 230, 0.92) 0%, transparent 48%), radial-gradient(circle at 86% 20%, rgba(219, 245, 255, 0.92) 0%, transparent 48%), radial-gradient(circle at 50% 88%, rgba(254, 243, 199, 0.9) 0%, transparent 55%), radial-gradient(circle at 88% 82%, rgba(255, 219, 208, 0.65) 0%, transparent 44%), radial-gradient(circle at 12% 82%, rgba(224, 242, 254, 0.72) 0%, transparent 44%)',
        }}
      />

      {/* Ambient expanding glow halo */}
      <motion.div
        aria-hidden="true"
        initial={reducedMotion ? false : { opacity: 0, scale: 0.65 }}
        animate={{ opacity: 0.95, scale: 1 }}
        transition={{ duration: 1.25, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute w-[min(92vw,760px)] aspect-square rounded-full"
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
        className="pointer-events-none absolute top-5 right-5 sm:top-8 sm:right-10 w-20 h-20 sm:w-32 sm:h-32 text-[#0F5C6E]"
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
        className="pointer-events-none absolute bottom-5 left-5 sm:bottom-8 sm:left-10 w-20 h-20 sm:w-32 sm:h-32 text-[#C86442]"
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

      {/* Main Centered Welcome Content (Generous overflow-visible & line-height so Arabic glyphs never clip) */}
      <div className="relative z-10 max-w-6xl w-full flex flex-col items-center gap-4 sm:gap-6 overflow-visible">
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
            className="w-28 h-28 sm:w-36 sm:h-36 rounded-full p-1.5 flex items-center justify-center shadow-sm"
            style={{
              background:
                'conic-gradient(from 45deg, #0F5C6E, #136F4A, #D97706, #C86442, #0F5C6E)',
            }}
          >
            <div className="w-full h-full rounded-full bg-light-surface-container-lowest flex items-center justify-center">
              <BrandLogo size={72} />
            </div>
          </motion.div>
        </motion.div>

        {/* Ornamental Tri-Color Divider */}
        <motion.div
          aria-hidden="true"
          initial={reducedMotion ? false : { opacity: 0, scaleX: 0 }}
          animate={{ opacity: 1, scaleX: 1 }}
          transition={{ duration: 0.7, delay: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="h-1 w-48 sm:w-72 rounded-full origin-center"
          style={{
            background:
              'linear-gradient(90deg, rgba(15,92,110,0.15) 0%, #0F5C6E 25%, #136F4A 50%, #D97706 75%, rgba(200,100,66,0.15) 100%)',
          }}
        />

        {/* Hero Complex Name Greeting (Generous vertical padding + line-height 1.7 prevents bg-clip-text glyph slicing) */}
        <motion.h2
          initial={reducedMotion ? false : { opacity: 0, y: 24, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.72, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="w-full font-display font-bold leading-[1.7] text-balance py-3 sm:py-4 px-4 sm:px-8 overflow-visible bg-gradient-to-l from-[#004352] via-[#136F4A] to-[#B45309] bg-clip-text text-transparent"
          style={{ fontSize: 'clamp(1.75rem, 4.3vw, 3.85rem)' }}
        >
          {welcomePhrase}
        </motion.h2>

        {/* Warm Ahlan Wa Sahlan Line */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 20, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.72, ease: [0.16, 1, 0.3, 1] }}
          className="w-full flex items-center justify-center gap-3 sm:gap-5 px-4 overflow-visible"
        >
          <span
            aria-hidden="true"
            className="hidden sm:inline-block h-0.5 w-14 rounded-full bg-gradient-to-l from-[#D97706] to-transparent"
          />
          <p
            className="font-headline font-bold leading-[1.7] py-2 sm:py-3 px-4 sm:px-6 overflow-visible bg-gradient-to-r from-[#0F5C6E] via-[#C86442] to-[#D97706] bg-clip-text text-transparent"
            style={{ fontSize: 'clamp(1.5rem, 3.4vw, 3rem)' }}
          >
            أهلاً وسهلاً
          </p>
          <span
            aria-hidden="true"
            className="hidden sm:inline-block h-0.5 w-14 rounded-full bg-gradient-to-r from-[#D97706] to-transparent"
          />
        </motion.div>

        {/* Calm Settled Subtext */}
        {subtitle && (
          <motion.p
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.96, ease: [0.16, 1, 0.3, 1] }}
            className="font-body text-body-lg sm:text-headline-sm text-light-on-surface-variant max-w-3xl leading-[1.85] py-1 px-4"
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
      {typeof settleDurationMs === 'number' && settleDurationMs > 0 && !reducedMotion && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 inset-x-0 h-1.5 bg-light-surface-container-high/70 overflow-hidden"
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
