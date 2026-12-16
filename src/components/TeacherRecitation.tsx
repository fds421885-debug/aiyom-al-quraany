import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  formatMushafAmount,
  getJuzForPage,
  getSurahMeta,
  isAyahInRange,
  toArabicIndicDigits,
} from '../data/madinahMushafData';
import { parseJuzCount } from '../data/sahabaNames';
import {
  pullBusyHalqaStudentForIdleTeacher,
  saveStudentRecitationReview,
  sendStudentToCommitteeExam,
  setTeacherActiveRecitation,
  updateStudentRecitationTelemetry,
} from '../services/platformService';
import {
  QuranAyahItem,
  UTHMANI_BISMILLAH,
  cleanAyahDisplayText,
  fetchPageUthmani,
  prefetchAdjacentMushafPages,
} from '../services/quranService';
import { StudentRecitationTelemetry, UserProfile } from '../types';
import {
  PACE_THRESHOLD_MINUTES_PER_PAGE,
  formatSecondsClock,
} from '../utils/quranDayPaceAnalyzer';
import { ToastMessage } from './AdminLayout';

interface TeacherRecitationProps {
  complexId: string;
  currentUser: UserProfile;
  tempHalqaName: string;
  dayStudents: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

interface StudentPlanBounds {
  startSurah: number;
  startAyah: number;
  endSurah: number;
  endAyah: number;
  startPage: number;
  endPage: number;
  pagesCount: number;
  stopSurah: number;
  stopAyah: number;
  stopPage: number;
  hasResumeBookmark: boolean;
}

function resolveStudentBounds(stu: UserProfile): StudentPlanBounds {
  let localPlan: Partial<{
    startSurah: number;
    startAyah: number;
    endSurah: number;
    endAyah: number;
    startPage: number;
    endPage: number;
    pagesCount: number;
  }> = {};
  let localStop: Partial<{
    stopSurah: number;
    stopAyah: number;
    stopPage: number;
  }> = {};

  try {
    const rp = localStorage.getItem(`qd_plan_range_${stu.id}`);
    if (rp) localPlan = JSON.parse(rp);
    const rs = localStorage.getItem(`qd_stop_${stu.id}`);
    if (rs) localStop = JSON.parse(rs);
  } catch {
    // ignore
  }

  const startSurah = stu.planStartSurah || localPlan.startSurah || 2;
  const startAyah = stu.planStartAyah || localPlan.startAyah || 1;
  const endSurah = stu.planEndSurah || localPlan.endSurah || startSurah;
  const endAyah =
    stu.planEndAyah || localPlan.endAyah || getSurahMeta(endSurah).ayahCount;
  const startPage =
    stu.planStartPage || localPlan.startPage || getSurahMeta(startSurah).startPage;
  const approxJuz = parseJuzCount(stu.track);
  const pagesCount =
    stu.planPagesCount ||
    localPlan.pagesCount ||
    (approxJuz > 0 ? approxJuz * 20 : 20);
  const endPage =
    stu.planEndPage ||
    localPlan.endPage ||
    Math.min(604, startPage + Math.max(0, pagesCount - 1));

  const savedStopSurah = stu.recitationStopSurah || localStop.stopSurah || null;
  const savedStopAyah = stu.recitationStopAyah || localStop.stopAyah || null;
  const savedStopPage = stu.recitationStopPage || localStop.stopPage || null;

  const hasResumeBookmark =
    savedStopPage !== null &&
    savedStopAyah !== null &&
    savedStopSurah !== null &&
    (savedStopPage !== startPage ||
      savedStopAyah !== startAyah ||
      savedStopSurah !== startSurah);

  return {
    startSurah,
    startAyah,
    endSurah,
    endAyah,
    startPage,
    endPage,
    pagesCount,
    stopSurah: savedStopSurah ?? startSurah,
    stopAyah: savedStopAyah ?? startAyah,
    stopPage: savedStopPage ?? startPage,
    hasResumeBookmark,
  };
}

export const TeacherRecitation: React.FC<TeacherRecitationProps> = ({
  complexId,
  currentUser,
  tempHalqaName,
  dayStudents,
  onRefresh,
  onShowToast,
}) => {
  // Active queue: students still needing recitation (sorted LEAST -> MOST)
  const queue = useMemo(() => {
    const waiting = dayStudents.filter(
      (s) =>
        !s.hasTested &&
        s.recitationStatus !== 'سمّع كاملاً' &&
        s.committeeTransferStatus !== 'transferring' &&
        s.committeeTransferStatus !== 'arrived' &&
        s.committeeTransferStatus !== 'returning'
    );
    return waiting.sort(
      (a, b) => resolveStudentBounds(a).pagesCount - resolveStudentBounds(b).pagesCount
    );
  }, [dayStudents]);

  const queueRef = useRef<UserProfile[]>(queue);
  queueRef.current = queue;

  const remainingJuz = useMemo(
    () =>
      queue.reduce((sum, s) => {
        const j = parseJuzCount(s.track);
        return sum + (j > 0 ? j : Math.max(1, Math.round(resolveStudentBounds(s).pagesCount / 20)));
      }, 0),
    [queue]
  );

  const transferringStudents = useMemo(
    () => dayStudents.filter((s) => s.committeeTransferStatus === 'transferring'),
    [dayStudents]
  );

  const returningToHalqaStudents = useMemo(
    () => dayStudents.filter((s) => s.committeeTransferStatus === 'returning'),
    [dayStudents]
  );

  const outgoingCommitteeTransfers = useMemo(
    () =>
      transferringStudents.filter((s) => s.recitationStatus === 'سمّع كاملاً'),
    [transferringStudents]
  );

  const incomingCompensationTransfers = useMemo(
    () =>
      transferringStudents.filter((s) => s.recitationStatus !== 'سمّع كاملاً'),
    [transferringStudents]
  );

  const arrivedOrTestedStudents = useMemo(
    () =>
      dayStudents.filter(
        (s) =>
          s.committeeTransferStatus !== 'returning' &&
          (s.hasTested ||
            s.committeeTransferStatus === 'arrived' ||
            (s.recitationStatus === 'سمّع كاملاً' && s.committeeTransferStatus !== 'transferring'))
      ),
    [dayStudents]
  );

  const completedCount = useMemo(
    () => arrivedOrTestedStudents.length + outgoingCommitteeTransfers.length,
    [arrivedOrTestedStudents.length, outgoingCommitteeTransfers.length]
  );

  const [promptIndex, setPromptIndex] = useState(0);
  const [activeStudentId, setActiveStudentId] = useState<string | null>(
    () => currentUser.activeRecitingStudentId || null
  );
  const [currentPage, setCurrentPage] = useState<number>(2);
  const [pageInput, setPageInput] = useState<string>('2');
  const [pageAyahs, setPageAyahs] = useState<QuranAyahItem[]>([]);
  const [loadingPage, setLoadingPage] = useState(false);

  const [stopMark, setStopMark] = useState<{
    surah: number;
    ayah: number;
    page: number;
  } | null>(null);
  const [fontScale, setFontScale] = useState<'md' | 'lg' | 'xl'>('lg');
  const [busy, setBusy] = useState(false);
  const [liveTelemetryByStudent, setLiveTelemetryByStudent] = useState<
    Record<string, StudentRecitationTelemetry>
  >({});
  const [clockMs, setClockMs] = useState(() => Date.now());

  const targetScrollAyahKeyRef = useRef<string | null>(null);
  const ayahRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const lastTapRef = useRef<{ key: string; time: number } | null>(null);
  const prevQueueIdsRef = useRef<string[]>([]);
  const hasInitializedQueueRef = useRef(false);
  const sessionInitialPagesCountRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!activeStudentId) return;
    setClockMs(Date.now());
    const id = window.setInterval(() => setClockMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeStudentId]);

  // Clamp promptIndex when queue shrinks
  useEffect(() => {
    if (queue.length === 0) {
      setPromptIndex(0);
    } else if (promptIndex >= queue.length) {
      setPromptIndex(0);
    }
  }, [queue.length, promptIndex]);

  // If a student is newly transferred to this teacher while idle (even if queue was 0), highlight them for immediate start
  useEffect(() => {
    if (!hasInitializedQueueRef.current) {
      hasInitializedQueueRef.current = true;
      prevQueueIdsRef.current = queue.map((s) => s.id);
      return;
    }
    const prevIds = new Set(prevQueueIdsRef.current);
    const newlyAdded = queue.find((s) => !prevIds.has(s.id));
    if (newlyAdded && !activeStudentId) {
      const idx = queue.findIndex((s) => s.id === newlyAdded.id);
      if (idx >= 0) {
        onShowToast({
          type: 'warning',
          text: `تم نقل الطالب «${newlyAdded.name}» إلى حلقتك وتنظيمه في الدور حسب مقداره.`,
        });
        if (queue.length === 1) {
          setPromptIndex(idx);
        }
      }
    }
    prevQueueIdsRef.current = queue.map((s) => s.id);
  }, [queue, activeStudentId, onShowToast]);

  // Sync local telemetry mirror when remote telemetry resets or updates to a newer state
  useEffect(() => {
    setLiveTelemetryByStudent((prev) => {
      let changed = false;
      const next = { ...prev };
      const presentIds = new Set(dayStudents.map((s) => s.id));

      for (const id of Object.keys(next)) {
        if (!presentIds.has(id)) {
          delete next[id];
          delete sessionInitialPagesCountRef.current[id];
          changed = true;
        }
      }

      for (const stu of dayStudents) {
        const remoteTel = stu.recitationTelemetry;
        const localTel = next[stu.id];
        if (!remoteTel) {
          if (localTel) {
            delete next[stu.id];
            delete sessionInitialPagesCountRef.current[stu.id];
            changed = true;
          }
          continue;
        }
        const isRemoteZeroReset =
          remoteTel.totalDurationSeconds === 0 &&
          remoteTel.totalPagesRecited === 0 &&
          remoteTel.avgMinutesPerPage === null &&
          !remoteTel.activeSessionStartedAt &&
          (remoteTel.sessions?.length || 0) === 0;
        const remoteTime = new Date(remoteTel.updatedAt).getTime();
        const localTime = localTel ? new Date(localTel.updatedAt).getTime() : 0;

        if (isRemoteZeroReset && localTel && remoteTime >= localTime) {
          delete next[stu.id];
          delete sessionInitialPagesCountRef.current[stu.id];
          changed = true;
        } else if (!localTel || remoteTime > localTime) {
          next[stu.id] = remoteTel;
          changed = true;
        }
      }

      return changed ? next : prev;
    });
  }, [dayStudents]);

  const activeStudent = useMemo(
    () => (activeStudentId ? queue.find((s) => s.id === activeStudentId) || null : null),
    [queue, activeStudentId]
  );

  // If currently active student was transferred to another Sheikh or reset, close Mushaf state cleanly
  useEffect(() => {
    if (activeStudentId && !queue.some((s) => s.id === activeStudentId)) {
      delete sessionInitialPagesCountRef.current[activeStudentId];
      setActiveStudentId(null);
      setStopMark(null);
      setPageAyahs([]);
    }
  }, [activeStudentId, queue]);

  const activeBounds = useMemo(
    () => (activeStudent ? resolveStudentBounds(activeStudent) : null),
    [activeStudent]
  );

  const promptStudent = queue[promptIndex] || null;

  const loadMushafPage = useCallback(async (page: number) => {
    const safe = Math.max(1, Math.min(604, Math.round(page)));
    setCurrentPage(safe);
    setPageInput(String(safe));
    setLoadingPage(true);
    const ayahs = await fetchPageUthmani(safe);
    setPageAyahs(ayahs);
    setLoadingPage(false);
    prefetchAdjacentMushafPages(safe);
  }, []);

  // Scroll smoothly to target start/resume ayah once page finishes rendering
  useEffect(() => {
    if (loadingPage || !targetScrollAyahKeyRef.current) return;
    const key = targetScrollAyahKeyRef.current;
    const el = ayahRefs.current.get(key);
    if (el) {
      window.setTimeout(() => {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
      targetScrollAyahKeyRef.current = null;
    }
  }, [loadingPage, pageAyahs]);

  // Load initial page if teacher reloaded mid-session
  useEffect(() => {
    if (activeStudent && pageAyahs.length === 0 && !loadingPage) {
      const b = resolveStudentBounds(activeStudent);
      setStopMark({ surah: b.stopSurah, ayah: b.stopAyah, page: b.stopPage });
      targetScrollAyahKeyRef.current = `${b.stopSurah}:${b.stopAyah}`;
      void loadMushafPage(b.stopPage);
    }
  }, [activeStudent, pageAyahs.length, loadingPage, loadMushafPage]);

  const getStudentTelemetry = useCallback(
    (stu: UserProfile): StudentRecitationTelemetry => {
      const localTel = liveTelemetryByStudent[stu.id];
      const remoteTel = stu.recitationTelemetry || null;
      if (localTel && remoteTel) {
        return new Date(localTel.updatedAt).getTime() >= new Date(remoteTel.updatedAt).getTime()
          ? localTel
          : remoteTel;
      }
      if (localTel) return localTel;
      if (remoteTel) return remoteTel;
      return {
        furthestPage: null,
        visitedForwardPages: [],
        totalPagesRecited: 0,
        totalDurationSeconds: 0,
        activeSessionStartedAt: null,
        activeSessionStartPage: null,
        lastSessionDurationSeconds: null,
        lastSessionPagesCount: null,
        lastSessionEndedAt: null,
        avgMinutesPerPage: null,
        sessions: [],
        updatedAt: new Date().toISOString(),
      };
    },
    [liveTelemetryByStudent]
  );

  const commitTelemetry = useCallback(
    async (studentId: string, telemetry: StudentRecitationTelemetry) => {
      if (!queueRef.current.some((s) => s.id === studentId)) return;
      setLiveTelemetryByStudent((prev) => ({ ...prev, [studentId]: telemetry }));
      await updateStudentRecitationTelemetry({
        complexId,
        studentId,
        telemetry,
      });
    },
    [complexId]
  );

  const closeStudentTelemetrySession = useCallback(
    async (
      stu: UserProfile,
      finalPage: number,
      creditFinalPage: boolean
    ) => {
      const prev = getStudentTelemetry(stu);
      const nowIso = new Date().toISOString();
      const nowTime = Date.now();
      const startedAtIso = prev.activeSessionStartedAt || nowIso;
      const startedMs = new Date(startedAtIso).getTime();
      const sessionSeconds = Math.max(
        1,
        Number.isFinite(startedMs) ? Math.floor((nowTime - startedMs) / 1000) : 1
      );

      const visited = new Set<number>(prev.visitedForwardPages || []);
      if (creditFinalPage && finalPage >= 1 && finalPage <= 604) {
        visited.add(finalPage);
      }
      const nextVisited = Array.from(visited).sort((a, b) => a - b);
      const nextTotalPages = Math.max(nextVisited.length, prev.totalPagesRecited);
      const basePagesBeforeSession =
        sessionInitialPagesCountRef.current[stu.id] ??
        Math.max(0, nextTotalPages - (creditFinalPage ? 1 : 0));
      const sessionPages = Math.max(0, nextTotalPages - basePagesBeforeSession);
      const nextTotalDuration = prev.totalDurationSeconds + sessionSeconds;
      const nextFurthest =
        prev.furthestPage !== null ? Math.max(prev.furthestPage, finalPage) : finalPage;

      const avgMinutesPerPage =
        nextTotalPages > 0
          ? Number((nextTotalDuration / 60 / nextTotalPages).toFixed(2))
          : Number((nextTotalDuration / 60).toFixed(2));

      const closedSession = {
        id: `sess-${nowTime}`,
        teacherId: currentUser.id,
        startedAt: startedAtIso,
        endedAt: nowIso,
        durationSeconds: sessionSeconds,
        pagesCount: sessionPages,
        startPage: prev.activeSessionStartPage || finalPage,
        maxPage: nextFurthest,
      };

      const nextTelemetry: StudentRecitationTelemetry = {
        ...prev,
        furthestPage: nextFurthest,
        visitedForwardPages: nextVisited,
        totalPagesRecited: nextTotalPages,
        totalDurationSeconds: nextTotalDuration,
        activeSessionStartedAt: null,
        activeSessionStartPage: null,
        lastSessionDurationSeconds: sessionSeconds,
        lastSessionPagesCount: sessionPages,
        lastSessionEndedAt: nowIso,
        avgMinutesPerPage,
        sessions: [...(prev.sessions || []), closedSession].slice(-25),
        updatedAt: nowIso,
      };

      delete sessionInitialPagesCountRef.current[stu.id];
      await commitTelemetry(stu.id, nextTelemetry);
      return nextTelemetry;
    },
    [commitTelemetry, currentUser.id, getStudentTelemetry]
  );

  // If teacher reloads mid-session and active student telemetry has no activeSessionStartedAt yet, ensure it initializes cleanly
  useEffect(() => {
    if (!activeStudent) return;
    const tel = getStudentTelemetry(activeStudent);
    if (!tel.activeSessionStartedAt) {
      const b = resolveStudentBounds(activeStudent);
      const nowIso = new Date().toISOString();
      sessionInitialPagesCountRef.current[activeStudent.id] = tel.totalPagesRecited;
      void commitTelemetry(activeStudent.id, {
        ...tel,
        furthestPage: tel.furthestPage !== null ? Math.max(tel.furthestPage, b.stopPage) : b.stopPage,
        activeSessionStartedAt: nowIso,
        activeSessionStartPage: b.stopPage,
        updatedAt: nowIso,
      });
    } else if (sessionInitialPagesCountRef.current[activeStudent.id] === undefined) {
      sessionInitialPagesCountRef.current[activeStudent.id] = tel.totalPagesRecited;
    }
  }, [activeStudent, commitTelemetry, getStudentTelemetry]);

  const startRecitingStudent = async (stu: UserProfile) => {
    if (activeStudent && activeStudent.id !== stu.id) {
      await closeStudentTelemetrySession(activeStudent, currentPage, false);
    }

    const b = resolveStudentBounds(stu);
    setActiveStudentId(stu.id);
    setStopMark({ surah: b.stopSurah, ayah: b.stopAyah, page: b.stopPage });
    targetScrollAyahKeyRef.current = `${b.stopSurah}:${b.stopAyah}`;
    await loadMushafPage(b.stopPage);

    const prevTel = getStudentTelemetry(stu);
    const nowIso = new Date().toISOString();
    sessionInitialPagesCountRef.current[stu.id] = prevTel.totalPagesRecited;
    const nextTel: StudentRecitationTelemetry = {
      ...prevTel,
      furthestPage:
        prevTel.furthestPage !== null
          ? Math.max(prevTel.furthestPage, b.stopPage)
          : b.stopPage,
      activeSessionStartedAt: prevTel.activeSessionStartedAt || nowIso,
      activeSessionStartPage: prevTel.activeSessionStartPage ?? b.stopPage,
      updatedAt: nowIso,
    };
    void commitTelemetry(stu.id, nextTel);

    const earliestStart =
      stu.recitationStartedAt ||
      prevTel.sessions?.[0]?.startedAt ||
      prevTel.activeSessionStartedAt ||
      nowIso;

    const surahName = `سورة ${getSurahMeta(b.stopSurah).name}`;
    await setTeacherActiveRecitation({
      teacherId: currentUser.id,
      studentId: stu.id,
      surahName,
      pageNumber: b.stopPage,
      recitationStartedAt: earliestStart,
    });
    await onRefresh();
  };

  const handleTurnPage = async (nextPage: number) => {
    const safe = Math.max(1, Math.min(604, Math.round(nextPage)));
    if (safe === currentPage) return;
    const prevPage = currentPage;
    await loadMushafPage(safe);

    if (activeStudent) {
      // Smart forward-only page counter: going backward to verify an ayah NEVER counts a page!
      const prevTel = getStudentTelemetry(activeStudent);
      const currentFurthest = prevTel.furthestPage ?? prevPage;

      if (safe > currentFurthest) {
        const visited = new Set<number>(prevTel.visitedForwardPages || []);
        const stepSpan = safe - currentFurthest;
        if (stepSpan <= 5) {
          for (let p = currentFurthest; p < safe; p++) {
            visited.add(p);
          }
        } else {
          visited.add(currentFurthest);
        }
        const nextVisited = Array.from(visited).sort((a, b) => a - b);
        const nextTotalPages = Math.max(nextVisited.length, prevTel.totalPagesRecited);
        const nowIso = new Date().toISOString();
        const activeSecs = prevTel.activeSessionStartedAt
          ? Math.max(
              0,
              Math.floor((Date.now() - new Date(prevTel.activeSessionStartedAt).getTime()) / 1000)
            )
          : 0;
        const effectiveSecs = prevTel.totalDurationSeconds + activeSecs;
        const avgMinutesPerPage =
          nextTotalPages > 0 && effectiveSecs > 0
            ? Number((effectiveSecs / 60 / nextTotalPages).toFixed(2))
            : prevTel.avgMinutesPerPage;

        const nextTel: StudentRecitationTelemetry = {
          ...prevTel,
          furthestPage: safe,
          visitedForwardPages: nextVisited,
          totalPagesRecited: nextTotalPages,
          avgMinutesPerPage,
          updatedAt: nowIso,
        };
        void commitTelemetry(activeStudent.id, nextTel);
      }

      const ayahs = await fetchPageUthmani(safe);
      const firstSurah = ayahs[0]?.surahNumber;
      const surahLabel = firstSurah ? `سورة ${getSurahMeta(firstSurah).name}` : undefined;
      void setTeacherActiveRecitation({
        teacherId: currentUser.id,
        studentId: activeStudent.id,
        surahName: surahLabel,
        pageNumber: safe,
      });
    }
  };

  const handleMarkAyah = (ayah: QuranAyahItem) => {
    setStopMark({
      surah: ayah.surahNumber,
      ayah: ayah.numberInSurah,
      page: currentPage,
    });
  };

  // Support both desktop double-click AND mobile double-tap cleanly
  const handleAyahTouchOrClick = (ayah: QuranAyahItem) => {
    const key = `${ayah.surahNumber}:${ayah.numberInSurah}`;
    const now = Date.now();
    if (lastTapRef.current && lastTapRef.current.key === key && now - lastTapRef.current.time < 340) {
      handleMarkAyah(ayah);
      lastTapRef.current = null;
    } else {
      lastTapRef.current = { key, time: now };
    }
  };

  const handleSkipNotReady = () => {
    if (queue.length < 2) {
      onShowToast({ type: 'warning', text: 'لا يوجد طالب آخر في الدور حالياً.' });
      return;
    }
    setPromptIndex((prev) => (prev + 1) % queue.length);
  };

  const handlePullBusyHalqaStudent = async () => {
    setBusy(true);
    if (activeStudent) {
      await closeStudentTelemetrySession(activeStudent, currentPage, false);
      delete sessionInitialPagesCountRef.current[activeStudent.id];
    }
    setActiveStudentId(null);
    setStopMark(null);
    setPageAyahs([]);

    const res = await pullBusyHalqaStudentForIdleTeacher({
      complexId,
      teacherId: currentUser.id,
      teacherName: currentUser.name,
      halqaName: tempHalqaName || currentUser.temporaryHalqaName || 'الحلقة',
      teacherHalqaId: currentUser.halqaId || null,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'warning', text: res.error });
      await onRefresh();
      return;
    }

    if (res.data) {
      onShowToast({
        type: 'success',
        text: `تم استدعاء الطالب «${res.data.studentName}» من حلقة ${res.data.fromHalqaName} لتفرغك، وأُرسلت مهمة نقله للإداري.`,
      });
    }
    await onRefresh();
  };

  const handleSaveReview = async () => {
    if (!activeStudent) return;
    const b = resolveStudentBounds(activeStudent);
    const chosen = stopMark || {
      surah: b.stopSurah,
      ayah: b.stopAyah,
      page: currentPage,
    };

    setBusy(true);
    const closedTel = await closeStudentTelemetrySession(activeStudent, chosen.page, false);
    const nowIso = closedTel?.lastSessionEndedAt || new Date().toISOString();
    const earliestStart =
      activeStudent.recitationStartedAt ||
      closedTel?.sessions?.[0]?.startedAt ||
      null;
    const res = await saveStudentRecitationReview({
      teacherId: currentUser.id,
      studentId: activeStudent.id,
      stopSurah: chosen.surah,
      stopAyah: chosen.ayah,
      stopPage: chosen.page,
      recitationStartedAt: earliestStart,
      recitationEndedAt: nowIso,
      recitationDurationSeconds: closedTel?.totalDurationSeconds ?? null,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    const sName = getSurahMeta(chosen.surah).name;
    onShowToast({
      type: 'success',
      text: `تم حفظ موضع المراجعة للطالب ${activeStudent.name} (سورة ${sName} — آية ${chosen.ayah} — ص ${chosen.page}).`,
    });

    // Advance prompt to next student while keeping reviewed student in sorted turn order
    const curIdx = queue.findIndex((s) => s.id === activeStudent.id);
    if (queue.length > 1 && curIdx >= 0) {
      setPromptIndex((curIdx + 1) % queue.length);
    }
    setActiveStudentId(null);
    await onRefresh();
  };

  const handleSendToExam = async () => {
    if (!activeStudent) return;
    setBusy(true);
    const closedTel = await closeStudentTelemetrySession(activeStudent, currentPage, true);
    const endedAt = closedTel?.lastSessionEndedAt || new Date().toISOString();
    const earliestStart =
      activeStudent.recitationStartedAt ||
      closedTel?.sessions?.[0]?.startedAt ||
      null;
    const res = await sendStudentToCommitteeExam({
      complexId,
      teacherId: currentUser.id,
      teacherName: currentUser.name,
      halqaName: tempHalqaName || 'الحلقة',
      student: activeStudent,
      recitationStartedAt: earliestStart,
      recitationEndedAt: endedAt,
      recitationDurationSeconds: closedTel?.totalDurationSeconds ?? null,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    const destLabel = res.data?.committeeName
      ? `إلى لجنة ${res.data.committeeName}`
      : 'إلى لجنة الاختبار';
    const compText = res.data?.compensatedStudentName
      ? ` كما تم توجيه مهمة لنقل الطالب «${res.data.compensatedStudentName}» لتعويض حلقتك.`
      : '';

    onShowToast({
      type: 'success',
      text: `تم إرسال الطالب «${activeStudent.name}» ${destLabel} وإشعار الإداريين بنقله.${compText}`,
    });
    setActiveStudentId(null);
    await onRefresh();
  };

  const pageSurahHeaderLabel = useMemo(() => {
    if (pageAyahs.length === 0) return `صفحة ${currentPage}`;
    const names = Array.from(
      new Set(pageAyahs.map((a) => getSurahMeta(a.surahNumber).name))
    );
    return names.map((n) => `سورة ${n}`).join(' • ');
  }, [pageAyahs, currentPage]);

  const currentJuz = useMemo(
    () => pageAyahs[0]?.juz || getJuzForPage(currentPage),
    [pageAyahs, currentPage]
  );

  const fontSizeClass =
    fontScale === 'xl'
      ? 'text-[26px] sm:text-[31px] leading-[2.65]'
      : fontScale === 'md'
      ? 'text-[18px] sm:text-[21px] leading-[2.45]'
      : 'text-[22px] sm:text-[26px] leading-[2.55]';

  return (
    <div className="flex flex-col gap-5">
      {/* Turn Prompt & Sorted Queue (Least -> Most) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col justify-between gap-4">
          {promptStudent ? (
            <>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body-sm text-light-primary font-label">
                    الدور الحالي (من الأقل للأكثر)
                  </span>
                  <span className="text-label-sm font-mono text-light-on-surface-variant">
                    {promptIndex + 1} / {queue.length}
                  </span>
                </div>
                <h2 className="font-headline text-title-md text-light-on-surface mt-1.5">
                  هل الطالب {promptStudent.name} جاهز؟
                </h2>
                {(() => {
                  const b = resolveStudentBounds(promptStudent);
                  const amt = formatMushafAmount(b.pagesCount).label;
                  return (
                    <div className="text-body-sm text-light-on-surface-variant mt-1 flex flex-col gap-0.5">
                      <span>
                        المقرر: <strong className="text-light-primary">{amt}</strong> (ص{' '}
                        {b.startPage} إلى ص {b.endPage})
                      </span>
                      {promptStudent.failedParts && promptStudent.failedParts.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-light-error-container text-light-on-error-container font-label text-[12px] self-start mt-0.5">
                          عائد من اللجنة — مراجعة المتعثر فيه فقط: {promptStudent.failedParts.join('، ')}
                        </span>
                      )}
                      {b.hasResumeBookmark && (
                        <span className="text-warning font-label">
                          يكمل من: سورة {getSurahMeta(b.stopSurah).name} — آية {b.stopAyah} (ص{' '}
                          {b.stopPage})
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startRecitingStudent(promptStudent)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]">menu_book</span>
                  <span>جاهز (فتح المصحف)</span>
                </button>
                <button
                  type="button"
                  disabled={busy || queue.length < 2}
                  onClick={handleSkipNotReady}
                  className="px-3.5 py-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant font-label text-label-md hover:border-light-primary disabled:opacity-50"
                >
                  غير جاهز (التالي)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePullBusyHalqaStudent}
                  title="سحب طالب غير مبدوء من حلقة مضغوطة لتفرغك"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-sm bg-warning-container/70 text-on-warning-container border border-warning/30 font-label text-label-md hover:bg-warning-container disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[17px]">transfer_within_a_station</span>
                  <span>لا أحد جاهز — استدعاء طالب من حلقة مضغوطة</span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center text-center py-4 gap-2.5">
              <span
                className={`material-symbols-outlined text-[36px] ${
                  returningToHalqaStudents.length > 0 ? 'text-warning animate-pulse' : 'text-success'
                }`}
              >
                {returningToHalqaStudents.length > 0 ? 'directions_walk' : 'check_circle'}
              </span>
              <h2 className="font-headline text-title-md text-light-on-surface">
                {returningToHalqaStudents.length > 0
                  ? 'جاري إرجاع طالب متعثر إلى حلقتك'
                  : 'تم إرسال جميع الطلاب للاختبار'}
              </h2>
              <p className="text-body-sm text-light-on-surface-variant">
                {returningToHalqaStudents.length > 0
                  ? `جاري نقل ${returningToHalqaStudents.length} طالب عائد من اللجنة — سيظهر في الطابور فور تسليم الإداري.`
                  : transferringStudents.length > 0
                  ? `يتبقى استلام ${transferringStudents.length} طالب من الإداري للجنة الاختبار.`
                  : 'بارك الله في جهودك — لا يوجد طلاب في الانتظار حالياً.'}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={handlePullBusyHalqaStudent}
                className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-warning-container/80 text-on-warning-container border border-warning/30 font-label text-label-md hover:bg-warning-container disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[18px]">transfer_within_a_station</span>
                <span>لا أحد جاهز — استقبال طالب من حلقة مضغوطة</span>
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-2 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-headline text-title-md text-light-on-surface">
              طابور الحلقة (الأقل مقداراً أولاً — {queue.length} متبقٍ • {remainingJuz} ج)
            </h3>
            <span className="text-label-sm font-label text-success">
              أُرسل للجان: <strong className="font-mono">{completedCount}</strong> (تسليم مؤكد:{' '}
              <strong className="font-mono">{arrivedOrTestedStudents.length}</strong>)
            </span>
          </div>

          {queue.length === 0 ? (
            <div className="p-4 rounded-sm bg-success-container/60 text-on-success-container text-label-md">
              لا يوجد طلاب في طابور التسميع حالياً.
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[210px] overflow-y-auto pr-0.5">
              {queue.map((stu, idx) => {
                const b = resolveStudentBounds(stu);
                const amt = formatMushafAmount(b.pagesCount).label;
                const isRecitingNow = activeStudent?.id === stu.id;
                const isPrompted = idx === promptIndex;

                return (
                  <div
                    key={stu.id}
                    onClick={() => {
                      setPromptIndex(idx);
                      void startRecitingStudent(stu);
                    }}
                    className={`p-2.5 rounded-sm border flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isRecitingNow
                        ? 'border-success bg-success-container/40'
                        : isPrompted
                        ? 'border-light-primary bg-info-container/25'
                        : 'border-light-outline-variant bg-light-surface-container-low hover:border-light-primary/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-mono text-[11px] flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <strong className="font-title text-body-md text-light-on-surface truncate block">
                          {stu.name}
                        </strong>
                        <span className="text-[12px] text-light-on-surface-variant block truncate">
                          {amt} • ص {b.startPage}–{b.endPage}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isRecitingNow ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-success text-on-success font-label text-label-sm">
                          يسمّع الآن
                        </span>
                      ) : stu.failedParts && stu.failedParts.length > 0 ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-sm">
                          مراجعة متعثر ({stu.failedParts.join('، ')})
                        </span>
                      ) : b.hasResumeBookmark ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                          مراجعة (ص {b.stopPage} آية {b.stopAyah})
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm">
                          {isPrompted ? 'عليه الدور' : 'في الدور'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(outgoingCommitteeTransfers.length > 0 ||
            incomingCompensationTransfers.length > 0 ||
            returningToHalqaStudents.length > 0 ||
            arrivedOrTestedStudents.length > 0) && (
            <div className="pt-2 border-t border-light-outline-variant flex flex-wrap gap-1.5">
              {returningToHalqaStudents.map((st) => (
                <span
                  key={st.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container text-[11px] font-label animate-pulse"
                >
                  <span className="material-symbols-outlined text-[14px]">directions_walk</span>
                  <span>
                    {st.name}: جاري النقل إلى {st.assignedCommittee || `حلقة ${tempHalqaName || 'الحلقة'}`} (عائد لمراجعة:{' '}
                    {st.failedParts?.join('، ') || 'المتعثر'})
                  </span>
                </span>
              ))}
              {outgoingCommitteeTransfers.map((st) => (
                <span
                  key={st.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container text-[11px] font-label"
                >
                  <span className="material-symbols-outlined text-[14px]">directions_walk</span>
                  <span>
                    {st.name}: جاري النقل إلى لجنة {st.assignedCommittee || 'الاختبار'}
                  </span>
                </span>
              ))}
              {incomingCompensationTransfers.map((st) => (
                <span
                  key={st.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-info-container text-on-info-container text-[11px] font-label"
                >
                  <span className="material-symbols-outlined text-[14px]">swap_horiz</span>
                  <span>
                    {st.name}: قادم لتعويض {st.assignedCommittee || `حلقة ${tempHalqaName}`}
                  </span>
                </span>
              ))}
              {arrivedOrTestedStudents.map((st) => (
                <span
                  key={st.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-success-container text-on-success-container text-[11px] font-label"
                >
                  <span className="material-symbols-outlined text-[14px]">check_circle</span>
                  <span>
                    {st.name}: {st.hasTested ? 'أتم الاختبار' : `وصل إلى لجنة ${st.assignedCommittee || 'الاختبار'}`}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Authentic 604-Page Uthmani Mushaf Viewer */}
      <AnimatePresence mode="wait">
        {activeStudent && activeBounds ? (
          <motion.section
            key={activeStudent.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-6 flex flex-col gap-4"
          >
            {/* Active Student Live Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                    <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                    <span>تسميع مباشر (ظاهر للإداريين)</span>
                  </span>
                  <span className="text-body-sm font-label text-light-primary">
                    {activeStudent.name}
                  </span>
                </div>
                <h2 className="font-headline text-title-md text-light-on-surface mt-1">
                  {pageSurahHeaderLabel} — صفحة {currentPage} (الجزء {currentJuz})
                </h2>
                <p className="text-body-sm text-light-on-surface-variant">
                  الآيات المقررة للطالب مظلّلة تلقائياً • انقر مرتين على الآية التي وقف عندها الطالب لتحديدها
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const tel = getStudentTelemetry(activeStudent);
                  const activeSecs = tel.activeSessionStartedAt
                    ? Math.max(
                        0,
                        Math.floor(
                          (clockMs - new Date(tel.activeSessionStartedAt).getTime()) / 1000
                        )
                      )
                    : 0;
                  const totalSecs = tel.totalDurationSeconds + activeSecs;
                  const pagesCount = tel.totalPagesRecited;
                  const minPerPage =
                    pagesCount > 0 && totalSecs > 0
                      ? Number((totalSecs / 60 / pagesCount).toFixed(1))
                      : activeSecs >= 20
                      ? Number((activeSecs / 60).toFixed(1))
                      : null;
                  const isFastPace =
                    minPerPage === null || minPerPage <= PACE_THRESHOLD_MINUTES_PER_PAGE;

                  return (
                    <>
                      <span className="px-3 py-1 rounded-full bg-info-container text-on-info-container font-mono text-label-sm tabular-nums">
                        الأوجه المسمّعة: {pagesCount}
                      </span>
                      <span
                        className={`px-3 py-1 rounded-full font-mono text-label-sm tabular-nums ${
                          isFastPace
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-light-error-container text-light-on-error-container'
                        }`}
                      >
                        الجلسة: {formatSecondsClock(activeSecs)}
                        {minPerPage !== null ? ` • ${minPerPage} د/وجه` : ''}
                      </span>
                    </>
                  );
                })()}
                {stopMark && (
                  <span className="px-3 py-1.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                    نقطة الوقوف: {getSurahMeta(stopMark.surah).name} ({stopMark.ayah}) • ص{' '}
                    {stopMark.page}
                  </span>
                )}
                <div className="inline-flex items-center rounded-sm border border-light-outline-variant overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setFontScale((s) => (s === 'xl' ? 'lg' : s === 'lg' ? 'md' : 'md'))
                    }
                    className="px-2.5 py-1 bg-light-surface-container-low text-label-md font-label hover:bg-light-surface-container"
                    title="تصغير الخط"
                  >
                    أ-
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFontScale((s) => (s === 'md' ? 'lg' : s === 'lg' ? 'xl' : 'xl'))
                    }
                    className="px-2.5 py-1 bg-light-surface-container-low text-label-md font-label border-r border-light-outline-variant hover:bg-light-surface-container"
                    title="تكبير الخط"
                  >
                    أ+
                  </button>
                </div>
              </div>
            </div>

            {/* Page Navigation Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2">
              <button
                type="button"
                disabled={currentPage <= 1 || loadingPage}
                onClick={() => handleTurnPage(currentPage - 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-md hover:border-light-primary disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                <span>الصفحة السابقة</span>
              </button>

              <div className="flex items-center gap-2 text-body-sm font-label">
                <span>صفحة</span>
                <input
                  type="number"
                  min={1}
                  max={604}
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const num = Number(pageInput);
                      if (Number.isFinite(num) && num >= 1 && num <= 604) {
                        void handleTurnPage(num);
                      }
                    }
                  }}
                  onBlur={() => {
                    const num = Number(pageInput);
                    if (Number.isFinite(num) && num >= 1 && num <= 604 && num !== currentPage) {
                      void handleTurnPage(num);
                    } else {
                      setPageInput(String(currentPage));
                    }
                  }}
                  aria-label="رقم الصفحة"
                  className="w-16 text-center rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1 font-mono text-body-sm"
                />
                <span className="text-light-on-surface-variant">من 604</span>
                {currentPage !== activeBounds.stopPage && (
                  <button
                    type="button"
                    onClick={() => {
                      targetScrollAyahKeyRef.current = `${activeBounds.stopSurah}:${activeBounds.stopAyah}`;
                      void handleTurnPage(activeBounds.stopPage);
                    }}
                    className="text-label-sm text-light-primary underline mr-1"
                  >
                    العودة لموضع الطالب
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={currentPage >= 604 || loadingPage}
                onClick={() => handleTurnPage(currentPage + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-md hover:border-light-primary disabled:opacity-40"
              >
                <span>الصفحة التالية</span>
                <span className="material-symbols-outlined text-[18px]">chevron_left</span>
              </button>
            </div>

            {/* Ornate Mushaf Page Frame */}
            <div className="rounded-md bg-[#FCF9F0] border-2 border-[#D4C7A6] shadow-inner p-4 sm:p-7 min-h-[420px] flex flex-col justify-between">
              {/* Top page metadata row */}
              <div className="flex items-center justify-between text-[12px] text-[#6B5B3E] font-label border-b border-[#E3D8BC] pb-2 mb-4">
                <span>الجزء {toArabicIndicDigits(currentJuz)}</span>
                <span>{pageSurahHeaderLabel}</span>
              </div>

              {loadingPage ? (
                <div className="flex-1 flex flex-col items-center justify-center py-16 gap-2 text-[#6B5B3E]">
                  <span className="material-symbols-outlined text-[32px] animate-spin">
                    progress_activity
                  </span>
                  <span className="font-label text-label-md">جارٍ تحميل الصفحة...</span>
                </div>
              ) : (
                <div
                  dir="rtl"
                  className={`font-quran ${fontSizeClass} text-[#1A1610] text-justify select-none`}
                >
                  {pageAyahs.map((ayah) => {
                    const key = `${ayah.surahNumber}:${ayah.numberInSurah}`;
                    const meta = getSurahMeta(ayah.surahNumber);
                    const isFirstAyahOfSurah = ayah.numberInSurah === 1;
                    const inStudentRange = isAyahInRange(
                      ayah.surahNumber,
                      ayah.numberInSurah,
                      activeBounds.startSurah,
                      activeBounds.startAyah,
                      activeBounds.endSurah,
                      activeBounds.endAyah
                    );
                    const isStopPoint =
                      stopMark?.surah === ayah.surahNumber &&
                      stopMark?.ayah === ayah.numberInSurah;
                    const displayText = cleanAyahDisplayText(ayah);

                    return (
                      <React.Fragment key={key}>
                        {isFirstAyahOfSurah && (
                          <div className="my-4 block text-center">
                            <div className="inline-block w-full py-2 px-4 rounded-sm bg-[#EFE6CE] border border-[#C9B78A] text-[#004352] font-headline text-title-md">
                              سُورَةُ {meta.name}
                            </div>
                            {meta.hasBismillah && (
                              <div className="mt-2.5 text-[22px] sm:text-[26px] text-[#1A1610] leading-relaxed">
                                {UTHMANI_BISMILLAH}
                              </div>
                            )}
                          </div>
                        )}

                        <span
                          ref={(node) => {
                            if (node) ayahRefs.current.set(key, node);
                            else ayahRefs.current.delete(key);
                          }}
                          onDoubleClick={() => handleMarkAyah(ayah)}
                          onClick={() => handleAyahTouchOrClick(ayah)}
                          title="انقر مرتين لتحديد موضع الوقوف"
                          className={`inline cursor-pointer rounded px-0.5 transition-colors ${
                            isStopPoint
                              ? 'bg-[#FFE1A8] border-b-2 border-[#004352] text-[#191C1D]'
                              : inStudentRange
                              ? 'bg-[#D6EEF5]/70 hover:bg-[#C4E6F0]'
                              : 'hover:bg-[#EFE8D5]/70'
                          }`}
                        >
                          {displayText}{' '}
                          <span className="text-[#0F5C6E] text-[0.82em] mx-0.5 whitespace-nowrap">
                            ﴿{toArabicIndicDigits(ayah.numberInSurah)}﴾
                          </span>{' '}
                        </span>
                      </React.Fragment>
                    );
                  })}
                </div>
              )}

              {/* Bottom centered Arabic page number */}
              <div className="mt-6 pt-2 border-t border-[#E3D8BC] flex items-center justify-center">
                <span className="px-4 py-0.5 rounded-full bg-[#EFE6CE] border border-[#C9B78A] text-[#5C4B2C] font-label text-label-md">
                  {toArabicIndicDigits(currentPage)}
                </span>
              </div>
            </div>

            {/* Bottom Actions: Review (Save Bookmark) vs Send to Exam */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-light-outline-variant">
              <span className="text-body-sm text-light-on-surface-variant">
                عند «مراجعة» يُحفظ موضع الآية والصفحة ليكمل الطالب منه في دوره القادم، وعند «إرسال للاختبار» يُطلب من الإداري نقله للجنة.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveReview}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-warning-container text-on-warning-container border border-warning/30 font-label text-label-md hover:opacity-95 disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]">bookmark_add</span>
                  <span>مراجعة (حفظ الموضع)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSendToExam}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]">send</span>
                  <span>إرسال للاختبار</span>
                </button>
              </div>
            </div>
          </motion.section>
        ) : (
          <motion.section
            key="mushaf-idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="bg-light-surface-container-lowest/95 border border-dashed border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2"
          >
            <span className="material-symbols-outlined text-[42px] text-light-primary/70">
              auto_stories
            </span>
            <h3 className="font-headline text-title-md text-light-on-surface">
              اختر طالباً أو اضغط «جاهز (فتح المصحف)» لبدء التسميع
            </h3>
            <p className="text-body-sm text-light-on-surface-variant max-w-md">
              سيفتح المصحف تلقائياً على الصفحة والآية التي سيبدأ منها الطالب (أو آخر آية وقف عندها في المراجعة) مع تظليل مقرره كاملاً.
            </p>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
};
