import { useEffect } from 'react';
import {
  createMotherSyncState,
  getMotherSyncConfig,
  MOTHER_SYNC_STORAGE_KEY,
  syncOnce,
  type MotherSyncState,
} from '../lib/motherSync';

/**
 * Live-activation trigger for mother-platform (data-azm / قواعد عزم) sync.
 *
 * On admin student-screen load, fetch mother events since the last applied
 * seq and apply them to the local read-only light copy (persisted in
 * localStorage so catch-up survives reloads). Guarded: when the sync-events
 * endpoint (VITE_MOTHER_SYNC_EVENTS_URL, or the legacy fallback derived from
 * VITE_MOTHER_PLATFORM_URL) or VITE_MOTHER_SYNC_KEY is unset this is a no-op,
 * and any fetch/apply error is swallowed (console warning only) so the app
 * and its existing login/flows are never broken by the mother being down.
 *
 * Note: the Supabase light-copy tables (mother_people etc.) are writable
 * only by a server-side sync writer (service_role; see
 * supabase/migrations/20261231000000_mother_sync_light_copy.sql) — the
 * browser never writes them. This hook keeps the client-side copy current.
 */

const STORAGE_KEY = MOTHER_SYNC_STORAGE_KEY;
let startedThisSession = false;

function loadState(): MotherSyncState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createMotherSyncState();
    const parsed = JSON.parse(raw) as Partial<MotherSyncState>;
    return {
      people: parsed.people ?? {},
      assignments: parsed.assignments ?? {},
      complexes: parsed.complexes ?? {},
      mosques: parsed.mosques ?? {},
      lastAppliedSeq:
        typeof parsed.lastAppliedSeq === 'number' ? parsed.lastAppliedSeq : 0,
    };
  } catch {
    return createMotherSyncState();
  }
}

export function useMotherSyncOnMount(): void {
  useEffect(() => {
    if (startedThisSession) return;
    const config = getMotherSyncConfig();
    if (!config.syncEventsUrl || !config.syncKey) return; // not configured: no-op
    startedThisSession = true;
    let cancelled = false;
    (async () => {
      try {
        const next = await syncOnce(loadState(), { config });
        if (cancelled) return;
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Storage full/blocked: keep the in-memory result, never break UI.
        }
      } catch (error) {
        // Mother unreachable/misconfigured: existing flows continue untouched.
        console.warn('[mother-sync] catch-up skipped:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}
