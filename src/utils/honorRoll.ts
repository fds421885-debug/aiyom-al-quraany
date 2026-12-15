import { parseJuzCount } from '../data/sahabaNames';
import { MosqueRecord, UserProfile } from '../types';

export interface HonorRollEntry {
  rank: number;
  student: UserProfile;
  mosqueName: string;
  halqaName: string;
  recitationSeconds: number | null;
  examSeconds: number | null;
  examScore: number;
  recitationSpeedScore: number;
  examSpeedScore: number;
  finalPercentage: number;
}

export function resolveStudentHonorPages(student: UserProfile): number {
  if (typeof student.planPagesCount === 'number' && student.planPagesCount > 0) {
    return student.planPagesCount;
  }
  const j = parseJuzCount(student.track);
  if (j > 0) return j * 20;
  return 20;
}

export function resolveRecitationSeconds(student: UserProfile): number | null {
  if (
    typeof student.recitationDurationSeconds === 'number' &&
    Number.isFinite(student.recitationDurationSeconds) &&
    student.recitationDurationSeconds > 0
  ) {
    return Math.round(student.recitationDurationSeconds);
  }

  if (student.recitationStartedAt && student.recitationEndedAt) {
    const startMs = new Date(student.recitationStartedAt).getTime();
    const endMs = new Date(student.recitationEndedAt).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      return Math.max(1, Math.round((endMs - startMs) / 1000));
    }
  }

  const tel = student.recitationTelemetry;
  if (tel) {
    if (typeof tel.totalDurationSeconds === 'number' && tel.totalDurationSeconds > 0) {
      return Math.round(tel.totalDurationSeconds);
    }
    if (Array.isArray(tel.sessions) && tel.sessions.length > 0) {
      const summed = tel.sessions.reduce(
        (acc, sess) => acc + Math.max(0, Number(sess.durationSeconds) || 0),
        0
      );
      if (summed > 0) return Math.round(summed);
    }
  }

  return null;
}

export function resolveExamSeconds(student: UserProfile): number | null {
  if (
    typeof student.examDurationSeconds === 'number' &&
    Number.isFinite(student.examDurationSeconds) &&
    student.examDurationSeconds > 0
  ) {
    return Math.round(student.examDurationSeconds);
  }

  if (student.examStartedAt && student.examEndedAt) {
    const startMs = new Date(student.examStartedAt).getTime();
    const endMs = new Date(student.examEndedAt).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      return Math.max(1, Math.round((endMs - startMs) / 1000));
    }
  }

  return null;
}

export function formatMinutesSecondsArabic(totalSeconds: number | null | undefined): string {
  if (typeof totalSeconds !== 'number' || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '—';
  }
  const safe = Math.round(totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) {
    return `${secs} ث`;
  }
  return `${mins} د ${String(secs).padStart(2, '0')} ث`;
}

export function formatMinutesSecondsClock(totalSeconds: number | null | undefined): string {
  if (typeof totalSeconds !== 'number' || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '—';
  }
  const safe = Math.round(totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeHonorRoll(
  users: UserProfile[],
  mosques: MosqueRecord[] = []
): HonorRollEntry[] {
  const mosqueById = new Map(mosques.map((m) => [m.id, m.branchName || m.name]));

  // Strict rule: any student without an actual graded exam score is NOT ranked!
  const eligible = users.filter(
    (u) =>
      u.role === 'student' &&
      u.isActive !== false &&
      u.hasTested === true &&
      typeof u.examScore === 'number' &&
      Number.isFinite(u.examScore)
  );

  if (eligible.length === 0) return [];

  const metrics = eligible.map((student) => {
    const pages = Math.max(1, resolveStudentHonorPages(student));
    const recSec = resolveRecitationSeconds(student);
    const examSec = resolveExamSeconds(student);
    const examScore = Math.max(0, Math.min(100, Number(student.examScore)));
    const recPace = recSec !== null ? recSec / pages : null;
    const examPace = examSec !== null ? examSec / pages : null;
    return {
      student,
      pages,
      recSec,
      examSec,
      examScore,
      recPace,
      examPace,
    };
  });

  const recPaces = metrics.map((m) => m.recPace).filter((p): p is number => p !== null && p > 0);
  const examPaces = metrics.map((m) => m.examPace).filter((p): p is number => p !== null && p > 0);

  const fastestRecPace = recPaces.length > 0 ? Math.min(...recPaces) : null;
  const fastestExamPace = examPaces.length > 0 ? Math.min(...examPaces) : null;

  const rawEntries = metrics.map((m) => {
    const recSpeedScore =
      m.recPace !== null && fastestRecPace !== null && m.recPace > 0
        ? Math.max(35, Math.min(100, (fastestRecPace / m.recPace) * 100))
        : 70;

    const examSpeedScore =
      m.examPace !== null && fastestExamPace !== null && m.examPace > 0
        ? Math.max(35, Math.min(100, (fastestExamPace / m.examPace) * 100))
        : 70;

    // Composite Final Percentage: 60% Exam Score + 20% Sheikh Recitation Speed + 20% Committee Exam Speed
    const finalPercentage = Math.round(
      Math.max(0, Math.min(100, m.examScore * 0.6 + recSpeedScore * 0.2 + examSpeedScore * 0.2)) * 10
    ) / 10;

    const halqaLabel = m.student.temporaryHalqaName
      ? `حلقة ${m.student.temporaryHalqaName}`
      : m.student.halqaName || '—';

    return {
      rank: 0,
      student: m.student,
      mosqueName: (m.student.mosqueId && mosqueById.get(m.student.mosqueId)) || '—',
      halqaName: halqaLabel,
      recitationSeconds: m.recSec,
      examSeconds: m.examSec,
      examScore: Math.round(m.examScore * 10) / 10,
      recitationSpeedScore: Math.round(recSpeedScore * 10) / 10,
      examSpeedScore: Math.round(examSpeedScore * 10) / 10,
      finalPercentage,
    };
  });

  rawEntries.sort((a, b) => {
    if (b.finalPercentage !== a.finalPercentage) return b.finalPercentage - a.finalPercentage;
    if (b.examScore !== a.examScore) return b.examScore - a.examScore;
    const totalA = (a.recitationSeconds ?? 999999) + (a.examSeconds ?? 999999);
    const totalB = (b.recitationSeconds ?? 999999) + (b.examSeconds ?? 999999);
    if (totalA !== totalB) return totalA - totalB;
    return a.student.name.localeCompare(b.student.name, 'ar');
  });

  return rawEntries.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}
