import {
  getJuzForPage,
  getSurahMeta,
  getSurahsInJuz,
  getSurahsOnPage,
  MADINAH_JUZ,
} from '../data/madinahMushafData';
import { LiveExamPassage } from '../types';

export interface QuranAyahItem {
  number: number;
  surahNumber: number;
  surahName: string;
  numberInSurah: number;
  juz: number;
  page: number;
  text: string;
  charCount: number;
}

export interface AdaptiveLengthInfo {
  targetChars: number;
  estimatedLines: number;
  fractionLabel: string;
  pressure: 'comfortable' | 'moderate' | 'tight';
}

export interface QuranQuestionSuggestion {
  key: string;
  previewLabel: string;
  ayahSnippet: string;
  surahName: string;
  ayahNumber: number;
  page: number;
  juz: number;
  buildPassage: (targetChars: number) => LiveExamPassage;
}

const CHARS_PER_MUSHAF_LINE = 38; // Average Uthmani characters (without diacritics) per 15-line Mushaf line
const MIN_LINES = 2; // Hard minimum: 2 lines
const MAX_LINES = 11; // Hard maximum: 3/4 page (~11.25 of 15 lines)
const MIN_CHARS = MIN_LINES * CHARS_PER_MUSHAF_LINE; // ~76 base chars (~120 with tashkeel)
const MAX_CHARS = MAX_LINES * CHARS_PER_MUSHAF_LINE; // ~418 base chars (~680 with tashkeel)

const juzMemoryCache = new Map<number, QuranAyahItem[]>();
const pageMemoryCache = new Map<number, QuranAyahItem[]>();

/** Strip Arabic diacritics only for accurate base-letter length calculation */
export function countBaseArabicChars(text: string): number {
  const cleaned = text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/\s+/g, '');
  return cleaned.length;
}

/**
 * Computes optimal question length (strictly between 2 lines and 3/4 page)
 * based on remaining committee time, waiting queue size, and the committee's
 * self-improving average exam duration per student.
 */
export function computeAdaptiveLength(params: {
  remainingSeconds: number;
  waitingStudentsCount: number;
  avgStudentSeconds: number;
  studentRemainingQuestions: number;
}): AdaptiveLengthInfo {
  const totalStudents = Math.max(1, params.waitingStudentsCount + 1);
  const safeAvg = Math.max(120, params.avgStudentSeconds || 510);
  const neededSeconds = totalStudents * safeAvg;

  if (params.remainingSeconds <= 0) {
    return {
      targetChars: MIN_CHARS,
      estimatedLines: MIN_LINES,
      fractionLabel: 'سطران (الوقت انتهى — الحد الأدنى)',
      pressure: 'tight',
    };
  }

  // Ratio of available time to estimated needed time
  const ratio = params.remainingSeconds / neededSeconds;

  // Also factor per-question time budget for the active student
  const perStudentBudget = params.remainingSeconds / totalStudents;
  const perQuestionSec = perStudentBudget / Math.max(1, params.studentRemainingQuestions);

  let lines: number;
  if (ratio >= 1.35 && perQuestionSec >= 90) {
    lines = MAX_LINES; // ¾ page (never exceed)
  } else if (ratio >= 1.0 && perQuestionSec >= 65) {
    lines = 8; // ~½ page
  } else if (ratio >= 0.72 && perQuestionSec >= 45) {
    lines = 6; // ~⅓-⅖ page
  } else if (ratio >= 0.48 && perQuestionSec >= 30) {
    lines = 4; // ~¼ page
  } else {
    lines = MIN_LINES; // 2 lines minimum
  }

  lines = Math.max(MIN_LINES, Math.min(MAX_LINES, lines));
  const targetChars = lines * CHARS_PER_MUSHAF_LINE;

  let fractionLabel = 'نصف وجه';
  let pressure: AdaptiveLengthInfo['pressure'] = 'moderate';
  if (lines >= 10) {
    fractionLabel = 'ثلاثة أرباع وجه (الحد الأقصى)';
    pressure = 'comfortable';
  } else if (lines >= 7) {
    fractionLabel = 'نصف وجه تقريباً';
    pressure = 'comfortable';
  } else if (lines >= 5) {
    fractionLabel = 'ثُلث وجه تقريباً';
    pressure = 'moderate';
  } else if (lines >= 3) {
    fractionLabel = 'ربع وجه (تسريع ذكي)';
    pressure = 'tight';
  } else {
    fractionLabel = 'سطران (الوقت ضيق — الحد الأدنى)';
    pressure = 'tight';
  }

  return { targetChars, estimatedLines: lines, fractionLabel, pressure };
}

function toWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function canonicalSurahName(surahNumber: number): string {
  return getSurahMeta(surahNumber).name;
}

function buildAyahSnippet(ayah: QuranAyahItem): string {
  const display = cleanAyahDisplayText(ayah);
  const words = toWords(display);
  const snippet = words.slice(0, 7).join(' ');
  const ellipsis = words.length > 7 ? '...' : '';
  return `﴿${snippet}${ellipsis}﴾`;
}

function buildFirstLinePreview(ayah: QuranAyahItem): string {
  const cleanSurah = canonicalSurahName(ayah.surahNumber);
  return `سورة ${cleanSurah} (آية ${ayah.numberInSurah}): ${buildAyahSnippet(ayah)}`;
}

function buildPassageFromIndex(
  ayahs: QuranAyahItem[],
  startIdx: number,
  targetChars: number
): LiveExamPassage {
  const safeTarget = Math.max(MIN_CHARS, Math.min(MAX_CHARS, targetChars));
  const startAyah = ayahs[startIdx];
  const collectedWords: string[] = [];
  let baseChars = 0;
  let endAyahNum = startAyah.numberInSurah;

  for (let i = startIdx; i < ayahs.length; i++) {
    const a = ayahs[i];
    if (i > startIdx && a.surahNumber !== startAyah.surahNumber) break;
    const displayText = cleanAyahDisplayText(a);
    const aWords = toWords(displayText);
    const aChars = countBaseArabicChars(displayText);

    // If even the first ayah is longer than MAX_CHARS, slice cleanly within ¾ page
    if (i === startIdx && aChars > safeTarget + 45) {
      for (const w of aWords) {
        collectedWords.push(w);
        baseChars += countBaseArabicChars(w);
        if (baseChars >= safeTarget) break;
      }
      endAyahNum = a.numberInSurah;
      break;
    }

    collectedWords.push(...aWords, `﴿${toArabicDigits(a.numberInSurah)}﴾`);
    baseChars += aChars;
    endAyahNum = a.numberInSurah;

    if (baseChars >= safeTarget) break;
  }

  const cleanSurah = canonicalSurahName(startAyah.surahNumber);
  const ayahRange =
    endAyahNum === startAyah.numberInSurah
      ? `آية ${startAyah.numberInSurah}`
      : `الآيات ${startAyah.numberInSurah}–${endAyahNum}`;
  const estimatedLines = Math.max(
    MIN_LINES,
    Math.min(MAX_LINES, Math.round(baseChars / CHARS_PER_MUSHAF_LINE))
  );

  return {
    key: `${startAyah.surahNumber}:${startAyah.numberInSurah}`,
    label: `سورة ${cleanSurah} (${ayahRange})`,
    surahName: cleanSurah,
    ayahRange,
    words: collectedWords,
    charCount: baseChars,
    estimatedLines,
  };
}

function toArabicDigits(num: number): string {
  const map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num).replace(/\d/g, (d) => map[Number(d)] || d);
}

interface AlQuranApiAyah {
  number: number;
  text: string;
  numberInSurah: number;
  juz: number;
  page: number;
  surah: { number: number; name: string };
}

function sanitizeAyahItems(items: QuranAyahItem[]): QuranAyahItem[] {
  return items.map((a) => ({
    ...a,
    surahName: canonicalSurahName(a.surahNumber),
    juz: a.juz || getJuzForPage(a.page),
  }));
}

function mapApiAyahs(raw: AlQuranApiAyah[]): QuranAyahItem[] {
  return raw.map((a) => ({
    number: a.number,
    surahNumber: a.surah.number,
    surahName: canonicalSurahName(a.surah.number),
    numberInSurah: a.numberInSurah,
    juz: a.juz || getJuzForPage(a.page),
    page: a.page,
    text: a.text.trim(),
    charCount: countBaseArabicChars(a.text),
  }));
}

