import {
  findSurahByName,
  formatPageSurahHint,
  getJuzForPage,
  getSurahMeta,
  MADINAH_JUZ,
} from './madinahMushafData';

export const SAHABA_HALQA_NAMES: string[] = [
  'أبو بكر الصديق',
  'عمر بن الخطاب',
  'عثمان بن عفان',
  'علي بن أبي طالب',
  'طلحة بن عبيد الله',
  'الزبير بن العوام',
  'عبد الرحمن بن عوف',
  'سعد بن أبي وقاص',
  'سعيد بن زيد',
  'أبو عبيدة بن الجراح',
  'بلال بن رباح',
  'سلمان الفارسي',
  'صهيب الرومي',
  'عمار بن ياسر',
  'خالد بن الوليد',
  'عمرو بن العاص',
  'عبد الله بن مسعود',
  'عبد الله بن عباس',
  'عبد الله بن عمر',
  'عبد الله بن عمرو',
  'معاذ بن جبل',
  'أبي بن كعب',
  'زيد بن ثابت',
  'أبو ذر الغفاري',
  'أبو الدرداء',
  'أبو هريرة',
  'أنس بن مالك',
  'جابر بن عبد الله',
  'حذيفة بن اليمان',
  'مصعب بن عمير',
  'حمزة بن عبد المطلب',
  'جعفر بن أبي طالب',
  'زيد بن حارثة',
  'أسامة بن زيد',
  'سعد بن معاذ',
  'سعد بن عبادة',
  'أبو أيوب الأنصاري',
  'أبو موسى الأشعري',
  'البراء بن مالك',
  'النعمان بن مقرن',
  'ثابت بن قيس',
  'حسان بن ثابت',
  'عمران بن حصين',
  'المقداد بن الأسود',
  'خباب بن الأرت',
  'عثمان بن مظعون',
  'الأرقم بن أبي الأرقم',
  'سهيل بن عمرو',
  'عكرمة بن أبي جهل',
  'عبادة بن الصامت',
  'أبو سعيد الخدري',
  'سلمة بن الأكوع',
  'جندب بن عبد الله',
  'الطفيل بن عمرو',
  'ضرار بن الأزور',
  'القعقاع بن عمرو',
  'المثنى بن حارثة',
  'أبو طلحة الأنصاري',
  'البراء بن عازب',
  'كعب بن مالك',
  'مرارة بن الربيع',
  'هلال بن أمية',
  'أبو لبابة الأنصاري',
  'خبيب بن عدي',
  'زيد بن الدثنة',
  'عاصم بن ثابت',
  'سالم مولى أبي حذيفة',
  'أبو حذيفة بن عتبة',
  'أبو سلمة بن عبد الأسد',
  'عامر بن فهيرة',
  'سراقة بن مالك',
  'تميم الداري',
  'عدي بن حاتم',
  'جرير بن عبد الله',
  'واثلة بن الأسقع',
  'أبو أمامة الباهلي',
  'شداد بن أوس',
  'أبو برزة الأسلمي',
  'سمرة بن جندب',
  'عقبة بن عامر',
  'معاوية بن أبي سفيان',
  'المغيرة بن شعبة',
  'يزيد بن أبي سفيان',
  'شرحبيل بن حسنة',
  'أبو دجانة الأنصاري',
  'حاطب بن أبي بلتعة',
  'سعيد بن عامر',
  'عمير بن وهب',
  'عمير بن سعد',
  'فروة بن مسيك',
  'الأشعث بن قيس',
  'قيس بن سعد',
  'محمد بن مسلمة',
  'رافع بن خديج',
  'سهل بن سعد',
  'أبو قتادة الأنصاري',
  'نعيم بن مسعود',
  'أبو جندل',
  'عبد الله بن رواحة',
  'أبو دجانة سماك',
];

