import React, { useEffect, useRef, useState } from 'react';

interface LiveAnimatedNumberProps {
  value: number;
  durationMs?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  localeFormat?: boolean;
  className?: string;
}

/**
 * Smoothly interpolates numeric values whenever live real-time data changes,
 * accompanied by a subtle pop and highlight pulse after initial mount.
 */
export const LiveAnimatedNumber: React.FC<LiveAnimatedNumberProps> = ({
  value,
  durationMs = 520,
  decimals = 0,
  prefix = '',
  suffix = '',
  localeFormat = false,
  className = '',
}) => {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState<number>(safeTarget);
  const [flashKey, setFlashKey] = useState<number>(0);

  const mountedRef = useRef(false);
  const currentDisplayedRef = useRef<number>(safeTarget);
  const prevTargetRef = useRef<number>(safeTarget);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      currentDisplayedRef.current = safeTarget;
      prevTargetRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    if (prevTargetRef.current === safeTarget) return;
    prevTargetRef.current = safeTarget;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      currentDisplayedRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    setFlashKey((k) => k + 1);

    const startValue = currentDisplayedRef.current;
    const diff = safeTarget - startValue;
    const startTime = performance.now();

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = startValue + diff * eased;
      currentDisplayedRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        currentDisplayedRef.current = safeTarget;
        setDisplayValue(safeTarget);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [safeTarget, durationMs]);

  const rounded =
    decimals > 0
      ? Number(displayValue.toFixed(decimals))
      : Math.round(displayValue);

  const formatted = localeFormat
    ? rounded.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : decimals > 0
    ? rounded.toFixed(decimals)
    : String(rounded);

  return (
    <span
      key={flashKey}
      className={`tabular-nums inline-flex items-baseline ${
        flashKey > 0 ? 'animate-live-number-pop' : ''
      } ${className}`}
    >
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

interface LiveUpdatePulseProps {
  watch: string | number | boolean | null | undefined;
  children: React.ReactNode;
  className?: string;
  as?: 'div' | 'span';
}

/**
 * Wraps a card, badge, or row value so that whenever the watched live value
 * changes via real-time sync after initial mount, it plays a subtle highlight pulse.
 */
export const LiveUpdatePulse: React.FC<LiveUpdatePulseProps> = ({
  watch,
  children,
  className = '',
  as = 'div',
}) => {
  const mountedRef = useRef(false);
  const prevWatchRef = useRef(watch);
  const [pulseKey, setPulseKey] = useState(0);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      prevWatchRef.current = watch;
      return;
    }
    if (prevWatchRef.current !== watch) {
      prevWatchRef.current = watch;
      setPulseKey((k) => k + 1);
    }
  }, [watch]);

  const Component = as;

  return (
    <Component
      key={pulseKey > 0 ? `pulse-${pulseKey}` : 'init'}
      className={`${pulseKey > 0 ? 'animate-live-update' : ''} ${className}`}
    >
      {children}
    </Component>
  );
};