/**
 * Fetches full Uthmani text of any Juz (1..30) with localStorage + memory caching
 * and instant offline Uthmani fallback.
 */
export async function fetchJuzUthmani(juzNumber: number): Promise<QuranAyahItem[]> {
  const juz = Math.max(1, Math.min(30, Math.round(juzNumber)));
  if (juzMemoryCache.has(juz)) return juzMemoryCache.get(juz)!;

  const storageKey = `qd_quran_juz_${juz}_v2`;
  try {
    const cached = localStorage.getItem(storageKey);
    if (cached) {
      const parsed = JSON.parse(cached) as QuranAyahItem[];
      if (Array.isArray(parsed) && parsed.length >= 6) {
        const sanitized = sanitizeAyahItems(parsed);
        juzMemoryCache.set(juz, sanitized);
        return sanitized;
      }
    }
  } catch {
    // ignore storage read error
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`https://api.alquran.cloud/v1/juz/${juz}/quran-uthmani`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as { data?: { ayahs?: AlQuranApiAyah[] } };
      if (json?.data?.ayahs && json.data.ayahs.length > 0) {
        const mapped = mapApiAyahs(json.data.ayahs);
        juzMemoryCache.set(juz, mapped);
        try {
          localStorage.setItem(storageKey, JSON.stringify(mapped));
        } catch {
          // ignore quota error
        }
        return mapped;
      }
    }
  } catch {
    // fallback below
  }

  const fb = getFallbackAyahsForJuz(juz);
  juzMemoryCache.set(juz, fb);
  return fb;
}

/**
 * Fetches full Uthmani text of any Mushaf page (1..604) with caching + exact page fallback.
 */
export async function fetchPageUthmani(pageNumber: number): Promise<QuranAyahItem[]> {
  const page = Math.max(1, Math.min(604, Math.round(pageNumber)));
  if (pageMemoryCache.has(page)) return pageMemoryCache.get(page)!;

  const storageKey = `qd_quran_page_${page}_v2`;
  try {
    const cached = localStorage.getItem(storageKey);
    if (cached) {
      const parsed = JSON.parse(cached) as QuranAyahItem[];
      if (Array.isArray(parsed) && parsed.length >= 1) {
        const sanitized = sanitizeAyahItems(parsed);
        pageMemoryCache.set(page, sanitized);
        return sanitized;
      }
    }
  } catch {
    // ignore
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`https://api.alquran.cloud/v1/page/${page}/quran-uthmani`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as { data?: { ayahs?: AlQuranApiAyah[] } };
      if (json?.data?.ayahs && json.data.ayahs.length > 0) {
        const mapped = mapApiAyahs(json.data.ayahs);
        pageMemoryCache.set(page, mapped);
        try {
          localStorage.setItem(storageKey, JSON.stringify(mapped));
        } catch {
          // ignore
        }
        return mapped;
      }
    }
  } catch {
    // fallback below
  }

  // Secondary fallback: if the containing Juz is cached locally, slice the exact page ayahs
  const pageJuz = getJuzForPage(page);
  const memJuz = juzMemoryCache.get(pageJuz);
  if (memJuz) {
    const onPage = memJuz.filter((a) => a.page === page);
    if (onPage.length > 0) return onPage;
  }
  try {
    const cachedJuz = localStorage.getItem(`qd_quran_juz_${pageJuz}_v2`);
    if (cachedJuz) {
      const parsed = sanitizeAyahItems(JSON.parse(cachedJuz) as QuranAyahItem[]);
      const onPage = parsed.filter((a) => a.page === page);
      if (onPage.length > 0) return onPage;
    }
  } catch {
    // ignore
  }

  return getFallbackAyahsForPage(page);
}

/**
 * Generates 6 evenly-distributed, distinct question suggestions (first line only)
 * for the requested Juz or Page, strictly excluding previously used questions.
 */