export function parseJuzCount(track?: string | null): number {
  if (!track) return 5;
  const trimmed = track.trim();
  if (!trimmed) return 5;

  // TeacherNominations stores "<surah range> — <amount>": prioritize the amount clause!
  const dashIdx = trimmed.indexOf('—');
  const focus = dashIdx >= 0 ? trimmed.slice(dashIdx + 1).trim() : trimmed;

  if (/كامل|القرآن كاملاً|30\s*جزء/i.test(focus)) return 30;

  // Explicit Juz range: "من الجزء 8 إلى 12" or "الأجزاء 1-5" -> count of juz in range
  const juzRange = focus.match(
    /(?:الجزء|الأجزاء|جزء)\s*(\d+)\s*(?:إلى|الى|حتى|-|–)\s*(\d+)/
  );
  if (juzRange) {
    const a = Math.max(1, Math.min(30, Number(juzRange[1])));
    const b = Math.max(1, Math.min(30, Number(juzRange[2])));
    return Math.max(1, Math.abs(b - a) + 1);
  }

  // "الجزء 30" or "الجزء 8" -> 1 Juz
  if (/^(?:من\s*)?(?:الجزء|جزء)\s*\d+$/.test(focus)) {
    return 1;
  }

  // Explicit Juz count: "جزآن", "جزء واحد", "5 أجزاء"
  const explicitJuzNum = focus.match(/(\d+)\s*(?:أجزاء|جزءاً|جزءًا|جزء)/);
  if (explicitJuzNum) {
    const val = Number(explicitJuzNum[1]);
    if (Number.isFinite(val) && val >= 1) return Math.min(30, val);
  }
  if (/جزآن|جزئين/.test(focus)) return 2;
  if (/جزء\s*واحد|^جزء\s+و/.test(focus)) return 1;

  // Explicit Pages count: "12 وجهاً" / "7 أوجه"
  const pagesMatch = focus.match(/(\d+)\s*(?:أوجه|وجهاً|وجها|وجه|صفح)/);
  if (pagesMatch) {
    const p = Number(pagesMatch[1]);
    if (Number.isFinite(p) && p >= 1) return Math.max(1, Math.min(30, Math.round(p / 20)));
  }
  if (/وجهان/.test(focus)) return 1;
  if (/وجه\s*واحد/.test(focus)) return 1;

  if (/عم|تبارك|جزء\s*1/.test(focus)) return 1;
  if (/نصف/.test(focus)) return 15;
  if (/ربع/.test(focus)) return 8;

  // Only fall back to standalone numeric match if not inside Surah ayah parentheses
  if (!/\([^)]*\d+[^)]*\)/.test(focus)) {
    const match = focus.match(/(\d+)/);
    if (match) {
      const val = Number(match[1]);
      if (Number.isFinite(val) && val >= 1 && val <= 30) return val;
    }
  }
  return 5;
}

export const FOUR_IMAMS_COMMITTEE_NAMES: string[] = [
  'لجنة الإمام أبو حنيفة',
  'لجنة الإمام مالك',
  'لجنة الإمام الشافعي',
  'لجنة الإمام أحمد بن حنبل',
];

export function pickNextImamCommitteeName(usedNames: Set<string>): string {
  for (const name of FOUR_IMAMS_COMMITTEE_NAMES) {
    if (!usedNames.has(name.trim().toLowerCase())) {
      usedNames.add(name.trim().toLowerCase());
      return name;
    }
  }
  let round = 2;
  while (round < 200) {
    for (const base of FOUR_IMAMS_COMMITTEE_NAMES) {
      const candidate = `${base} (${round})`;
      if (!usedNames.has(candidate.toLowerCase())) {
        usedNames.add(candidate.toLowerCase());
        return candidate;
      }
    }
    round++;
  }
  const fallback = `لجنة الإمام (${usedNames.size + 1})`;
  usedNames.add(fallback.toLowerCase());
  return fallback;
}

export const GHAZAWAT_COMMITTEE_NAMES: string[] = FOUR_IMAMS_COMMITTEE_NAMES;

export interface ParsedTrackPlan {
  mode: 'juz' | 'pages';
  units: { key: string; label: string; juzNumber: number; pageNumber?: number }[];
}

export interface TrackPlanHints {
  planStartSurah?: number | null;
  planEndSurah?: number | null;
  planStartPage?: number | null;
  planEndPage?: number | null;
  planPagesCount?: number | null;
}

