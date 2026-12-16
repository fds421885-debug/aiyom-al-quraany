import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { MosqueRecord, UserProfile } from '../types';
import {
  HonorRollEntry,
  computeHonorRoll,
  formatMinutesSecondsArabic,
  formatMinutesSecondsClock,
} from '../utils/honorRoll';
import { ModalShell } from './ModalShell';

interface HonorRollBoardProps {
  users: UserProfile[];
  mosques?: MosqueRecord[];
  title?: string;
  subtitle?: string;
  maxEntries?: number;
  highlightStudentIds?: string[];
  variant?: 'projector' | 'full' | 'compact';
  showEmptyState?: boolean;
  enableDraw?: boolean;
}

function pickSecureRandomIndex(length: number): number {
  if (length <= 1) return 0;
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] % length;
  }
  return Math.floor(Math.random() * length);
}

const RANK_THEME: Record<
  number,
  {
    cardBg: string;
    cardBorder: string;
    rankBg: string;
    rankText: string;
    nameColor: string;
    scorePill: string;
    medalIcon: string;
  }
> = {
  1: {
    cardBg: 'bg-gradient-to-br from-[#FFFBEB] via-[#FEF3C7]/85 to-[#FFFFFF]',
    cardBorder: 'border-[#F59E0B]/45',
    rankBg: 'bg-[#D97706] text-white shadow-sm',
    rankText: 'المركز الأول',
    nameColor: 'text-[#78350F]',
    scorePill: 'bg-[#D97706] text-white',
    medalIcon: 'workspace_premium',
  },
  2: {
    cardBg: 'bg-gradient-to-br from-[#F0FDF4] via-[#DCFCE7]/75 to-[#FFFFFF]',
    cardBorder: 'border-[#10B981]/40',
    rankBg: 'bg-[#059669] text-white shadow-sm',
    rankText: 'المركز الثاني',
    nameColor: 'text-[#064E3B]',
    scorePill: 'bg-[#059669] text-white',
    medalIcon: 'military_tech',
  },
  3: {
    cardBg: 'bg-gradient-to-br from-[#ECFEFF] via-[#CFFAFE]/70 to-[#FFFFFF]',
    cardBorder: 'border-[#0891B2]/40',
    rankBg: 'bg-[#0E7490] text-white shadow-sm',
    rankText: 'المركز الثالث',
    nameColor: 'text-[#164E63]',
    scorePill: 'bg-[#0E7490] text-white',
    medalIcon: 'award_star',
  },
  4: {
    cardBg: 'bg-gradient-to-br from-[#EEF2FF] via-[#E0E7FF]/70 to-[#FFFFFF]',
    cardBorder: 'border-[#4F46E5]/30',
    rankBg: 'bg-[#4338CA] text-white shadow-sm',
    rankText: 'المركز الرابع',
    nameColor: 'text-[#312E81]',
    scorePill: 'bg-[#4338CA] text-white',
    medalIcon: 'star',
  },
  5: {
    cardBg: 'bg-gradient-to-br from-[#FFF1F2] via-[#FFE4E6]/65 to-[#FFFFFF]',
    cardBorder: 'border-[#E11D48]/30',
    rankBg: 'bg-[#BE123C] text-white shadow-sm',
    rankText: 'المركز الخامس',
    nameColor: 'text-[#881337]',
    scorePill: 'bg-[#BE123C] text-white',
    medalIcon: 'star',
  },
};

function getTheme(rank: number) {
  return (
    RANK_THEME[rank] || {
      cardBg: 'bg-light-surface-container-lowest',
      cardBorder: 'border-light-outline-variant',
      rankBg: 'bg-light-primary text-light-on-primary',
      rankText: `المركز ${rank}`,
      nameColor: 'text-light-on-surface',
      scorePill: 'bg-light-primary/12 text-light-primary',
      medalIcon: 'star',
    }
  );
}