export function buildSixQuestionSuggestions(
  ayahs: QuranAyahItem[],
  usedKeys: string[],
  seedOffset = 0
): QuranQuestionSuggestion[] {
  if (ayahs.length === 0) return [];
  const usedSet = new Set(usedKeys);

  // Candidate indices excluding used keys
  const eligible: number[] = [];
  for (let i = 0; i < ayahs.length; i++) {
    const k = `${ayahs[i].surahNumber}:${ayahs[i].numberInSurah}`;
    if (!usedSet.has(k) && ayahs[i].charCount >= 12) {
      eligible.push(i);
    }
  }
  const pool = eligible.length >= 6 ? eligible : ayahs.map((_, i) => i).filter((i) => !usedSet.has(`${ayahs[i].surahNumber}:${ayahs[i].numberInSurah}`));
  const finalPool = pool.length > 0 ? pool : ayahs.map((_, i) => i);

  const count = Math.min(6, finalPool.length);
  const pickedIndices: number[] = [];
  const step = Math.max(1, Math.floor(finalPool.length / count));

  for (let s = 0; s < count; s++) {
    const pos = (s * step + seedOffset * 3) % finalPool.length;
    const idx = finalPool[pos];
    if (!pickedIndices.includes(idx)) {
      pickedIndices.push(idx);
    }
  }
  // Top up to 6 if collisions occurred
  for (const idx of finalPool) {
    if (pickedIndices.length >= 6) break;
    if (!pickedIndices.includes(idx)) pickedIndices.push(idx);
  }

  return pickedIndices.map((idx) => {
    const a = ayahs[idx];
    return {
      key: `${a.surahNumber}:${a.numberInSurah}`,
      previewLabel: buildFirstLinePreview(a),
      ayahSnippet: buildAyahSnippet(a),
      surahName: canonicalSurahName(a.surahNumber),
      ayahNumber: a.numberInSurah,
      page: a.page,
      juz: a.juz || getJuzForPage(a.page),
      buildPassage: (targetChars: number) => buildPassageFromIndex(ayahs, idx, targetChars),
    };
  });
}

// ============================================================================
// Offline Uthmani Fallback (Authentic verses across Juz 1..30)
// ============================================================================

const JUZ_FALLBACK_SEEDS: Record<
  number,
  Array<{ surahNumber: number; ayah: number; text: string }>