function inferPageSpanFromTrack(
  raw: string,
  hints?: TrackPlanHints
): { startPage: number; endPage: number; pagesCount: number } | null {
  if (
    typeof hints?.planStartPage === 'number' &&
    hints.planStartPage >= 1 &&
    hints.planStartPage <= 604
  ) {
    const sPage = hints.planStartPage;
    const ePage =
      typeof hints.planEndPage === 'number' && hints.planEndPage >= sPage
        ? Math.min(604, hints.planEndPage)
        : typeof hints.planPagesCount === 'number' && hints.planPagesCount >= 1
        ? Math.min(604, sPage + hints.planPagesCount - 1)
        : sPage;
    const count =
      typeof hints.planPagesCount === 'number' && hints.planPagesCount >= 1
        ? hints.planPagesCount
        : Math.max(1, ePage - sPage + 1);
    return { startPage: sPage, endPage: ePage, pagesCount: count };
  }

  if (typeof hints?.planStartSurah === 'number' && hints.planStartSurah >= 1) {
    const sMeta = getSurahMeta(hints.planStartSurah);
    const eMeta =
      typeof hints.planEndSurah === 'number' && hints.planEndSurah >= 1
        ? getSurahMeta(hints.planEndSurah)
        : sMeta;
    const sPage = sMeta.startPage;
    const count =
      typeof hints.planPagesCount === 'number' && hints.planPagesCount >= 1
        ? hints.planPagesCount
        : Math.max(1, eMeta.endPage - sPage + 1);
    return {
      startPage: sPage,
      endPage: Math.min(604, sPage + count - 1),
      pagesCount: count,
    };
  }

  // Try resolving Surah name directly from track text, e.g. "سورة الأعراف (1 إلى 50)" or "من الأعراف (1) إلى الأنفال"
  const beforeDash = raw.split('—')[0] || raw;
  const surahTextMatch = beforeDash.match(/(?:من\s+سورة|سورة|من)\s+([^\d(—–]+)/);
  const foundSurah = surahTextMatch ? findSurahByName(surahTextMatch[1]) : findSurahByName(beforeDash);

  const amountPart = raw.includes('—') ? raw.split('—').slice(1).join(' ') : raw;
  const pageCountMatch = amountPart.match(/(\d+)\s*(?:أوجه|وجهاً|وجها|وجه|صفح)/);
  const parsedPageCount = pageCountMatch ? Number(pageCountMatch[1]) : null;

  if (foundSurah) {
    const sPage = foundSurah.startPage;
    const endSurahMatch = beforeDash.match(/إلى\s+(?:سورة\s+)?([^\d(—–]+)/);
    const foundEnd = endSurahMatch ? findSurahByName(endSurahMatch[1]) : null;
    const spanPages = foundEnd && foundEnd.endPage >= sPage ? foundEnd.endPage - sPage + 1 : 5;
    const count = parsedPageCount || Math.min(20, Math.max(1, spanPages));
    return {
      startPage: sPage,
      endPage: Math.min(604, sPage + count - 1),
      pagesCount: count,
    };
  }

  return null;
}

/**
 * Parses a student's track & optional Mushaf plan metadata into structured exam units.
 * Uses canonical Surah/Page/Juz metadata and prevents ayah numbers like "(1 إلى 141)"
 * from being misinterpreted as Juz ranges.
 */
export function parseTrackUnits(
  track?: string | null,
  forcedMode?: 'juz' | 'pages',
  hints?: TrackPlanHints
): ParsedTrackPlan {
  const raw = (track || '').trim();
  const inferredPages =
    typeof hints?.planPagesCount === 'number' && hints.planPagesCount > 0
      ? hints.planPagesCount < 20
      : /وجه|أوجه|وجها|صفح|تحت جزء/.test(raw) && !/جزء/.test(raw);
  const isPages =
    forcedMode === 'pages' || (forcedMode !== 'juz' && inferredPages);

  const span = inferPageSpanFromTrack(raw, hints);

  if (isPages) {
    const amountPart = raw.includes('—') ? raw.split('—').slice(1).join(' ') : raw;
    const explicitPagesMatch = amountPart.match(/(\d+)\s*(?:أوجه|وجهاً|وجها|وجه|صفح)/);
    let startPage = span?.startPage ?? 2;
    let pageCount =
      hints?.planPagesCount && hints.planPagesCount >= 1
        ? hints.planPagesCount
        : explicitPagesMatch
        ? Number(explicitPagesMatch[1])
        : span?.pagesCount ?? 5;

    // If track starts with an explicit Juz range and no Surah was found, start from that Juz's page
    const juzRange = raw.match(
      /(?:الجزء|الأجزاء|جزء)\s*(\d+)\s*(?:إلى|الى|حتى|-|–)\s*(\d+)/
    );
    const singleJuz = raw.match(/(?:الجزء|الأجزاء)\s*(\d+)/);
    if (!span && juzRange) {
      const jStart = Math.max(1, Math.min(30, Number(juzRange[1])));
      const jEnd = Math.max(jStart, Math.min(30, Number(juzRange[2])));
      const jMetaStart = MADINAH_JUZ[jStart - 1];
      const jMetaEnd = MADINAH_JUZ[jEnd - 1];
      if (jMetaStart && jMetaEnd) {
        startPage = jMetaStart.startPage;
        pageCount = jMetaEnd.endPage - jMetaStart.startPage + 1;
      }
    } else if (!span && singleJuz) {
      const jNum = Math.max(1, Math.min(30, Number(singleJuz[1])));
      const jMeta = MADINAH_JUZ[jNum - 1];
      if (jMeta) {
        startPage = jMeta.startPage;
        pageCount = jMeta.endPage - jMeta.startPage + 1;
      }
    }

    const safeCount = Math.max(1, Math.min(40, pageCount));
    const units = Array.from({ length: safeCount }, (_, i) => {
      const p = Math.min(604, startPage + i);
      const j = getJuzForPage(p);
      return {
        key: `page-${p}`,
        label: `الوجه ${i + 1} — ${formatPageSurahHint(p)} (ص ${p})`,
        juzNumber: j,
        pageNumber: p,
      };
    });
    return { mode: 'pages', units };
  }

  // Explicit Juz range: "من الجزء 8 إلى 12", "الأجزاء 1-5"
  const explicitJuzRange = raw.match(
    /(?:الجزء|الأجزاء|جزء)\s*(\d+)\s*(?:إلى|الى|حتى|-|–)\s*(\d+)/
  );
  if (explicitJuzRange) {
    let start = Math.max(1, Math.min(30, Number(explicitJuzRange[1])));
    let end = Math.max(1, Math.min(30, Number(explicitJuzRange[2])));
    if (start > end) [start, end] = [end, start];
    const units = [];
    for (let j = start; j <= end; j++) {
      units.push({ key: `juz-${j}`, label: `الجزء ${j}`, juzNumber: j });
    }
    return { mode: 'juz', units };
  }

  // Plain numeric range ONLY if no Surah/ayah parentheses appear
  if (!/(?:\(|سورة)/.test(raw)) {
    const plainRange = raw.match(/(\d+)\s*(?:إلى|الى|حتى|-|–)\s*(\d+)/);
    if (plainRange) {
      let start = Math.max(1, Math.min(30, Number(plainRange[1])));
      let end = Math.max(1, Math.min(30, Number(plainRange[2])));
      if (start > end) [start, end] = [end, start];
      const units = [];
      for (let j = start; j <= end; j++) {
        units.push({ key: `juz-${j}`, label: `الجزء ${j}`, juzNumber: j });
      }
      return { mode: 'juz', units };
    }
  }

  // Single named Juz: "الجزء 30", "الجزء 8"
  const singleNamedJuz = raw.match(/(?:الجزء|الأجزاء)\s*(\d+)/);
  if (singleNamedJuz) {
    const j = Math.max(1, Math.min(30, Number(singleNamedJuz[1])));
    return { mode: 'juz', units: [{ key: `juz-${j}`, label: `الجزء ${j}`, juzNumber: j }] };
  }

  // If we have exact start/end Mushaf pages (e.g. from TeacherNominations), derive true Juz span!
  if (span) {
    let jStart = getJuzForPage(span.startPage);
    let jEnd = getJuzForPage(span.endPage);
    if (jEnd < jStart) jEnd = jStart;
    const units = [];
    for (let j = jStart; j <= jEnd; j++) {
      units.push({ key: `juz-${j}`, label: `الجزء ${j}`, juzNumber: j });
    }
    return { mode: 'juz', units };
  }

  if (/عمّ|جزء\s*عم|\bعم\b/.test(raw)) {
    return { mode: 'juz', units: [{ key: 'juz-30', label: 'الجزء 30 (عمّ)', juzNumber: 30 }] };
  }
  if (/تبارك/.test(raw)) {
    return { mode: 'juz', units: [{ key: 'juz-29', label: 'الجزء 29 (تبارك)', juzNumber: 29 }] };
  }

  const count = parseJuzCount(raw);
  const clamped = Math.max(1, Math.min(30, count));
  const units = Array.from({ length: clamped }, (_, i) => ({
    key: `juz-${i + 1}`,
    label: `الجزء ${i + 1}`,
    juzNumber: i + 1,
  }));
  return { mode: 'juz', units };
}