export const HonorRollBoard: React.FC<HonorRollBoardProps> = ({
  users,
  mosques = [],
  title = 'لوحة الشرف',
  subtitle = 'الترتيب التلقائي حسب سرعة التسميع مع الشيخ، وسرعة الاختبار مع اللجنة، ونتيجة الاختبار',
  maxEntries,
  highlightStudentIds = [],
  variant = 'full',
  showEmptyState = true,
  enableDraw = false,
}) => {
  const reducedMotion = useReducedMotion();
  const highlightSet = useMemo(() => new Set(highlightStudentIds), [highlightStudentIds]);

  const allEntries = useMemo<HonorRollEntry[]>(
    () => computeHonorRoll(users, mosques),
    [users, mosques]
  );

  const visibleEntries = useMemo(
    () => (typeof maxEntries === 'number' && maxEntries > 0 ? allEntries.slice(0, maxEntries) : allEntries),
    [allEntries, maxEntries]
  );

  const topTenIds = useMemo(
    () => new Set(allEntries.slice(0, 10).map((e) => e.student.id)),
    [allEntries]
  );

  const entryByStudentId = useMemo(
    () => new Map(allEntries.map((e) => [e.student.id, e])),
    [allEntries]
  );

  const mosqueNameById = useMemo(
    () => new Map(mosques.map((m) => [m.id, m.branchName || m.name])),
    [mosques]
  );

  const eligibleDrawStudents = useMemo(
    () =>
      users.filter(
        (u) =>
          u.role === 'student' &&
          u.isActive !== false &&
          !topTenIds.has(u.id) &&
          (u.hasTested === true ||
            u.attendanceStatus === 'حاضر' ||
            u.attendanceStatus === 'متأخر')
      ),
    [users, topTenIds]
  );

  const [drawnIds, setDrawnIds] = useState<string[]>([]);
  const [drawModalOpen, setDrawModalOpen] = useState(false);
  const [drawRolling, setDrawRolling] = useState(false);
  const [rollingDisplayName, setRollingDisplayName] = useState('');
  const [drawnStudent, setDrawnStudent] = useState<UserProfile | null>(null);
  const [drawEmptyReason, setDrawEmptyReason] = useState<'none' | 'exhausted' | null>(null);
  const drawTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (drawTimerRef.current !== null) {
        window.clearInterval(drawTimerRef.current);
        drawTimerRef.current = null;
      }
    };
  }, []);

  const drawnIdsSet = useMemo(() => new Set(drawnIds), [drawnIds]);
  const remainingDrawPool = useMemo(
    () => eligibleDrawStudents.filter((s) => !drawnIdsSet.has(s.id)),
    [eligibleDrawStudents, drawnIdsSet]
  );

  const startDrawWithPool = (pool: UserProfile[]) => {
    if (drawTimerRef.current !== null) {
      window.clearInterval(drawTimerRef.current);
      drawTimerRef.current = null;
    }

    // Strict safeguard: double-check Top 10 exclusion at draw time
    const safePool = pool.filter((s) => !topTenIds.has(s.id));
    if (safePool.length === 0) {
      setDrawnStudent(null);
      setDrawRolling(false);
      setDrawEmptyReason(eligibleDrawStudents.length === 0 ? 'none' : 'exhausted');
      setDrawModalOpen(true);
      return;
    }

    const winner = safePool[pickSecureRandomIndex(safePool.length)];
    setDrawEmptyReason(null);
    setDrawnStudent(winner);
    setDrawModalOpen(true);

    if (reducedMotion || safePool.length === 1) {
      setDrawRolling(false);
      setRollingDisplayName(winner.name);
      return;
    }

    setDrawRolling(true);
    let ticks = 0;
    const totalTicks = 8;
    setRollingDisplayName(safePool[pickSecureRandomIndex(safePool.length)].name);
    drawTimerRef.current = window.setInterval(() => {
      ticks += 1;
      if (ticks >= totalTicks) {
        if (drawTimerRef.current !== null) {
          window.clearInterval(drawTimerRef.current);
          drawTimerRef.current = null;
        }
        setRollingDisplayName(winner.name);
        setDrawRolling(false);
        return;
      }
      setRollingDisplayName(safePool[pickSecureRandomIndex(safePool.length)].name);
    }, 65);
  };

  const handleOpenDraw = () => {
    startDrawWithPool(remainingDrawPool);
  };

  const handleConfirmDrawn = () => {
    if (drawTimerRef.current !== null) {
      window.clearInterval(drawTimerRef.current);
      drawTimerRef.current = null;
    }
    if (drawnStudent && !drawnIdsSet.has(drawnStudent.id)) {
      setDrawnIds((prev) => [...prev, drawnStudent.id]);
    }
    setDrawRolling(false);
    setDrawModalOpen(false);
    setDrawnStudent(null);
    setDrawEmptyReason(null);
  };

  if (visibleEntries.length === 0 && !showEmptyState && !enableDraw) {
    return null;
  }

  if (variant === 'projector') {
    return (
      <section className="w-full flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-md bg-gradient-to-br from-[#D97706] to-[#F59E0B] text-white flex items-center justify-center shadow-sm">
              <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
                emoji_events
              </span>
            </span>
            <div>
              <h2 className="font-headline text-headline-md sm:text-headline-lg text-light-on-surface">
                {title}
              </h2>
              {subtitle && (
                <p className="text-body-sm sm:text-body-md text-light-on-surface-variant">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {allEntries.length > 0 && (
            <span className="px-3.5 py-1.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-md tabular-nums">
              أفضل {visibleEntries.length} من {allEntries.length} مختبر
            </span>
          )}
        </div>

        {visibleEntries.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[40px] text-light-on-surface-variant/60">
              military_tech
            </span>
            <p className="font-headline text-title-md text-light-on-surface">
              لم تكتمل نتائج الاختبار بعد
            </p>
            <p className="text-body-md text-light-on-surface-variant">
              سيظهر هنا أفضل 5 طلاب تلقائياً فور حصولهم على درجات الاختبار من اللجان.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
            {visibleEntries.map((entry, idx) => {
              const theme = getTheme(entry.rank);
              return (
                <motion.article
                  key={entry.student.id}
                  initial={reducedMotion ? false : { opacity: 0, y: 18, scale: 0.96 }}
                  animate={
                    reducedMotion
                      ? { opacity: 1 }
                      : {
                          opacity: 1,
                          y: [0, -5, 0],
                          scale: 1,
                        }
                  }
                  transition={
                    reducedMotion
                      ? { duration: 0.2 }
                      : {
                          opacity: { duration: 0.45, delay: idx * 0.08 },
                          scale: { duration: 0.45, delay: idx * 0.08 },
                          y: {
                            duration: 3.6 + idx * 0.35,
                            repeat: Infinity,
                            ease: 'easeInOut',
                            delay: idx * 0.22,
                          },
                        }
                  }
                  className={`rounded-lg border p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-sm ${theme.cardBg} ${theme.cardBorder}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-label text-label-md tabular-nums ${theme.rankBg}`}
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        {theme.medalIcon}
                      </span>
                      <span>#{entry.rank}</span>
                    </span>
                    <span className="text-label-sm font-label text-light-on-surface-variant">
                      {theme.rankText}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1 text-center py-1">
                    <h3 className={`font-headline text-title-lg leading-relaxed py-0.5 ${theme.nameColor}`}>
                      {entry.student.name}
                    </h3>
                    <span className="text-body-sm text-light-on-surface-variant leading-relaxed py-0.5 truncate">
                      {entry.mosqueName}
                      {entry.student.track ? ` • ${entry.student.track}` : entry.halqaName !== '—' ? ` • ${entry.halqaName}` : ''}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-black/5 text-center">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-light-on-surface-variant">التسميع</span>
                      <strong className="font-mono text-label-md text-light-on-surface tabular-nums">
                        {formatMinutesSecondsClock(entry.recitationSeconds)}
                      </strong>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-light-on-surface-variant">الاختبار</span>
                      <strong className="font-mono text-label-md text-light-on-surface tabular-nums">
                        {formatMinutesSecondsClock(entry.examSeconds)}
                      </strong>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-light-on-surface-variant">الدرجة</span>
                      <strong className="font-mono text-label-md text-success tabular-nums">
                        {entry.examScore}%
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/5">
                    <span className="text-label-sm font-label text-light-on-surface-variant">
                      النسبة النهائية
                    </span>
                    <span
                      className={`px-3 py-1 rounded-full font-mono text-title-sm font-bold tabular-nums ${theme.scorePill}`}
                    >
                      {entry.finalPercentage}%
                    </span>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
      <div className="px-4 sm:px-5 py-4 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2 bg-gradient-to-l from-[#FFFBEB]/60 via-transparent to-[#F0FDF4]/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-md bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              emoji_events
            </span>
          </span>
          <div className="min-w-0">
            <h2 className="font-headline text-title-md sm:text-headline-sm text-light-on-surface">
              {title}
            </h2>
            {subtitle && (
              <p className="text-body-sm text-light-on-surface-variant truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {allEntries.length > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant tabular-nums shrink-0">
              {typeof maxEntries === 'number' && allEntries.length > maxEntries
                ? `أعلى ${visibleEntries.length} من ${allEntries.length}`
                : `${allEntries.length} ${allEntries.length === 1 ? 'طالب' : 'طلاب'}`}
            </span>
          )}
          {enableDraw && (
            <>
              {drawnIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDrawnIds([])}
                  title="إعادة تصفير قائمة المسحوبين لهذه الجلسة"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    restart_alt
                  </span>
                  <span>إعادة السحب</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenDraw}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 min-h-[38px] rounded-sm bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  casino
                </span>
                <span>سحب</span>
              </button>
            </>
          )}
        </div>
      </div>

      {visibleEntries.length === 0 ? (
        <div className="p-6 text-center text-body-md text-light-on-surface-variant">
          لا توجد درجات مرصودة في لوحة الشرف بعد — يُصنَّف الطالب تلقائياً فور حصوله على درجته في اللجنة.
        </div>
      ) : (
        <div className="p-3 sm:p-4 flex flex-col gap-2.5">
          {visibleEntries.map((entry, idx) => {
            const theme = getTheme(entry.rank);
            const isHighlighted = highlightSet.has(entry.student.id);
            return (
              <motion.div
                key={entry.student.id}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: Math.min(idx * 0.04, 0.3) }}
                className={`rounded-md border px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 transition-shadow ${
                  theme.cardBg
                } ${
                  isHighlighted
                    ? 'ring-2 ring-light-primary/60 border-light-primary'
                    : theme.cardBorder
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span
                    className={`w-9 h-9 rounded-full font-mono text-label-md font-bold flex items-center justify-center shrink-0 tabular-nums ${theme.rankBg}`}
                  >
                    #{entry.rank}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className={`font-headline text-title-sm leading-relaxed py-0.5 truncate ${theme.nameColor}`}>
                        {entry.student.name}
                      </strong>
                      {isHighlighted && (
                        <span className="px-2 py-0.5 rounded-full bg-light-primary text-light-on-primary text-[11px] font-label">
                          أنت
                        </span>
                      )}
                    </div>
                    <span className="text-body-sm text-light-on-surface-variant leading-relaxed py-0.5 block truncate">
                      {entry.mosqueName}
                      {entry.student.track ? ` • ${entry.student.track}` : entry.halqaName !== '—' ? ` • ${entry.halqaName}` : ''}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
                  <div className="px-2.5 py-1 rounded-sm bg-white/80 border border-black/5 text-center">
                    <span className="block text-[10px] text-light-on-surface-variant">
                      مع الشيخ
                    </span>
                    <span
                      className="font-mono text-label-sm font-semibold text-light-on-surface tabular-nums"
                      title={formatMinutesSecondsArabic(entry.recitationSeconds)}
                    >
                      {formatMinutesSecondsClock(entry.recitationSeconds)}
                    </span>
                  </div>

                  <div className="px-2.5 py-1 rounded-sm bg-white/80 border border-black/5 text-center">
                    <span className="block text-[10px] text-light-on-surface-variant">
                      مع اللجنة
                    </span>
                    <span
                      className="font-mono text-label-sm font-semibold text-light-on-surface tabular-nums"
                      title={formatMinutesSecondsArabic(entry.examSeconds)}
                    >
                      {formatMinutesSecondsClock(entry.examSeconds)}
                    </span>
                  </div>

                  <div className="px-2.5 py-1 rounded-sm bg-white/80 border border-black/5 text-center">
                    <span className="block text-[10px] text-light-on-surface-variant">
                      الاختبار
                    </span>
                    <span className="font-mono text-label-sm font-semibold text-success tabular-nums">
                      {entry.examScore}%
                    </span>
                  </div>

                  <div
                    className={`px-3 py-1.5 rounded-full font-mono text-label-md font-bold tabular-nums ${theme.scorePill}`}
                    title="النسبة الإجمالية"
                  >
                    {entry.finalPercentage}%
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {enableDraw && (
        <ModalShell
          open={drawModalOpen}
          title="السحب العشوائي — لوحة الشرف"
          subtitle="اختيار اسم عشوائي من المشاركين خارج قائمة العشرة الأوائل"
          maxWidthClass="max-w-md"
          closeOnBackdropClick={false}
          footer={
            drawEmptyReason === 'exhausted' ? (
              <div className="flex flex-wrap items-center justify-end gap-2 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setDrawnIds([]);
                    startDrawWithPool(eligibleDrawStudents);
                  }}
                  className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low cursor-pointer"
                >
                  بدء جولة سحب جديدة
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDrawn}
                  className="px-6 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md font-semibold hover:bg-light-primary-container cursor-pointer"
                >
                  موافق
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={drawRolling}
                onClick={handleConfirmDrawn}
                className="w-full sm:w-auto px-7 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md font-semibold hover:bg-light-primary-container disabled:opacity-60 cursor-pointer"
              >
                موافق
              </button>
            )
          }
        >
          {drawEmptyReason === 'none' ? (
            <div className="py-5 text-center flex flex-col items-center gap-3">
              <span className="w-12 h-12 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[26px]" aria-hidden="true">
                  info
                </span>
              </span>
              <p className="font-headline text-title-md text-light-on-surface">
                لا يوجد طلاب متاحون للسحب حالياً
              </p>
              <p className="text-body-sm text-light-on-surface-variant leading-relaxed">
                يشترط وجود طلاب حاضرين أو مختبرين خارج قائمة العشرة الأوائل في لوحة الشرف.
              </p>
            </div>
          ) : drawEmptyReason === 'exhausted' ? (
            <div className="py-5 text-center flex flex-col items-center gap-3">
              <span className="w-12 h-12 rounded-full bg-success-container text-on-success-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[26px]" aria-hidden="true">
                  check_circle
                </span>
              </span>
              <p className="font-headline text-title-md text-light-on-surface">
                تم سحب جميع الطلاب المؤهلين خارج العشرة الأوائل
              </p>
              <p className="text-body-sm text-light-on-surface-variant leading-relaxed">
                اضغط «بدء جولة سحب جديدة» لإعادة إتاحة جميع المشاركين غير العشرة الأوائل للسحب من جديد.
              </p>
            </div>
          ) : drawnStudent ? (
            <div className="py-3 flex flex-col items-center text-center gap-4">
              <span className="w-14 h-14 rounded-full bg-gradient-to-br from-[#D97706] to-[#F59E0B] text-white flex items-center justify-center shadow-sm">
                <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
                  {drawRolling ? 'autorenew' : 'celebration'}
                </span>
              </span>

              <div className="w-full rounded-md border border-[#F59E0B]/40 bg-gradient-to-br from-[#FFFBEB] via-[#FEF3C7]/60 to-[#FFFFFF] p-5 flex flex-col items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] font-label text-label-sm">
                  {drawRolling ? 'جارٍ الاختيار العشوائي...' : 'الفائز في السحب العشوائي'}
                </span>
                <strong className="font-headline text-headline-sm sm:text-headline-md text-[#78350F] leading-relaxed py-1">
                  {rollingDisplayName || drawnStudent.name}
                </strong>

                {!drawRolling && (
                  <>
                    <span className="text-body-sm text-light-on-surface-variant">
                      {(drawnStudent.mosqueId && mosqueNameById.get(drawnStudent.mosqueId)) || '—'}
                      {drawnStudent.temporaryHalqaName
                        ? ` • حلقة ${drawnStudent.temporaryHalqaName}`
                        : drawnStudent.halqaName
                        ? ` • ${drawnStudent.halqaName}`
                        : ''}
                      {drawnStudent.track ? ` • ${drawnStudent.track}` : ''}
                    </span>
                    {(() => {
                      const entry = entryByStudentId.get(drawnStudent.id);
                      if (entry) {
                        return (
                          <span className="mt-1 px-3 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface tabular-nums">
                            المركز #{entry.rank} (خارج العشرة الأوائل) • {entry.finalPercentage}%
                          </span>
                        );
                      }
                      return (
                        <span className="mt-1 px-3 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
                          مشارك في اليوم القرآني — خارج العشرة الأوائل
                        </span>
                      );
                    })()}
                  </>
                )}
              </div>
            </div>
          ) : null}
        </ModalShell>
      )}
    </section>
  );
};
