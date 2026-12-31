import { useCallback, useEffect, useState } from 'react';

/**
 * Tab/screen state synced to a URL query param (e.g. ?tab=students,
 * ?section=teachers, ?mosqueTab=admin) so that:
 *  - location.href always captures the EXACT current screen, and is
 *    used as returnUrl for القاعدة الأساسية register/edit/disable
 *    links, and
 *  - returning to that URL restores the exact tab on load.
 * Writes use history.replaceState (no history spam, other params and
 * the hash are preserved); popstate restores the tab too.
 */

export function readUrlParam<T extends string>(
  param: string,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof window === 'undefined') return fallback;
  const value = new URLSearchParams(window.location.search).get(param);
  return value && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function writeUrlParam(param: string, value: string | null): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (value === null || value === '') url.searchParams.delete(param);
  else url.searchParams.set(param, value);
  window.history.replaceState(window.history.state, document.title, url.toString());
}

export function useUrlTabState<T extends string>(
  param: string,
  fallback: T,
  allowed: readonly T[],
  options: { enabled?: boolean } = {},
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const enabled = options.enabled ?? true;
  const [value, setValue] = useState<T>(() => readUrlParam(param, allowed, fallback));

  // Keep the URL in step with the screen (also covers programmatic
  // setActiveTab(...) calls elsewhere in the component).
  useEffect(() => {
    if (!enabled) return;
    const current = new URLSearchParams(window.location.search).get(param);
    if (current !== value) writeUrlParam(param, value);
  }, [enabled, param, value]);

  // Restore on back/forward navigation.
  useEffect(() => {
    if (!enabled) return;
    const onPopState = () => setValue(readUrlParam(param, allowed, fallback));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // allowed is a stable literal list at each call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, param, fallback]);

  const set = useCallback<React.Dispatch<React.SetStateAction<T>>>(
    (next) => {
      setValue((prev) => {
        const resolved =
          typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        return (allowed as readonly string[]).includes(resolved) ? resolved : prev;
      });
    },
    // allowed is a stable literal list at each call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return [value, set];
}