> = {
  1: [
    { surahNumber: 2, ayah: 1, text: 'الم ذَٰلِكَ الْكِتَابُ لَا رَيْبَ فِيهِ هُدًى لِّلْمُتَّقِينَ الَّذِينَ يُؤْمِنُونَ بِالْغَيْبِ وَيُقِيمُونَ الصَّلَاةَ وَمِمَّا رَزَقْنَاهُمْ يُنفِقُونَ' },
    { surahNumber: 2, ayah: 21, text: 'يَا أَيُّهَا النَّاسُ اعْبُدُوا رَبَّكُمُ الَّذِي خَلَقَكُمْ وَالَّذِينَ مِن قَبْلِكُمْ لَعَلَّكُمْ تَتَّقُونَ الَّذِي جَعَلَ لَكُمُ الْأَرْضَ فِرَاشًا وَالسَّمَاءَ بِنَاءً' },
    { surahNumber: 2, ayah: 30, text: 'وَإِذْ قَالَ رَبُّكَ لِلْمَلَائِكَةِ إِنِّي جَاعِلٌ فِي الْأَرْضِ خَلِيفَةً قَالُوا أَتَجْعَلُ فِيهَا مَن يُفْسِدُ فِيهَا وَيَسْفِكُ الدِّمَاءَ وَنَحْنُ نُسَبِّحُ بِحَمْدِكَ' },
    { surahNumber: 2, ayah: 45, text: 'وَاسْتَعِينُوا بِالصَّبْرِ وَالصَّلَاةِ وَإِنَّهَا لَكَبِيرَةٌ إِلَّا عَلَى الْخَاشِعِينَ الَّذِينَ يَظُنُّونَ أَنَّهُم مُّلَاقُو رَبِّهِمْ وَأَنَّهُمْ إِلَيْهِ رَاجِعُونَ' },
    { surahNumber: 2, ayah: 83, text: 'وَإِذْ أَخَذْنَا مِيثَاقَ بَنِي إِسْرَائِيلَ لَا تَعْبُدُونَ إِلَّا اللَّهَ وَبِالْوَالِدَيْنِ إِحْسَانًا وَذِي الْقُرْبَىٰ وَالْيَتَامَىٰ وَالْمَسَاكِينِ وَقُولُوا لِلنَّاسِ حُسْنًا' },
    { surahNumber: 2, ayah: 124, text: 'وَإِذِ ابْتَلَىٰ إِبْرَاهِيمَ رَبُّهُ بِكَلِمَاتٍ فَأَتَمَّهُنَّ قَالَ إِنِّي جَاعِلُكَ لِلنَّاسِ إِمَامًا قَالَ وَمِن ذُرِّيَّتِي قَالَ لَا يَنَالُ عَهْدِي الظَّالِمِينَ' },
  ],
  8: [
    { surahNumber: 6, ayah: 111, text: 'وَلَوْ أَنَّنَا نَزَّلْنَا إِلَيْهِمُ الْمَلَائِكَةَ وَكَلَّمَهُمُ الْمَوْتَىٰ وَحَشَرْنَا عَلَيْهِمْ كُلَّ شَيْءٍ قُبُلًا مَّا كَانُوا لِيُؤْمِنُوا إِلَّا أَن يَشَاءَ اللَّهُ وَلَٰكِنَّ أَكْثَرَهُمْ يَجْهَلُونَ' },
    { surahNumber: 6, ayah: 122, text: 'أَوَمَن كَانَ مَيْتًا فَأَحْيَيْنَاهُ وَجَعَلْنَا لَهُ نُورًا يَمْشِي بِهِ فِي النَّاسِ كَمَن مَّثَلُهُ فِي الظُّلُمَاتِ لَيْسَ بِخَارِجٍ مِّنْهَا كَذَٰلِكَ زُيِّنَ لِلْكَافِرِينَ مَا كَانُوا يَعْمَلُونَ' },
    { surahNumber: 6, ayah: 141, text: 'وَهُوَ الَّذِي أَنشَأَ جَنَّاتٍ مَّعْرُوشَاتٍ وَغَيْرَ مَعْرُوشَاتٍ وَالنَّخْلَ وَالزَّرْعَ مُخْتَلِفًا أُكُلُهُ وَالزَّيْتُونَ وَالرُّمَّانَ مُتَشَابِهًا وَغَيْرَ مُتَشَابِهٍ' },
    { surahNumber: 6, ayah: 151, text: 'قُلْ تَعَالَوْا أَتْلُ مَا حَرَّمَ رَبُّكُمْ عَلَيْكُمْ أَلَّا تُشْرِكُوا بِهِ شَيْئًا وَبِالْوَالِدَيْنِ إِحْسَانًا وَلَا تَقْتُلُوا أَوْلَادَكُم مِّنْ إِمْلَاقٍ نَّحْنُ نَرْزُقُكُمْ وَإِيَّاهُمْ' },
    { surahNumber: 7, ayah: 1, text: 'المص كِتَابٌ أُنزِلَ إِلَيْكَ فَلَا يَكُن فِي صَدْرِكَ حَرَجٌ مِّنْهُ لِتُنذِرَ بِهِ وَذِكْرَىٰ لِلْمُؤْمِنِينَ اتَّبِعُوا مَا أُنزِلَ إِلَيْكُم مِّن رَّبِّكُمْ' },
    { surahNumber: 7, ayah: 26, text: 'يَا بَنِي آدَمَ قَدْ أَنزَلْنَا عَلَيْكُمْ لِبَاسًا يُوَارِي سَوْآتِكُمْ وَرِيشًا وَلِبَاسُ التَّقْوَىٰ ذَٰلِكَ خَيْرٌ ذَٰلِكَ مِنْ آيَاتِ اللَّهِ لَعَلَّهُمْ يَذَّكَّرُونَ' },
    { surahNumber: 7, ayah: 40, text: 'إِنَّ الَّذِينَ كَذَّبُوا بِآيَاتِنَا وَاسْتَكْبَرُوا عَنْهَا لَا تُفَتَّحُ لَهُمْ أَبْوَابُ السَّمَاءِ وَلَا يَدْخُلُونَ الْجَنَّةَ حَتَّىٰ يَلِجَ الْجَمَلُ فِي سَمِّ الْخِيَاطِ' },
  ],
  30: [
    { surahNumber: 78, ayah: 1, text: 'عَمَّ يَتَسَاءَلُونَ عَنِ النَّبَإِ الْعَظِيمِ الَّذِي هُمْ فِيهِ مُخْتَلِفُونَ كَلَّا سَيَعْلَمُونَ ثُمَّ كَلَّا سَيَعْلَمُونَ أَلَمْ نَجْعَلِ الْأَرْضَ مِهَادًا وَالْجِبَالَ أَوْتَادًا' },
    { surahNumber: 79, ayah: 15, text: 'هَلْ أَتَاكَ حَدِيثُ مُوسَىٰ إِذْ نَادَاهُ رَبُّهُ بِالْوَادِ الْمُقَدَّسِ طُوًى اذْهَبْ إِلَىٰ فِرْعَوْنَ إِنَّهُ طَغَىٰ فَقُلْ هَل لَّكَ إِلَىٰ أَن تَزَكَّىٰ' },
    { surahNumber: 80, ayah: 1, text: 'عَبَسَ وَتَوَلَّىٰ أَن جَاءَهُ الْأَعْمَىٰ وَمَا يُدْرِيكَ لَعَلَّهُ يَزَّكَّىٰ أَوْ يَذَّكَّرُ فَتَنفَعَهُ الذِّكْرَىٰ أَمَّا مَنِ اسْتَغْنَىٰ فَأَنتَ لَهُ تَصَدَّىٰ' },
    { surahNumber: 83, ayah: 1, text: 'وَيْلٌ لِّلْمُطَفِّفِينَ الَّذِينَ إِذَا اكْتَالُوا عَلَى النَّاسِ يَسْتَوْفُونَ وَإِذَا كَالُوهُمْ أَو وَّزَنُوهُمْ يُخْسِرُونَ أَلَا يَظُنُّ أُولَٰئِكَ أَنَّهُم مَّبْعُوثُونَ' },
    { surahNumber: 87, ayah: 1, text: 'سَبِّحِ اسْمَ رَبِّكَ الْأَعْلَى الَّذِي خَلَقَ فَسَوَّىٰ وَالَّذِي قَدَّرَ فَهَدَىٰ وَالَّذِي أَخْرَجَ الْمَرْعَىٰ فَجَعَلَهُ غُثَاءً أَحْوَىٰ سَنُقْرِئُكَ فَلَا تَنسَىٰ' },
    { surahNumber: 89, ayah: 1, text: 'وَالْفَجْرِ وَلَيَالٍ عَشْرٍ وَالشَّفْعِ وَالْوَتْرِ وَاللَّيْلِ إِذَا يَسْرِ هَلْ فِي ذَٰلِكَ قَسَمٌ لِّذِي حِجْرٍ أَلَمْ تَرَ كَيْفَ فَعَلَ رَبُّكَ بِعَادٍ' },
  ],
};

