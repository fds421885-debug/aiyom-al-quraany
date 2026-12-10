import { QuranCommitteeRecord } from '../types';

export const COMMITTEE_IDLE_ALERT_MS = 2 * 60 * 1000;

export interface CommitteeIdleBaselineEntry {
  idleSinceMs: number;
  sawActiveOrEmpty: boolean;
  lastActivityKey: string;
}

export interface CommitteeIdleEvaluation {
  isClosed: boolean;
  isActivelyWorking: boolean;
  isIdleWaiting: boolean;
  idleSinceMs: number;
  elapsedIdleMs: number;
  remainingToAlertMs: number;
  isOverTwoMinutes: boolean;
}

export function buildCommitteeActivityKey(comm: QuranCommitteeRecord): string {
  return [
    comm.lastActivityAt || '',
    comm.liveSession?.finishedAt || '',
    comm.liveSession?.startedAt || '',
    String(comm.testedCount || 0),
    comm.status || '',
  ].join('|');
}

/**
 * Evaluates whether a committee has been continuously stopped/idle WITH a waiting queue
 * for at least 2 full minutes (120,000 ms).
 *
 * Guarantees that transitioning from active testing or an empty queue into idle/stopped
 * ALWAYS resets the 2-minute countdown to `nowMs`, preventing instant 0-second alerts caused
 * by stale `lastActivityAt`/`createdAt` timestamps or cross-device clock skew.
 */
export function evaluateCommitteeIdleState(
  comm: QuranCommitteeRecord,
  hasWaitingQueue: boolean,
  nowMs: number,
  trackerMap: Map<string, CommitteeIdleBaselineEntry>
): CommitteeIdleEvaluation {
  const isClosed = comm.status === 'متوقفة' || comm.supervisorDecision === 'closed';
  const isActivelyWorking =
    Boolean(comm.currentlyRecitingStudentId) || comm.status === 'تسميع جارٍ';
  const activityKey = buildCommitteeActivityKey(comm);
  const prev = trackerMap.get(comm.id);

  if (isClosed || isActivelyWorking || !hasWaitingQueue) {
    trackerMap.set(comm.id, {
      idleSinceMs: 0,
      sawActiveOrEmpty: true,
      lastActivityKey: activityKey,
    });
    return {
      isClosed,
      isActivelyWorking,
      isIdleWaiting: false,
      idleSinceMs: 0,
      elapsedIdleMs: 0,
      remainingToAlertMs: COMMITTEE_IDLE_ALERT_MS,
      isOverTwoMinutes: false,
    };
  }

  let idleSinceMs: number;
  if (!prev) {
    // First observation on mount/load: seed from lastActivityAt / finishedAt / createdAt
    const candidateIso =
      comm.lastActivityAt || comm.liveSession?.finishedAt || comm.createdAt;
    const parsedMs = candidateIso ? new Date(candidateIso).getTime() : nowMs;
    idleSinceMs = Number.isFinite(parsedMs) ? Math.min(parsedMs, nowMs) : nowMs;
  } else if (prev.sawActiveOrEmpty || prev.lastActivityKey !== activityKey) {
    // Just stopped/became idle with waiting students, or activity timestamp updated:
    // strictly start a fresh 2-minute countdown from right now.
    idleSinceMs = nowMs;
  } else {
    idleSinceMs = prev.idleSinceMs;
  }

  trackerMap.set(comm.id, {
    idleSinceMs,
    sawActiveOrEmpty: false,
    lastActivityKey: activityKey,
  });

  const elapsedIdleMs = Math.max(0, nowMs - idleSinceMs);
  const remainingToAlertMs = Math.max(0, COMMITTEE_IDLE_ALERT_MS - elapsedIdleMs);

  return {
    isClosed,
    isActivelyWorking,
    isIdleWaiting: true,
    idleSinceMs,
    elapsedIdleMs,
    remainingToAlertMs,
    isOverTwoMinutes: elapsedIdleMs >= COMMITTEE_IDLE_ALERT_MS,
  };
}
