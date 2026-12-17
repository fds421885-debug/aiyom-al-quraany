import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { getJuzForPage, normalizeQuranHeading } from '../data/madinahMushafData';
import { parseTrackUnits } from '../data/sahabaNames';
import {
  finalizeCommitteeExamResult,
  getSavedPassingPercentage,
  markStudentCommitteeTransfer,
  updateCommitteeLiveSession,
} from '../services/platformService';
import {
  buildSixQuestionSuggestions,
  computeAdaptiveLength,
  fetchJuzUthmani,
  fetchPageUthmani,
  QuranQuestionSuggestion,
} from '../services/quranService';
import {
  CommitteeLiveSession,
  EvaluationCriterionRecord,
  EvaluatorScoreEntry,
  LiveExamUnitResult,
  MosqueRecord,
  QuestionEvaluation,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { getUserMosqueIds, userBelongsToMosque } from '../utils/mosqueHelpers';

interface EduCoordCommitteeProps {
  complexId: string;
  currentUser: UserProfile;
  committee: QuranCommitteeRecord | null;
  mosques: MosqueRecord[];
  allUsers: UserProfile[];
  criteria: EvaluationCriterionRecord[];
  schedule: QuranDayScheduleRecord | null;
  nowMs: number;
  readOnlyArchive?: boolean;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const DEFAULT_CRITERIA: EvaluationCriterionRecord[] = [
  { id: 'def-tajweed', complexId: '', name: 'التجويد', mode: 'numbers', maxValue: 10, sortOrder: 1, createdAt: '' },
  { id: 'def-hifz', complexId: '', name: 'الحفظ والإتقان', mode: 'numbers', maxValue: 10, sortOrder: 2, createdAt: '' },
  { id: 'def-voice', complexId: '', name: 'الصوت والأداء', mode: 'numbers', maxValue: 10, sortOrder: 3, createdAt: '' },
  { id: 'def-waqf', complexId: '', name: 'الوقف والابتداء', mode: 'numbers', maxValue: 5, sortOrder: 4, createdAt: '' },
];

function formatDurationClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function normalizeCommitteeName(val?: string | null): string {
  return (val || '')
    .trim()
    .replace(/^لجنة\s+/u, '')
    .replace(/^لجنه\s+/u, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export const EduCoordCommittee: React.FC<EduCoordCommitteeProps> = ({
  complexId,
  currentUser,
  committee,
  mosques,
  allUsers,
  criteria,
  schedule,
  nowMs,
  readOnlyArchive = false,
  onRefresh,
  onShowToast,
}) => {
  const activeCriteria = criteria.length > 0 ? criteria : DEFAULT_CRITERIA;
  const passingPct = getSavedPassingPercentage(complexId, schedule?.passingPercentage);

  const userById = useMemo(() => new Map(allUsers.map((u) => [u.id, u])), [allUsers]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);

  const members = useMemo(() => {
    if (!committee) return [];
    const ids = new Set<string>(committee.memberIds || []);
    if (committee.leadTeacherId) ids.add(committee.leadTeacherId);
    for (const u of allUsers) {
      if (u.quranCommitteeId === committee.id && u.role !== 'student') ids.add(u.id);
    }
    return Array.from(ids)
      .map((id) => userById.get(id))
      .filter((u): u is UserProfile => Boolean(u));
  }, [committee, allUsers, userById]);

  const partner = useMemo(
    () => members.find((m) => m.id !== currentUser.id) || null,
    [members, currentUser.id]
  );

  const isSoloApproved = committee?.supervisorDecision === 'continue_solo';
  const isClosed = committee?.supervisorDecision === 'closed';
  const isSuspended =
    Boolean(committee) &&
    !isClosed &&
    !isSoloApproved &&
    (members.length < 2 || committee?.supervisorDecision === 'pending');

  const isSoloMode = isSoloApproved || !partner || members.length < 2;
  const soloOwnMosqueIds = useMemo(() => {
    const set = new Set<string>();
    if (!isSoloMode) return set;
    for (const id of getUserMosqueIds(currentUser)) set.add(id);
    for (const m of members) {
      for (const id of getUserMosqueIds(m)) set.add(id);
    }
    if (committee?.mosqueId) set.add(committee.mosqueId);
    return set;
  }, [isSoloMode, currentUser, members, committee?.mosqueId]);

  const soloOwnHalqaIds = useMemo(() => {
    const set = new Set<string>();
    if (!isSoloMode) return set;
    if (currentUser.halqaId) set.add(currentUser.halqaId);
    for (const m of members) {
      if (m.halqaId) set.add(m.halqaId);
    }
    return set;
  }, [isSoloMode, currentUser.halqaId, members]);

  // Allowed mosque branches for label display
  const allowedBranchIds = useMemo(() => {
    if (!committee) return [];
    const set = new Set<string>(committee.branchMosqueIds || []);
    for (const m of members) {
      for (const id of getUserMosqueIds(m)) set.add(id);
    }
    if (committee.mosqueId && set.size === 0) set.add(committee.mosqueId);
    return Array.from(set);
  }, [committee, members]);

  const allowedBranchNames = useMemo(
    () =>
      allowedBranchIds
        .map((id) => mosqueById.get(id)?.branchName || mosqueById.get(id)?.name || 'فرع')
        .filter(Boolean),
    [allowedBranchIds, mosqueById]
  );

  // All students belonging to this committee (with strict solo mosque/halqa isolation + Safety Net for eligible students)
  const committeeAssignedStudents = useMemo(() => {
    if (!committee) return [];
    const commNorm = normalizeCommitteeName(committee.name);
    return allUsers.filter((u) => {
      if (u.role !== 'student' || u.isActive === false) return false;
      if (u.returnedAt) return false;
      if (u.hasTested && (!u.failedParts || u.failedParts.length === 0)) return false;
      if (u.committeeTransferStatus === 'returning') return false;
      const matchesById = u.quranCommitteeId === committee.id;
      const matchesByNameFallback =
        !u.quranCommitteeId &&
        Boolean(u.assignedCommittee) &&
        normalizeCommitteeName(u.assignedCommittee) === commNorm;
      if (!matchesById && !matchesByNameFallback) return false;
      if (
        isSoloMode &&
        ((u.mosqueId && soloOwnMosqueIds.has(u.mosqueId)) ||
          (u.halqaId && soloOwnHalqaIds.has(u.halqaId)))
      ) {
        return false;
      }
      return true;
    });
  }, [allUsers, committee, isSoloMode, soloOwnMosqueIds, soloOwnHalqaIds]);

  // Students still being transferred by Admins ("جاري نقل الطلاب")
  const incomingTransferringStudents = useMemo(
    () =>
      committeeAssignedStudents.filter(
        (u) => u.committeeTransferStatus === 'transferring'
      ),
    [committeeAssignedStudents]
  );

  // Stumbled students currently being returned by Admins back to their halqa ("جاري النقل")
  const outgoingReturningStudents = useMemo(() => {
    if (!committee) return [];
    const commNorm = normalizeCommitteeName(committee.name);
    return allUsers.filter(
      (u) =>
        u.role === 'student' &&
        !u.returnedAt &&
        (u.quranCommitteeId === committee.id ||
          (!u.quranCommitteeId &&
            Boolean(u.assignedCommittee) &&
            normalizeCommitteeName(u.assignedCommittee) === commNorm)) &&
        u.committeeTransferStatus === 'returning'
    );
  }, [allUsers, committee]);

  const safetyMetaByStudentId = useMemo(() => {
    const activeId =
      committee?.liveSession && !committee.liveSession.finished
        ? committee.liveSession.studentId
        : null;
    const map = new Map<
      string,
      { isSoloConflict: boolean; isStandardReady: boolean; isSafetyRecovered: boolean }
    >();
    for (const u of committeeAssignedStudents) {
      const isSoloConflict = Boolean(
        isSoloMode &&
          ((u.mosqueId && soloOwnMosqueIds.has(u.mosqueId)) ||
            (u.halqaId && soloOwnHalqaIds.has(u.halqaId)))
      );
      const isStandardReady =
        u.committeeTransferStatus === 'arrived' ||
        u.recitationStatus === 'سمّع كاملاً' ||
        (activeId !== null && u.id === activeId);
      const isSafetyRecovered =
        u.committeeTransferStatus !== 'transferring' &&
        (!isStandardReady || !u.quranCommitteeId);
      map.set(u.id, { isSoloConflict, isStandardReady, isSafetyRecovered });
    }
    return map;
  }, [
    committeeAssignedStudents,
    committee?.liveSession,
    isSoloMode,
    soloOwnMosqueIds,
    soloOwnHalqaIds,
  ]);

  // Ready waiting queue (includes Safety Net recovery so NO assigned student is ever hidden)
  const waitingStudents = useMemo(() => {
    const activeId =
      committee?.liveSession && !committee.liveSession.finished
        ? committee.liveSession.studentId
        : null;
    return committeeAssignedStudents
      .filter((u) => u.committeeTransferStatus !== 'transferring')
      .slice()
      .sort((a, b) => {
        if (activeId && a.id === activeId) return -1;
        if (activeId && b.id === activeId) return 1;
        const safetyA = safetyMetaByStudentId.get(a.id)?.isSafetyRecovered ? 1 : 0;
        const safetyB = safetyMetaByStudentId.get(b.id)?.isSafetyRecovered ? 1 : 0;
        if (safetyA !== safetyB) return safetyA - safetyB;
        return a.name.localeCompare(b.name, 'ar');
      });
  }, [committeeAssignedStudents, committee?.liveSession, safetyMetaByStudentId]);

  const safetyRecoveredCount = useMemo(
    () =>
      waitingStudents.filter((u) => safetyMetaByStudentId.get(u.id)?.isSafetyRecovered).length,
    [waitingStudents, safetyMetaByStudentId]
  );

  const session: CommitteeLiveSession | null = committee?.liveSession || null;
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<QuranQuestionSuggestion[]>([]);
  const [loadingQuran, setLoadingQuran] = useState(false);
  const [localScores, setLocalScores] = useState<Record<string, number>>({});
  const [revealCount, setRevealCount] = useState(0);
  const lastTapRef = useRef<{ idx: number; ts: number }>({ idx: -1, ts: 0 });

  // Remaining time until end of Quran Day (default 1h 45m if schedule not set)
  const remainingSeconds = useMemo(() => {
    if (schedule?.endsAt) {
      const endMs = new Date(schedule.endsAt).getTime();
      if (Number.isFinite(endMs)) {
        return Math.max(0, Math.floor((endMs - nowMs) / 1000));
      }
    }
    return 105 * 60;
  }, [schedule?.endsAt, nowMs]);

  const avgStudentSeconds = committee?.avgExamSeconds || 510;

  const studentRemainingQuestions = useMemo(() => {
    if (!session) return 4;
    const remUnits = Math.max(1, session.units.length - session.unitIndex);
    if (session.mode === 'pages' || session.startedSolo) return remUnits;
    return remUnits * 2 - (session.questionInUnit === 2 ? 1 : 0);
  }, [session]);

  const adaptiveInfo = useMemo(
    () =>
      computeAdaptiveLength({
        remainingSeconds,
        waitingStudentsCount: Math.max(
          0,
          waitingStudents.filter((s) => s.id !== session?.studentId).length
        ),
        avgStudentSeconds,
        studentRemainingQuestions,
      }),
    [remainingSeconds, waitingStudents, session?.studentId, avgStudentSeconds, studentRemainingQuestions]
  );

  // Initialize default scores when moving to a new question
  const currentStepKey = session
    ? `${session.studentId}-${session.unitIndex}-${session.questionInUnit}`
    : '';

  useEffect(() => {
    if (!session) return;
    const saved = session.scoresByEvaluator?.[currentUser.id];
    const next: Record<string, number> = {};
    for (const c of activeCriteria) {
      next[c.id] =
        saved && typeof saved[c.id] === 'number'
          ? saved[c.id]
          : Math.max(0, Math.round(c.maxValue * 0.85));
    }
    setLocalScores(next);
  }, [currentStepKey, currentUser.id, activeCriteria.length]);

  // Load 6 Uthmani Quran suggestions for the active Juz or Page
  const activeUnit = session && !session.finished ? session.units[session.unitIndex] : null;

  useEffect(() => {
    if (!activeUnit || !session) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    setLoadingQuran(true);
    const loader =
      session.mode === 'pages' && activeUnit.pageNumber
        ? fetchPageUthmani(activeUnit.pageNumber)
        : fetchJuzUthmani(activeUnit.juzNumber);

    loader.then((ayahs) => {
      if (cancelled) return;
      const list = buildSixQuestionSuggestions(
        ayahs,
        session.usedSuggestionKeys || [],
        session.questionInUnit === 2 ? 2 : 0
      );
      setSuggestions(list);
      setLoadingQuran(false);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeUnit?.key,
    session?.mode,
    session?.questionInUnit,
    (session?.usedSuggestionKeys || []).length,
  ]);

  // Sequential animated reveal for finished unit badges + final stamp
  useEffect(() => {
    if (!session?.finished) {
      setRevealCount(0);
      return;
    }
    const total = session.unitResults.length + 1;
    setRevealCount(0);
    let step = 0;
    const timer = window.setInterval(() => {
      step += 1;
      setRevealCount(step);
      if (step >= total) window.clearInterval(timer);
    }, 340);
    return () => window.clearInterval(timer);
  }, [session?.finished, session?.studentId, session?.unitResults.length]);

  const requiredEvaluatorIds = useMemo(() => {
    if (session?.startedSolo) {
      return [session.activeAskerId || session.joinedIds[0] || currentUser.id];
    }
    if (isSoloApproved || !partner) return [currentUser.id];
    return [currentUser.id, partner.id];
  }, [session?.startedSolo, session?.activeAskerId, session?.joinedIds, isSoloApproved, partner, currentUser.id]);

  const partnerJoinedMidExam = Boolean(session && !session.finished && session.startedSolo && partner);
  const isObservingPartnerMidSolo = Boolean(
    partnerJoinedMidExam &&
      session &&
      !session.joinedIds.includes(currentUser.id) &&
      session.activeAskerId !== currentUser.id
  );

  const hasJoined = session ? session.joinedIds.includes(currentUser.id) : false;
  const bothJoined = session
    ? requiredEvaluatorIds.every((id) => session.joinedIds.includes(id))
    : false;
  const isActiveAsker = session
    ? session.startedSolo
      ? session.activeAskerId === currentUser.id ||
        session.joinedIds.includes(currentUser.id) && !isObservingPartnerMidSolo
      : isSoloApproved || session.activeAskerId === currentUser.id
    : false;
  const iConfirmed = session ? session.confirmedIds.includes(currentUser.id) : false;

  const currentMaxSum = activeCriteria.reduce((acc, c) => acc + c.maxValue, 0);
  const currentLocalSum = activeCriteria.reduce(
    (acc, c) => acc + Math.max(0, Math.min(c.maxValue, Number(localScores[c.id]) || 0)),
    0
  );
  const minPassScoreNow = Math.ceil((currentMaxSum * passingPct) / 100);

  const pickFirstAskerForStudent = (student: UserProfile): UserProfile => {
    // Rule: First question is ALWAYS asked by the student's own branch coordinator!
    if (student.mosqueId) {
      const sameBranch = members.find((m) => userBelongsToMosque(m, student.mosqueId!));
      if (sameBranch) return sameBranch;
    }
    return currentUser;
  };

  const handleStartOrJoinExam = async (student: UserProfile) => {
    if (!committee) return;
    if (readOnlyArchive) {
      onShowToast({
        type: 'warning',
        text: 'وضع استعراض الأرشيف للقراءة فقط — لا يمكن تعديل الاختبارات المؤرشفة.',
      });
      return;
    }
    if (
      isSoloMode &&
      ((student.mosqueId && soloOwnMosqueIds.has(student.mosqueId)) ||
        (student.halqaId && soloOwnHalqaIds.has(student.halqaId)))
    ) {
      onShowToast({
        type: 'error',
        text: 'في النظام الفردي ممنوع اختبار طالب من مسجدك أو حلقتك.',
      });
      return;
    }

    // Joining an existing paired session opened by the partner
    if (session && !session.finished && session.studentId === student.id) {
      if (session.startedSolo || session.joinedIds.includes(currentUser.id)) return;
      const updated: CommitteeLiveSession = {
        ...session,
        joinedIds: Array.from(new Set([...session.joinedIds, currentUser.id])),
      };
      setBusy(true);
      const res = await updateCommitteeLiveSession(committee.id, updated, {
        status: 'تسميع جارٍ',
        currentlyRecitingStudentId: student.id,
        currentAskerName: updated.activeAskerName,
      });
      setBusy(false);
      if (res.error) onShowToast({ type: 'error', text: res.error });
      else await onRefresh();
      return;
    }

    // Prevent entering another student while partner is already in a session
    if (session && !session.finished && session.studentId !== student.id) {
      onShowToast({
        type: 'warning',
        text: `لا يمكن دخول طالب آخر قبل إنهاء اختبار «${session.studentName}».`,
      });
      return;
    }

    // If student has failedParts from a prior attempt, only re-test those failed parts!
    const rawPlan =
      student.failedParts && student.failedParts.length > 0
        ? {
            mode: student.planMode || ('juz' as const),
            units: student.failedParts.map((label, idx) => {
              const pageMatch = label.match(/(?:ص|صفحة)\s*(\d+)/);
              const numMatch = label.match(/(\d+)/);
              const n = pageMatch
                ? Number(pageMatch[1])
                : numMatch
                ? Number(numMatch[1])
                : idx + 1;
              return /وجه|ص\s*\d+|صفحة/.test(label)
                ? {
                    key: `retry-p-${n}-${idx}`,
                    label: normalizeQuranHeading(label),
                    juzNumber: getJuzForPage(n),
                    pageNumber: Math.max(1, Math.min(604, n)),
                  }
                : {
                    key: `retry-j-${n}-${idx}`,
                    label: normalizeQuranHeading(label),
                    juzNumber: Math.max(1, Math.min(30, n)),
                  };
            }),
          }
        : parseTrackUnits(student.track, student.planMode, {
            planStartSurah: student.planStartSurah,
            planEndSurah: student.planEndSurah,
            planStartPage: student.planStartPage,
            planEndPage: student.planEndPage,
            planPagesCount: student.planPagesCount,
          });

    const soloAtStart = isSoloMode;
    const planUnits = rawPlan.units;

    const firstAsker = soloAtStart ? currentUser : pickFirstAskerForStudent(student);
    const stuMosque = student.mosqueId ? mosqueById.get(student.mosqueId) : undefined;

    const newSession: CommitteeLiveSession = {
      studentId: student.id,
      studentName: student.name,
      studentMosqueId: student.mosqueId,
      studentMosqueName: stuMosque?.branchName || stuMosque?.name || '',
      joinedIds: [currentUser.id],
      mode: rawPlan.mode,
      units: planUnits,
      unitIndex: 0,
      questionInUnit: 1,
      activeAskerId: firstAsker.id,
      activeAskerName: firstAsker.name,
      usedSuggestionKeys: [],
      selectedPassage: null,
      errorWordIndices: [],
      confirmedIds: [],
      scoresByEvaluator: {},
      currentUnitEarned: 0,
      currentUnitMax: 0,
      currentUnitMistakes: 0,
      unitResults: [],
      recordedQuestions: [],
      recordedMistakes: [],
      recordedEvaluations: [],
      startedAt: new Date().toISOString(),
      finished: false,
      startedSolo: soloAtStart,
    };

    setBusy(true);
    if (student.committeeTransferStatus === 'transferring') {
      await markStudentCommitteeTransfer(student.id, 'arrived');
    }
    const res = await updateCommitteeLiveSession(committee.id, newSession, {
      currentlyRecitingStudentId: student.id,
      currentAskerName: firstAsker.name,
      currentQuestion: `${planUnits[0]?.label || ''} — بانتظار اختيار السؤال`,
      status: soloAtStart ? 'تسميع جارٍ' : 'نشطة',
      examStartedAt: newSession.startedAt,
    });
    setBusy(false);
    if (res.error) onShowToast({ type: 'error', text: res.error });
    else await onRefresh();
  };

  const handleSwitchMode = async (newMode: 'juz' | 'pages') => {
    if (readOnlyArchive || !committee || !session || session.finished || isObservingPartnerMidSolo) return;
    const student = userById.get(session.studentId);
    const rawPlan = parseTrackUnits(student?.track, newMode, {
      planStartSurah: student?.planStartSurah,
      planEndSurah: student?.planEndSurah,
      planStartPage: student?.planStartPage,
      planEndPage: student?.planEndPage,
      planPagesCount: student?.planPagesCount,
    });
    const planUnits = rawPlan.units;
    const updated: CommitteeLiveSession = {
      ...session,
      mode: newMode,
      units: planUnits,
      unitIndex: 0,
      questionInUnit: 1,
      selectedPassage: null,
      errorWordIndices: [],
      confirmedIds: [],
      scoresByEvaluator: {},
      usedSuggestionKeys: [],
      unitResults: [],
      currentUnitEarned: 0,
      currentUnitMax: 0,
      currentUnitMistakes: 0,
      startedSolo: Boolean(session.startedSolo),
    };
    setBusy(true);
    await updateCommitteeLiveSession(committee.id, updated);
    setBusy(false);
    await onRefresh();
  };

  const handlePickSuggestion = async (sug: QuranQuestionSuggestion) => {
    if (readOnlyArchive || !committee || !session || !isActiveAsker) return;
    const passage = sug.buildPassage(adaptiveInfo.targetChars);
    const updated: CommitteeLiveSession = {
      ...session,
      selectedPassage: passage,
      errorWordIndices: [],
    };
    setBusy(true);
    await updateCommitteeLiveSession(committee.id, updated, {
      currentQuestion: `${activeUnit?.label || ''} — ${passage.label}`,
      currentAskerName: session.activeAskerName,
      status: 'تسميع جارٍ',
    });
    setBusy(false);
    await onRefresh();
  };

  const handleToggleWordError = async (wIdx: number) => {
    if (readOnlyArchive || !committee || !session || !isActiveAsker || !session.selectedPassage) return;
    const exists = session.errorWordIndices.includes(wIdx);
    const nextErrs = exists
      ? session.errorWordIndices.filter((i) => i !== wIdx)
      : [...session.errorWordIndices, wIdx];
    const updated: CommitteeLiveSession = {
      ...session,
      errorWordIndices: nextErrs,
    };
    await updateCommitteeLiveSession(committee.id, updated);
    await onRefresh();
  };

  const handleWordClickMobile = (wIdx: number) => {
    const now = Date.now();
    if (lastTapRef.current.idx === wIdx && now - lastTapRef.current.ts < 340) {
      lastTapRef.current = { idx: -1, ts: 0 };
      handleToggleWordError(wIdx);
    } else {
      lastTapRef.current = { idx: wIdx, ts: now };
    }
  };

  const handleConfirmQuestion = async () => {
    if (readOnlyArchive || !committee || !session || !activeUnit) return;
    if (!session.selectedPassage) {
      onShowToast({ type: 'error', text: 'يرجى اختيار أحد المقترحات الستة للسؤال أولاً.' });
      return;
    }

    const nextScoresByEval = {
      ...(session.scoresByEvaluator || {}),
      [currentUser.id]: { ...localScores },
    };
    const nextConfirmed = Array.from(new Set([...(session.confirmedIds || []), currentUser.id]));
    const allConfirmed = requiredEvaluatorIds.every((id) => nextConfirmed.includes(id));

    if (!allConfirmed) {
      // Wait for partner coordinator's synchronized confirmation
      setBusy(true);
      await updateCommitteeLiveSession(committee.id, {
        ...session,
        scoresByEvaluator: nextScoresByEval,
        confirmedIds: nextConfirmed,
      });
      setBusy(false);
      await onRefresh();
      return;
    }

    // Required evaluators confirmed (solo or both partners) -> record question & advance!
    const eval1 =
      (session.startedSolo
        ? userById.get(session.activeAskerId || session.joinedIds[0] || '') || currentUser
        : members[0]) || currentUser;
    const eval2 = session.startedSolo
      ? null
      : members.find((m) => m.id !== eval1.id) || null;
    const mapScores = (uid: string): EvaluatorScoreEntry[] =>
      activeCriteria.map((c) => ({
        criterionId: c.id,
        criterionName: c.name,
        mode: c.mode,
        score: Math.max(0, Math.min(c.maxValue, Number(nextScoresByEval[uid]?.[c.id]) || 0)),
        maxValue: c.maxValue,
      }));

    const e1Scores = mapScores(eval1.id);
    const e2Scores = eval2 && nextScoresByEval[eval2.id] ? mapScores(eval2.id) : [];

    const qEarned =
      e1Scores.reduce((a, b) => a + b.score, 0) +
      e2Scores.reduce((a, b) => a + b.score, 0);
    const qMax =
      e1Scores.reduce((a, b) => a + b.maxValue, 0) +
      e2Scores.reduce((a, b) => a + b.maxValue, 0);

    const markedWords = session.errorWordIndices
      .map((i) => session.selectedPassage?.words[i])
      .filter(Boolean)
      .join('، ');
    const mistakeSummary =
      session.errorWordIndices.length > 0
        ? `${session.errorWordIndices.length} أخطاء (${markedWords})`
        : 'بدون أخطاء';

    const qLabel = `${activeUnit.label} • س${session.questionInUnit}: ${session.selectedPassage.label}`;
    const qPreview = session.selectedPassage.words
      .filter((w) => !(w.startsWith('﴿') && w.endsWith('﴾')))
      .slice(0, 10)
      .join(' ');
    const qEval: QuestionEvaluation = {
      questionLabel: qLabel,
      ayahPreview: qPreview ? `﴿${qPreview}...﴾` : undefined,
      evaluator1Id: eval1.id,
      evaluator1Name: eval1.name,
      evaluator1MosqueId: eval1.mosqueId,
      evaluator1Scores: e1Scores,
      evaluator2Id: eval2?.id,
      evaluator2Name: eval2?.name,
      evaluator2MosqueId: eval2?.mosqueId,
      evaluator2Scores: e2Scores,
      note: mistakeSummary,
    };

    const nextUsedKeys = Array.from(
      new Set([...(session.usedSuggestionKeys || []), session.selectedPassage.key])
    );
    const accEarned = session.currentUnitEarned + qEarned;
    const accMax = session.currentUnitMax + qMax;
    const accMistakes = session.currentUnitMistakes + session.errorWordIndices.length;

    const isUnitDone =
      session.mode === 'pages' || Boolean(session.startedSolo) || session.questionInUnit === 2;
    const nextUnitResults: LiveExamUnitResult[] = [...(session.unitResults || [])];

    if (isUnitDone) {
      const pct = accMax > 0 ? Math.round((accEarned / accMax) * 100) : 0;
      nextUnitResults.push({
        unitKey: activeUnit.key,
        unitLabel: activeUnit.label,
        earned: accEarned,
        max: accMax,
        percent: pct,
        passed: pct >= passingPct,
        mistakesCount: accMistakes,
      });
    }

    const nextQuestions = [...(session.recordedQuestions || []), qLabel];
    const nextMistakes = [...(session.recordedMistakes || []), mistakeSummary];
    const nextEvaluations = [...(session.recordedEvaluations || []), qEval];

    const isExamDone = isUnitDone && session.unitIndex + 1 >= session.units.length;

    if (isExamDone) {
      const failedUnits = nextUnitResults
        .filter((r) => !r.passed)
        .map((r) => r.unitLabel);
      const passedAll = failedUnits.length === 0;
      const totalEarned = nextUnitResults.reduce((a, r) => a + r.earned, 0);
      const totalMax = nextUnitResults.reduce((a, r) => a + r.max, 0);
      const finalPercent = totalMax > 0 ? Math.round((totalEarned / totalMax) * 1000) / 10 : 0;
      const durationSeconds = Math.max(
        1,
        Math.floor((Date.now() - new Date(session.startedAt).getTime()) / 1000)
      );
      const stuObj = userById.get(session.studentId);

      const finishedSession: CommitteeLiveSession = {
        ...session,
        usedSuggestionKeys: nextUsedKeys,
        unitResults: nextUnitResults,
        recordedQuestions: nextQuestions,
        recordedMistakes: nextMistakes,
        recordedEvaluations: nextEvaluations,
        confirmedIds: [],
        scoresByEvaluator: {},
        finished: true,
        passedAll,
        failedUnits,
        finalPercent,
      };

      if (stuObj) {
        setBusy(true);
        const res = await finalizeCommitteeExamResult({
          complexId,
          committee,
          student: stuObj,
          session: finishedSession,
          passedAll,
          finalPercent,
          failedUnits,
          durationSeconds,
          createdById: currentUser.id,
        });
        setBusy(false);
        if (res.error) onShowToast({ type: 'error', text: res.error });
        else {
          onShowToast({
            type: passedAll ? 'success' : 'warning',
            text: passedAll
              ? `اجتاز «${stuObj.name}» الاختبار بنجاح (${finalPercent}%) وأصبح حراً.`
              : `لم يجتز «${stuObj.name}» في (${failedUnits.join('، ')}) — أُرسلت مهمة نقله لحلقته للإداري.`,
          });
        }
        await onRefresh();
      }
      return;
    }

    // Advance to next question or next Juz/Page and alternate asker (stays solo if startedSolo)
    const otherMember = session.startedSolo
      ? currentUser
      : members.find((m) => m.id !== session.activeAskerId) || currentUser;
    const stuObj = userById.get(session.studentId);
    const nextUnitIdx = isUnitDone ? session.unitIndex + 1 : session.unitIndex;
    const nextQInUnit: 1 | 2 = isUnitDone ? 1 : 2;
    const nextAsker = session.startedSolo
      ? otherMember
      : session.mode === 'pages'
      ? otherMember
      : nextQInUnit === 1 && stuObj
      ? pickFirstAskerForStudent(stuObj)
      : otherMember;

    const advanced: CommitteeLiveSession = {
      ...session,
      unitIndex: nextUnitIdx,
      questionInUnit: nextQInUnit,
      activeAskerId: nextAsker.id,
      activeAskerName: nextAsker.name,
      usedSuggestionKeys: nextUsedKeys,
      selectedPassage: null,
      errorWordIndices: [],
      confirmedIds: [],
      scoresByEvaluator: {},
      currentUnitEarned: isUnitDone ? 0 : accEarned,
      currentUnitMax: isUnitDone ? 0 : accMax,
      currentUnitMistakes: isUnitDone ? 0 : accMistakes,
      unitResults: nextUnitResults,
      recordedQuestions: nextQuestions,
      recordedMistakes: nextMistakes,
      recordedEvaluations: nextEvaluations,
    };

    setBusy(true);
    await updateCommitteeLiveSession(committee.id, advanced, {
      currentAskerName: nextAsker.name,
      currentQuestion: `${advanced.units[nextUnitIdx]?.label || ''} • السؤال ${nextQInUnit}`,
      status: 'تسميع جارٍ',
    });
    setBusy(false);
    await onRefresh();
  };

  const handleCloseFinishedSession = async () => {
    if (readOnlyArchive || !committee) return;
    setBusy(true);
    await updateCommitteeLiveSession(committee.id, null, {
      currentlyRecitingStudentId: null,
      currentQuestion: '',
      status: 'نشطة',
    });
    setBusy(false);
    await onRefresh();
  };

  if (!committee) {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
        <span className="material-symbols-outlined text-[40px] text-light-primary">groups</span>
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          لم يتم توزيعك على لجنة اختبار بعد
        </h2>
        <p className="text-body-md text-light-on-surface-variant max-w-md">
          بمجرد وصول الطلاب وتوزيع اللجان بأسماء الأئمة الأربعة من المشرف التعليمي أو الإداري، ستظهر لجنتك وشريكك من المسجد الآخر هنا تلقائياً.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {readOnlyArchive && (
        <div className="rounded-md bg-info-container/60 border border-light-primary/25 px-4 py-2.5 text-body-sm text-on-info-container flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">visibility</span>
          <span>بيانات اللجنة المعروضة تعود ليوم قرآني مؤرشف (للقراءة والمتابعة فقط).</span>
        </div>
      )}
      {/* Closed Committee Notice */}
      {isClosed && (
        <section className="bg-light-error-container border border-light-error/30 rounded-md p-5 flex flex-col gap-2 text-light-on-error-container">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[24px]">block</span>
            <h2 className="font-headline text-title-md">
              تم إغلاق {committee.name} بقرار المشرف التعليمي
            </h2>
          </div>
          <p className="text-body-md">
            أعاد النظام توزيع الطلاب المنتظرين على اللجان النشطة وتحديث حسبة الوقت تلقائياً.
          </p>
        </section>
      )}

      {/* Missing Partner Suspended Banner */}
      {isSuspended && (
        <section className="bg-warning-container border border-warning/30 rounded-md p-5 flex flex-col gap-2 text-on-warning-container">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[24px]">pause_circle</span>
            <h2 className="font-headline text-title-md">
              اللجنة معطلة مؤقتاً — بانتظار قرار المشرف التعليمي
            </h2>
          </div>
          <p className="text-body-md">
            لا يوجد منسق ثانٍ من مسجد آخر متاح حالياً. أُرسل إشعار مباشر للمشرف التعليمي لاختيار: إكمال اللجنة بمنسق واحد، أو تعيين كادر بديل (معلم/إداري/منسق/مشرف/طالب)، أو إغلاق اللجنة وإعادة جدولة الاختبارات.
          </p>
        </section>
      )}

      {/* Smart Queue Time Estimator & Waiting List */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-1.5">
          <span className="text-body-sm text-light-on-surface-variant">
            الوقت المتبقي للجنة والطابور
          </span>
          <strong className="font-mono text-title-md text-light-primary tabular-nums">
            {formatDurationClock(remainingSeconds)} • متوسط الطالب:{' '}
            {formatDurationClock(avgStudentSeconds)} د
          </strong>
          <span className="text-body-sm text-light-on-surface-variant">
            طول السؤال التكيفي:{' '}
            <strong
              className={
                adaptiveInfo.pressure === 'tight'
                  ? 'text-light-error'
                  : adaptiveInfo.pressure === 'moderate'
                  ? 'text-warning'
                  : 'text-success'
              }
            >
              {adaptiveInfo.fractionLabel}
            </strong>
          </span>
          <span className="text-[11px] text-light-on-surface-variant">
            تتحسن الحسبة تلقائياً بعد كل طالب ({committee.testedCount || 0} مختبر حتى الآن)
          </span>
        </div>

        <div className="lg:col-span-2 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-title-md text-light-on-surface">
              {isSoloMode
                ? `قائمة الانتظار — النظام الفردي (${waitingStudents.length})`
                : `قائمة الانتظار (${
                    allowedBranchNames.length > 0
                      ? `لجنة: ${allowedBranchNames.join(' و ')}`
                      : 'طلاب اللجنة'
                  })`}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                المنتظرون: {waitingStudents.length}
                {isSoloMode ? ' • سؤال واحد لكل وحدة' : ''}
              </span>
              {!readOnlyArchive && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRefresh()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-primary font-label text-[12px] hover:bg-light-surface-container disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[15px]">refresh</span>
                  <span>تحديث</span>
                </button>
              )}
            </div>
          </div>

          {safetyRecoveredCount > 0 && (
            <div className="px-3 py-2 rounded-sm bg-info-container/45 border border-light-primary/25 text-on-info-container text-body-sm flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-light-primary shrink-0">
                verified_user
              </span>
              <span>
                <strong>نظام الأمان مفعّل:</strong> تم إظهار {safetyRecoveredCount}{' '}
                {safetyRecoveredCount === 1 ? 'طالب مسجّل' : 'طلاب مسجّلين'} في لجنتك تلقائياً لضمان عدم اختفاء أي طالب من القائمة.
              </span>
            </div>
          )}

          {outgoingReturningStudents.length > 0 && (
            <div className="p-3 rounded-sm bg-light-error-container/50 border border-light-error/30 flex flex-col gap-1.5">
              <span className="inline-flex items-center gap-1.5 font-label text-label-md text-light-on-error-container">
                <span className="material-symbols-outlined text-[18px] animate-pulse">
                  assignment_return
                </span>
                <span>
                  طلاب متعثرون جاري إرجاعهم لحلقاتهم ({outgoingReturningStudents.length}) — بانتظار تسليم الإداري
                </span>
              </span>
              <div className="flex flex-wrap gap-1.5">
                {outgoingReturningStudents.map((st) => (
                  <span
                    key={st.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-error/30 text-[12px] text-light-on-surface"
                  >
                    <span>
                      {st.name} ← {st.assignedCommittee || (st.temporaryHalqaName ? `حلقة ${st.temporaryHalqaName}` : 'حلقته')}
                    </span>
                    <span className="text-warning font-label">جاري النقل</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {incomingTransferringStudents.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-3 rounded-sm bg-warning-container/60 border border-warning/30 flex flex-col gap-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-on-warning-container">
                <span className="inline-flex items-center gap-1.5 font-label text-label-md">
                  <span className="material-symbols-outlined text-[18px] animate-pulse">
                    directions_walk
                  </span>
                  <span>
                    جاري نقل الطلاب إلى لجنتك ({incomingTransferringStudents.length}) — سيظهرون في القائمة فور تسليم الإداري
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {incomingTransferringStudents.map((st) => {
                  const br = st.mosqueId
                    ? mosqueById.get(st.mosqueId)?.branchName ||
                      mosqueById.get(st.mosqueId)?.name ||
                      'مسجد آخر'
                    : 'مسجد آخر';
                  return (
                    <span
                      key={st.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-warning/30 text-[12px] text-light-on-surface"
                    >
                      <span>{st.name} ({br})</span>
                      <span className="text-warning font-label">جاري النقل</span>
                      {!readOnlyArchive && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            const r = await markStudentCommitteeTransfer(st.id, 'arrived');
                            setBusy(false);
                            if (r.error) onShowToast({ type: 'error', text: r.error });
                            else await onRefresh();
                          }}
                          className="px-2 py-0.5 rounded-full bg-light-primary text-light-on-primary text-[11px] font-label hover:opacity-90"
                        >
                          تأكيد الوصول
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </motion.div>
          )}

          {waitingStudents.length === 0 ? (
            <div className="p-4 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-center text-body-sm text-light-on-surface-variant">
              {incomingTransferringStudents.length > 0
                ? 'جاري نقل الطلاب حالياً من الإداريين — سيصبحون متاحين للاختبار فور تأكيد التسليم.'
                : 'قائمة الانتظار فارغة حالياً — سيظهر أول طالب فور إنهاء تسميعه ونقله من الإداري.'}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {waitingStudents.map((q) => {
                const branchLabel = q.mosqueId
                  ? mosqueById.get(q.mosqueId)?.branchName ||
                    mosqueById.get(q.mosqueId)?.name ||
                    'فرع'
                  : '—';
                const isThisActive = session && !session.finished && session.studentId === q.id;
                const partnerWaitingForMe =
                  isThisActive &&
                  !session.startedSolo &&
                  !session.joinedIds.includes(currentUser.id);
                const lockedByOther =
                  Boolean(session && !session.finished && session.studentId !== q.id);

                return (
                  <div
                    key={q.id}
                    className={`flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-sm border ${
                      partnerWaitingForMe
                        ? 'bg-info-container/40 border-light-primary'
                        : 'bg-light-surface-container-low border-light-outline-variant'
                    }`}
                  >
                    <div className="min-w-0">
                      <strong className="text-body-md text-light-on-surface">{q.name}</strong>{' '}
                      <span className="text-body-sm text-light-on-surface-variant">
                        ({branchLabel} —{' '}
                        {q.failedParts && q.failedParts.length > 0
                          ? `إعادة فقط: ${q.failedParts.join('، ')}`
                          : q.track || '5 أجزاء'}
                        )
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(() => {
                        const meta = safetyMetaByStudentId.get(q.id);
                        if (meta?.isSoloConflict) {
                          return (
                            <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-label-md">
                              نظام الأمان • نفس المسجد
                            </span>
                          );
                        }
                        if (q.committeeTransferStatus === 'arrived') {
                          return (
                            <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md">
                              وصل الطالب
                            </span>
                          );
                        }
                        if (q.recitationStatus === 'سمّع كاملاً') {
                          return (
                            <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md">
                              جاهز للاختبار
                            </span>
                          );
                        }
                        return (
                          <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-label-md">
                            نظام الأمان — باللجنة
                          </span>
                        );
                      })()}
                      {!readOnlyArchive && !isSuspended && !isClosed && !isObservingPartnerMidSolo && (
                        <button
                          type="button"
                          disabled={busy || lockedByOther}
                          onClick={() => handleStartOrJoinExam(q)}
                          className={`px-3 py-1 rounded-sm font-label text-label-md disabled:opacity-45 ${
                            partnerWaitingForMe
                              ? 'bg-success text-white animate-pulse'
                              : 'bg-light-primary text-light-on-primary'
                          }`}
                        >
                          {partnerWaitingForMe
                            ? `انضم للمنسق ${partner?.name || ''}`
                            : isThisActive
                            ? 'جلسة نشطة'
                            : 'اختبر الآن'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Live Exam Workspace */}
      {!isSuspended && !isClosed && session && (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-5">
          {/* Smooth Animated Banner when 2nd Coordinator Arrives Mid-Solo Exam */}
          {partnerJoinedMidExam && (
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 280, damping: 20 }}
              className="rounded-md bg-success-container/75 border border-success/40 px-4 py-3 flex items-center gap-3 text-on-success-container"
            >
              <motion.span
                animate={{ rotate: [0, -10, 10, -6, 0], scale: [1, 1.15, 1] }}
                transition={{ duration: 0.7 }}
                className="material-symbols-outlined text-[24px] text-success shrink-0"
              >
                group_add
              </motion.span>
              <div className="min-w-0">
                <strong className="font-headline text-title-sm block">
                  انضم المنسق الثاني «{partner?.name}» إلى اللجنة الآن!
                </strong>
                <span className="text-body-sm">
                  يكمل الطالب الحالي «{session.studentName}» اختباره بالنظام الفردي دون مقاطعة، وسيدخل المنسق الثاني معك بالتزامن تلقائياً بدءاً من الطالب التالي.
                </span>
              </div>
            </motion.div>
          )}

          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {session.studentName}
                  {session.studentMosqueName ? ` (فرع ${session.studentMosqueName})` : ''}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-label-md">
                  {session.startedSolo ? 'اختبار فردي (سؤال واحد)' : 'متزامن بين المنسقين'}
                </span>
              </div>
              {!session.finished && activeUnit && (
                <p className="text-body-sm text-light-primary mt-1">
                  {session.mode === 'juz'
                    ? session.startedSolo
                      ? `نظام الأجزاء (فردي) — حالياً: ${activeUnit.label} (${session.unitIndex + 1}/${session.units.length}) • سؤال واحد للجزء (${session.activeAskerName})`
                      : `نظام الأجزاء — حالياً: ${activeUnit.label} (${session.unitIndex + 1}/${session.units.length}) • السؤال ${session.questionInUnit} من 2 (يختاره: ${session.activeAskerName})`
                    : `نظام الأوجه السريع${session.startedSolo ? ' (فردي)' : ''} — حالياً: ${activeUnit.label} (${session.unitIndex + 1}/${session.units.length}) • سؤال واحد للوجه (يختاره: ${session.activeAskerName})`}
                </p>
              )}
            </div>

            {!session.finished && !isObservingPartnerMidSolo && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSwitchMode('juz')}
                  className={`px-3 py-1.5 rounded-sm font-label text-label-md ${
                    session.mode === 'juz'
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-low border border-light-outline-variant'
                  }`}
                >
                  {session.startedSolo ? 'نظام الأجزاء (سؤال/جزء)' : 'نظام الأجزاء (سؤالان/جزء)'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSwitchMode('pages')}
                  className={`px-3 py-1.5 rounded-sm font-label text-label-md ${
                    session.mode === 'pages'
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-low border border-light-outline-variant'
                  }`}
                >
                  نظام الأوجه (سؤال/وجه)
                </button>
              </div>
            )}
          </div>

          {/* Waiting for Partner Join Lock */}
          {!session.finished && !bothJoined ? (
            <div className="p-8 rounded-md bg-info-container/30 border border-light-primary/30 text-center flex flex-col items-center gap-3">
              {hasJoined ? (
                <>
                  <span className="w-8 h-8 rounded-full border-2 border-light-primary border-t-transparent animate-spin-smooth" />
                  <h3 className="font-headline text-title-md text-light-primary">
                    في انتظار انضمام المنسق {partner?.name || 'الثاني'}...
                  </h3>
                  <p className="text-body-sm text-light-on-surface-variant max-w-md">
                    سيظهر عند زميلك زر «انضم للمنسق {currentUser.name}» عند الطالب {session.studentName}، ولا يمكن فتح أي طالب آخر حتى ينضم وتُنهيا الاختبار بالتزامن.
                  </p>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[36px] text-light-primary">
                    sync
                  </span>
                  <h3 className="font-headline text-title-md text-light-on-surface">
                    زميلك {partner?.name || 'المنسق'} بانتظارك عند الطالب {session.studentName}
                  </h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const st = userById.get(session.studentId);
                      if (st) handleStartOrJoinExam(st);
                    }}
                    className="px-6 py-2.5 rounded-sm bg-success text-white font-label text-label-md"
                  >
                    انضم للمنسق {partner?.name || ''} وابدأ الاختبار
                  </button>
                </>
              )}
            </div>
          ) : session.finished ? (
            /* Animated Sequential Final Result & Stamp */
            <div className="p-6 rounded-md border border-light-outline-variant bg-light-surface-container-low flex flex-col items-center gap-5 text-center">
              <div className="flex flex-wrap justify-center gap-2">
                {session.unitResults.map((r, idx) =>
                  idx < revealCount ? (
                    <motion.span
                      key={r.unitKey}
                      initial={{ opacity: 0, scale: 0.75, y: 8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{ duration: 0.25 }}
                      className={`px-3.5 py-1.5 rounded-full font-label text-label-md ${
                        r.passed
                          ? 'bg-success-container text-on-success-container'
                          : 'bg-light-error/15 text-light-error'
                      }`}
                    >
                      {r.unitLabel}: {r.passed ? 'اجتاز' : 'لم يجتز'} ({r.percent}%)
                    </motion.span>
                  ) : null
                )}
              </div>

              {revealCount > session.unitResults.length && (
                <motion.div
                  initial={{ opacity: 0, scale: 1.7, rotate: -6 }}
                  animate={{ opacity: 1, scale: 1, rotate: -2 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                  className={`px-10 py-4 rounded-md font-display text-4xl font-bold border-4 ${
                    session.passedAll
                      ? 'border-success text-success bg-success-container/40'
                      : 'border-light-error text-light-error bg-light-error/10'
                  }`}
                >
                  {session.passedAll ? 'اجتز' : 'لم يجتز'}
                </motion.div>
              )}

              <p className="text-body-md text-light-on-surface-variant max-w-lg">
                {session.passedAll
                  ? `الدرجة النهائية: ${session.finalPercent}% — أصبح الطالب حراً وأُزيل من طابور اللجنة وحسبة الوقت.`
                  : `الدرجة النهائية: ${session.finalPercent}% — جاري نقل الطالب لحلقته لمراجعة (${(
                      session.failedUnits || []
                    ).join('، ')}) فقط. أُرسلت مهمة نقل للإداري تلقائياً.`}
              </p>

              <button
                type="button"
                disabled={busy}
                onClick={handleCloseFinishedSession}
                className="px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
              >
                إغلاق والانتقال للطالب التالي
              </button>
            </div>
          ) : (
            /* Active Synchronized Questioning View */
            <>
              {/* 6 Suggested Openings (First Line Only) */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface-variant">
                    {isActiveAsker
                      ? 'اختر أحد 6 مقترحات للآية الأولى (يظهر السطر الأول فقط حتى تفتحه):'
                      : `دور اختيار السؤال وتحديد الأخطاء عند: ${session.activeAskerName} (تراه هنا بالتزامن للمراجعة والتقييم)`}
                  </span>
                  {loadingQuran && (
                    <span className="text-body-sm text-light-primary">جارٍ تحميل المصحف العثماني...</span>
                  )}
                </div>

                {isActiveAsker && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {suggestions.map((s) => {
                      const picked = session.selectedPassage?.key === s.key;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          disabled={busy}
                          onClick={() => handlePickSuggestion(s)}
                          className={`text-right p-3 rounded-sm border transition-colors flex flex-col gap-1 ${
                            picked
                              ? 'border-light-primary bg-info-container/40 text-light-on-surface'
                              : 'border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary'
                          }`}
                        >
                          <span className="font-label text-label-md text-light-primary">
                            سورة {normalizeQuranHeading(s.surahName)} • آية {s.ayahNumber}
                          </span>
                          <span
                            dir="rtl"
                            className="font-quran text-lg sm:text-xl leading-[2.1] text-light-on-surface block"
                          >
                            {s.ayahSnippet}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Uthmani Passage with Double-Click / Double-Tap Word Error Marking */}
              <div className="p-5 rounded-md bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-primary">
                    {session.selectedPassage
                      ? `${normalizeQuranHeading(session.selectedPassage.label)} (~${session.selectedPassage.estimatedLines} أسطر • ${session.selectedPassage.charCount} حرفاً) — ${
                          isActiveAsker
                            ? 'انقر مرتين على أي كلمة لتعليم الخطأ'
                            : 'عرض متزامن للمتابعة'
                        }`
                      : 'المقطع بالخط العثماني (بحد أقصى ¾ وجه وبحد أدنى سطرين)'}
                  </span>
                  <span className="font-mono text-body-sm text-light-error tabular-nums">
                    الأخطاء: {session.errorWordIndices.length}
                  </span>
                </div>

                {!session.selectedPassage ? (
                  <div className="py-8 text-center text-body-md text-light-on-surface-variant">
                    {isActiveAsker
                      ? 'اختر أحد المقترحات الستة أعلاه لفتح المقطع بالخط العثماني.'
                      : `بانتظار اختيار ${session.activeAskerName} للسؤال...`}
                  </div>
                ) : (
                  <div
                    dir="rtl"
                    className="font-quran text-2xl sm:text-[26px] text-light-on-surface select-none leading-[2.45]"
                  >
                    {session.selectedPassage.words.map((word, wIdx) => {
                      const isErr = session.errorWordIndices.includes(wIdx);
                      const isAyahMarker = word.startsWith('﴿') && word.endsWith('﴾');
                      if (isAyahMarker) {
                        return (
                          <span
                            key={wIdx}
                            className="inline-block mx-1.5 text-light-primary text-[0.85em]"
                          >
                            {word}
                          </span>
                        );
                      }
                      if (isErr) {
                        return (
                          <span
                            key={wIdx}
                            onDoubleClick={() => isActiveAsker && handleToggleWordError(wIdx)}
                            className="inline-flex items-center gap-1 px-1.5 mx-0.5 rounded bg-light-error/15 text-light-error cursor-pointer"
                          >
                            <span>{word}</span>
                            {isActiveAsker && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleWordError(wIdx);
                                }}
                                className="text-xs font-sans font-bold w-4 h-4 rounded-full bg-light-error text-white flex items-center justify-center leading-none"
                                aria-label="إزالة الخطأ"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      }
                      return (
                        <span
                          key={wIdx}
                          onDoubleClick={() => isActiveAsker && handleToggleWordError(wIdx)}
                          onClick={() => isActiveAsker && handleWordClickMobile(wIdx)}
                          className={`inline-block px-1 mx-0.5 rounded ${
                            isActiveAsker ? 'hover:bg-info-container/50 cursor-pointer' : ''
                          }`}
                        >
                          {word}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dynamic Supervisor Criteria Evaluation */}
              {isObservingPartnerMidSolo ? (
                <div className="p-5 rounded-md bg-info-container/40 border border-light-primary/30 text-center flex flex-col items-center gap-2">
                  <span className="material-symbols-outlined text-[30px] text-light-primary">
                    visibility
                  </span>
                  <h3 className="font-headline text-title-sm text-light-on-surface">
                    متابعة مباشرة لاختبار الطالب الحالي
                  </h3>
                  <p className="text-body-sm text-light-on-surface-variant max-w-lg">
                    ينهي زميلك «{session.activeAskerName}» اختبار هذا الطالب بالنظام الفردي دون تعطيله، وسيبدأ التقييم الثنائي المتزامن معك تلقائياً من الطالب التالي.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {activeCriteria.map((c) => {
                      const val = localScores[c.id] ?? 0;
                      return (
                        <div
                          key={c.id}
                          className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1.5"
                        >
                          <span className="font-label text-label-md text-light-on-surface">
                            {c.name} (من {c.maxValue})
                          </span>
                          {c.mode === 'stars' ? (
                            <div className="flex flex-wrap items-center gap-0.5" dir="ltr">
                              {Array.from({ length: Math.min(10, c.maxValue) }).map((_, i) => {
                                const sVal = i + 1;
                                const active = sVal <= val;
                                return (
                                  <button
                                    key={sVal}
                                    type="button"
                                    disabled={iConfirmed}
                                    onClick={() =>
                                      setLocalScores((prev) => ({ ...prev, [c.id]: sVal }))
                                    }
                                    className="p-0.5"
                                    aria-label={`${sVal} من ${c.maxValue}`}
                                  >
                                    <span
                                      className={`material-symbols-outlined text-[20px] ${
                                        active ? 'text-warning' : 'text-light-outline-variant'
                                      }`}
                                    >
                                      star
                                    </span>
                                  </button>
                                );
                              })}
                              <span className="ml-1 font-mono text-body-sm tabular-nums">
                                {val}/{c.maxValue}
                              </span>
                            </div>
                          ) : (
                            <input
                              type="number"
                              min={0}
                              max={c.maxValue}
                              disabled={iConfirmed}
                              value={val}
                              onChange={(e) => {
                                const n = Math.max(
                                  0,
                                  Math.min(c.maxValue, Number(e.target.value) || 0)
                                );
                                setLocalScores((prev) => ({ ...prev, [c.id]: n }));
                              }}
                              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-mono text-body-md"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Totals & Synchronized Confirmation */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-light-outline-variant pt-4">
                    <div className="flex items-center gap-2 font-label text-label-md text-light-on-surface-variant">
                      {iConfirmed && (
                        <span className="w-4 h-4 rounded-full border-2 border-light-primary border-t-transparent animate-spin-smooth shrink-0" />
                      )}
                      <span>
                        {iConfirmed
                          ? `جاري انتظار تأكيد المنسق ${partner?.name || 'الثاني'} للانتقال بالتزامن...`
                          : `تقييمك الحالي: ${currentLocalSum} / ${currentMaxSum} (الحد الأدنى للنجاح ${passingPct}% = ${minPassScoreNow})`}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={busy || iConfirmed || !session.selectedPassage}
                      onClick={handleConfirmQuestion}
                      className="px-5 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-55"
                    >
                      {iConfirmed
                        ? 'تم التأكيد — بانتظار الشريك...'
                        : session.unitIndex + 1 >= session.units.length &&
                          (session.mode === 'pages' ||
                            Boolean(session.startedSolo) ||
                            session.questionInUnit === 2)
                        ? 'تأكيد وإنهاء الاختبار'
                        : 'تأكيد السؤال والانتقال'}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
};