function getFallbackAyahsForJuz(juz: number): QuranAyahItem[] {
  const safeJuz = Math.max(1, Math.min(30, Math.round(juz)));
  const jMeta = MADINAH_JUZ[safeJuz - 1];
  const basePage = jMeta?.startPage || Math.max(1, (safeJuz - 1) * 20 + 2);
  const seed = JUZ_FALLBACK_SEEDS[safeJuz];

  if (seed && seed.length > 0) {
    return seed.map((s, idx) => ({
      number: safeJuz * 100 + idx + 1,
      surahNumber: s.surahNumber,
      surahName: canonicalSurahName(s.surahNumber),
      numberInSurah: s.ayah,
      juz: safeJuz,
      page: Math.min(604, basePage + idx * 2),
      text: s.text,
      charCount: countBaseArabicChars(s.text),
    }));
  }

  // Dynamic Juz-accurate Surah metadata fallback (never shows Surah from an unrelated Juz!)
  const surahsInJuz = getSurahsInJuz(safeJuz);
  return surahsInJuz.slice(0, 6).map((s, idx) => {
    const ayahNum = s.number === jMeta?.startSurah ? jMeta.startAyah : 1;
    const labelText = `بداية الموضع في سورة ${s.name} (الآية ${toArabicDigits(ayahNum)}) — تعذّر جلب النص من الخادم حالياً`;
    return {
      number: safeJuz * 100 + idx + 1,
      surahNumber: s.number,
      surahName: s.name,
      numberInSurah: ayahNum,
      juz: safeJuz,
      page: Math.max(basePage, Math.min(jMeta?.endPage || 604, s.startPage)),
      text: labelText,
      charCount: countBaseArabicChars(labelText),
    };
  });
}

function getFallbackAyahsForPage(page: number): QuranAyahItem[] {
  const safePage = Math.max(1, Math.min(604, Math.round(page)));
  const pageJuz = getJuzForPage(safePage);
  const surahs = getSurahsOnPage(safePage);
  return surahs.map((s, idx) => {
    const labelText = `موضع القراءة في سورة ${s.name} (الصفحة ${toArabicDigits(safePage)}) — تعذّر جلب النص من الخادم حالياً`;
    return {
      number: safePage * 10 + idx + 1,
      surahNumber: s.number,
      surahName: s.name,
      numberInSurah: 1,
      juz: pageJuz,
      page: safePage,
      text: labelText,
      charCount: countBaseArabicChars(labelText),
    };
  });
}

// ============================================================================
// Exact Ayah -> Mushaf Page Lookup (604-page Madinah Edition) & Prefetching
// ============================================================================

const ayahPageMemoryCache = new Map<string, number>();

export async function fetchExactAyahPage(
  surahNumber: number,
  ayahNumber: number
): Promise<number | null> {
  const s = Math.max(1, Math.min(114, Math.round(surahNumber)));
  const a = Math.max(1, Math.round(ayahNumber));
  const key = `${s}:${a}`;
  if (ayahPageMemoryCache.has(key)) return ayahPageMemoryCache.get(key)!;

  const storageKey = `qd_ayah_page_${key}_v1`;
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const num = Number(saved);
      if (Number.isFinite(num) && num >= 1 && num <= 604) {
        ayahPageMemoryCache.set(key, num);
        return num;
      }
    }
  } catch {
    // ignore
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://api.alquran.cloud/v1/ayah/${s}:${a}/quran-uthmani`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as { data?: { page?: number } };
      const p = json?.data?.page;
      if (typeof p === 'number' && p >= 1 && p <= 604) {
        ayahPageMemoryCache.set(key, p);
        try {
          localStorage.setItem(storageKey, String(p));
        } catch {
          // ignore
        }
        return p;
      }
    }
  } catch {
    // fallback handled by caller
  }
  return null;
}

/** Silently warms the cache for adjacent Mushaf pages for instant page turns */
export function prefetchAdjacentMushafPages(pageNumber: number): void {
  const prev = pageNumber - 1;
  const next = pageNumber + 1;
  if (next <= 604 && !pageMemoryCache.has(next)) {
    void fetchPageUthmani(next);
  }
  if (prev >= 1 && !pageMemoryCache.has(prev)) {
    void fetchPageUthmani(prev);
  }
}

export const UTHMANI_BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';

function normalizeWordForBismillahCheck(word: string): string {
  return word
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[ٱأإآ]/g, 'ا')
    .trim();
}

/** Removes prepended Bismillah from ayah 1 of surahs 2..114 (except 9) regardless of Unicode combining mark ordering */
export function cleanAyahDisplayText(ayah: QuranAyahItem): string {
  const raw = (ayah.text || '').trim();
  if (ayah.numberInSurah !== 1 || ayah.surahNumber === 1 || ayah.surahNumber === 9) {
    return raw;
  }

  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length >= 4) {
    const w0 = normalizeWordForBismillahCheck(words[0]);
    const w1 = normalizeWordForBismillahCheck(words[1]);
    const w2 = normalizeWordForBismillahCheck(words[2]);
    const w3 = normalizeWordForBismillahCheck(words[3]);
    if (
      w0 === 'بسم' &&
      (w1 === 'الله' || w1 === 'لله') &&
      w2 === 'الرحمن' &&
      w3 === 'الرحيم'
    ) {
      const rest = words.slice(4).join(' ').trim();
      if (rest.length > 0) return rest;
    }
  }

  const stripped = raw
    .replace(/^بِسْمِ\s+ٱ?للَّهِ\s+ٱ?لرَّحْمَٰنِ\s+ٱ?لرَّحِيمِ\s*/u, '')
    .trim();
  return stripped.length > 0 ? stripped : raw;
}
