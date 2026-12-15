// Exact 114-Surah & 30-Juz metadata matching the standard 604-page Madinah Mushaf (Hafs 'an Asim).

export interface SurahMeta {
  number: number;
  name: string;
  ayahCount: number;
  startPage: number;
  endPage: number;
  hasBismillah: boolean;
}

export interface JuzMeta {
  juz: number;
  startSurah: number;
  startAyah: number;
  startPage: number;
  endPage: number;
}

export const MADINAH_SURAHS: SurahMeta[] = [
  { number: 1, name: 'الفاتحة', ayahCount: 7, startPage: 1, endPage: 1, hasBismillah: false },
  { number: 2, name: 'البقرة', ayahCount: 286, startPage: 2, endPage: 49, hasBismillah: true },
  { number: 3, name: 'آل عمران', ayahCount: 200, startPage: 50, endPage: 76, hasBismillah: true },
  { number: 4, name: 'النساء', ayahCount: 176, startPage: 77, endPage: 106, hasBismillah: true },
  { number: 5, name: 'المائدة', ayahCount: 120, startPage: 106, endPage: 127, hasBismillah: true },
  { number: 6, name: 'الأنعام', ayahCount: 165, startPage: 128, endPage: 150, hasBismillah: true },
  { number: 7, name: 'الأعراف', ayahCount: 206, startPage: 151, endPage: 176, hasBismillah: true },
  { number: 8, name: 'الأنفال', ayahCount: 75, startPage: 177, endPage: 186, hasBismillah: true },
  { number: 9, name: 'التوبة', ayahCount: 129, startPage: 187, endPage: 207, hasBismillah: false },
  { number: 10, name: 'يونس', ayahCount: 109, startPage: 208, endPage: 221, hasBismillah: true },
  { number: 11, name: 'هود', ayahCount: 123, startPage: 221, endPage: 235, hasBismillah: true },
  { number: 12, name: 'يوسف', ayahCount: 111, startPage: 235, endPage: 248, hasBismillah: true },
  { number: 13, name: 'الرعد', ayahCount: 43, startPage: 249, endPage: 255, hasBismillah: true },
  { number: 14, name: 'إبراهيم', ayahCount: 52, startPage: 255, endPage: 261, hasBismillah: true },
  { number: 15, name: 'الحجر', ayahCount: 99, startPage: 262, endPage: 267, hasBismillah: true },
  { number: 16, name: 'النحل', ayahCount: 128, startPage: 267, endPage: 281, hasBismillah: true },
  { number: 17, name: 'الإسراء', ayahCount: 111, startPage: 282, endPage: 293, hasBismillah: true },
  { number: 18, name: 'الكهف', ayahCount: 110, startPage: 293, endPage: 304, hasBismillah: true },
  { number: 19, name: 'مريم', ayahCount: 98, startPage: 305, endPage: 312, hasBismillah: true },
  { number: 20, name: 'طه', ayahCount: 135, startPage: 312, endPage: 321, hasBismillah: true },
  { number: 21, name: 'الأنبياء', ayahCount: 112, startPage: 322, endPage: 331, hasBismillah: true },
  { number: 22, name: 'الحج', ayahCount: 78, startPage: 332, endPage: 341, hasBismillah: true },
  { number: 23, name: 'المؤمنون', ayahCount: 118, startPage: 342, endPage: 349, hasBismillah: true },
  { number: 24, name: 'النور', ayahCount: 64, startPage: 350, endPage: 359, hasBismillah: true },
  { number: 25, name: 'الفرقان', ayahCount: 77, startPage: 359, endPage: 366, hasBismillah: true },
  { number: 26, name: 'الشعراء', ayahCount: 227, startPage: 367, endPage: 376, hasBismillah: true },
  { number: 27, name: 'النمل', ayahCount: 93, startPage: 377, endPage: 385, hasBismillah: true },
  { number: 28, name: 'القصص', ayahCount: 88, startPage: 385, endPage: 396, hasBismillah: true },
  { number: 29, name: 'العنكبوت', ayahCount: 69, startPage: 396, endPage: 404, hasBismillah: true },
  { number: 30, name: 'الروم', ayahCount: 60, startPage: 404, endPage: 410, hasBismillah: true },
  { number: 31, name: 'لقمان', ayahCount: 34, startPage: 411, endPage: 414, hasBismillah: true },
  { number: 32, name: 'السجدة', ayahCount: 30, startPage: 415, endPage: 417, hasBismillah: true },
  { number: 33, name: 'الأحزاب', ayahCount: 73, startPage: 418, endPage: 427, hasBismillah: true },
  { number: 34, name: 'سبأ', ayahCount: 54, startPage: 428, endPage: 434, hasBismillah: true },
  { number: 35, name: 'فاطر', ayahCount: 45, startPage: 434, endPage: 440, hasBismillah: true },
  { number: 36, name: 'يس', ayahCount: 83, startPage: 440, endPage: 445, hasBismillah: true },
  { number: 37, name: 'الصافات', ayahCount: 182, startPage: 446, endPage: 452, hasBismillah: true },
  { number: 38, name: 'ص', ayahCount: 88, startPage: 453, endPage: 458, hasBismillah: true },
  { number: 39, name: 'الزمر', ayahCount: 75, startPage: 458, endPage: 467, hasBismillah: true },
  { number: 40, name: 'غافر', ayahCount: 85, startPage: 467, endPage: 476, hasBismillah: true },
  { number: 41, name: 'فصلت', ayahCount: 54, startPage: 477, endPage: 482, hasBismillah: true },
  { number: 42, name: 'الشورى', ayahCount: 53, startPage: 483, endPage: 489, hasBismillah: true },
  { number: 43, name: 'الزخرف', ayahCount: 89, startPage: 489, endPage: 495, hasBismillah: true },
  { number: 44, name: 'الدخان', ayahCount: 59, startPage: 496, endPage: 498, hasBismillah: true },
  { number: 45, name: 'الجاثية', ayahCount: 37, startPage: 499, endPage: 502, hasBismillah: true },
  { number: 46, name: 'الأحقاف', ayahCount: 35, startPage: 502, endPage: 506, hasBismillah: true },
  { number: 47, name: 'محمد', ayahCount: 38, startPage: 507, endPage: 510, hasBismillah: true },
  { number: 48, name: 'الفتح', ayahCount: 29, startPage: 511, endPage: 515, hasBismillah: true },
  { number: 49, name: 'الحجرات', ayahCount: 18, startPage: 515, endPage: 517, hasBismillah: true },
  { number: 50, name: 'ق', ayahCount: 45, startPage: 518, endPage: 520, hasBismillah: true },
  { number: 51, name: 'الذاريات', ayahCount: 60, startPage: 520, endPage: 523, hasBismillah: true },
  { number: 52, name: 'الطور', ayahCount: 49, startPage: 523, endPage: 525, hasBismillah: true },
  { number: 53, name: 'النجم', ayahCount: 62, startPage: 526, endPage: 528, hasBismillah: true },
  { number: 54, name: 'القمر', ayahCount: 55, startPage: 528, endPage: 531, hasBismillah: true },
  { number: 55, name: 'الرحمن', ayahCount: 78, startPage: 531, endPage: 534, hasBismillah: true },
  { number: 56, name: 'الواقعة', ayahCount: 96, startPage: 534, endPage: 537, hasBismillah: true },
  { number: 57, name: 'الحديد', ayahCount: 29, startPage: 537, endPage: 541, hasBismillah: true },
  { number: 58, name: 'المجادلة', ayahCount: 22, startPage: 542, endPage: 545, hasBismillah: true },
  { number: 59, name: 'الحشر', ayahCount: 24, startPage: 545, endPage: 548, hasBismillah: true },
  { number: 60, name: 'الممتحنة', ayahCount: 13, startPage: 549, endPage: 551, hasBismillah: true },
  { number: 61, name: 'الصف', ayahCount: 14, startPage: 551, endPage: 552, hasBismillah: true },
  { number: 62, name: 'الجمعة', ayahCount: 11, startPage: 553, endPage: 554, hasBismillah: true },
  { number: 63, name: 'المنافقون', ayahCount: 11, startPage: 554, endPage: 555, hasBismillah: true },
  { number: 64, name: 'التغابن', ayahCount: 18, startPage: 556, endPage: 557, hasBismillah: true },
  { number: 65, name: 'الطلاق', ayahCount: 12, startPage: 558, endPage: 559, hasBismillah: true },
  { number: 66, name: 'التحريم', ayahCount: 12, startPage: 560, endPage: 561, hasBismillah: true },
  { number: 67, name: 'الملك', ayahCount: 30, startPage: 562, endPage: 564, hasBismillah: true },
  { number: 68, name: 'القلم', ayahCount: 52, startPage: 564, endPage: 566, hasBismillah: true },
  { number: 69, name: 'الحاقة', ayahCount: 52, startPage: 566, endPage: 568, hasBismillah: true },
  { number: 70, name: 'المعارج', ayahCount: 44, startPage: 568, endPage: 570, hasBismillah: true },
  { number: 71, name: 'نوح', ayahCount: 28, startPage: 570, endPage: 571, hasBismillah: true },
  { number: 72, name: 'الجن', ayahCount: 28, startPage: 572, endPage: 573, hasBismillah: true },
  { number: 73, name: 'المزمل', ayahCount: 20, startPage: 574, endPage: 575, hasBismillah: true },
  { number: 74, name: 'المدثر', ayahCount: 56, startPage: 575, endPage: 577, hasBismillah: true },
  { number: 75, name: 'القيامة', ayahCount: 40, startPage: 577, endPage: 578, hasBismillah: true },
  { number: 76, name: 'الإنسان', ayahCount: 31, startPage: 578, endPage: 580, hasBismillah: true },
  { number: 77, name: 'المرسلات', ayahCount: 50, startPage: 580, endPage: 581, hasBismillah: true },
  { number: 78, name: 'النبأ', ayahCount: 40, startPage: 582, endPage: 583, hasBismillah: true },
  { number: 79, name: 'النازعات', ayahCount: 46, startPage: 583, endPage: 585, hasBismillah: true },
  { number: 80, name: 'عبس', ayahCount: 42, startPage: 585, endPage: 586, hasBismillah: true },
  { number: 81, name: 'التكوير', ayahCount: 29, startPage: 586, endPage: 586, hasBismillah: true },
  { number: 82, name: 'الانفطار', ayahCount: 19, startPage: 587, endPage: 587, hasBismillah: true },
  { number: 83, name: 'المطففين', ayahCount: 36, startPage: 587, endPage: 589, hasBismillah: true },
  { number: 84, name: 'الانشقاق', ayahCount: 25, startPage: 589, endPage: 590, hasBismillah: true },
  { number: 85, name: 'البروج', ayahCount: 22, startPage: 590, endPage: 590, hasBismillah: true },
  { number: 86, name: 'الطارق', ayahCount: 17, startPage: 591, endPage: 591, hasBismillah: true },
  { number: 87, name: 'الأعلى', ayahCount: 19, startPage: 591, endPage: 592, hasBismillah: true },
  { number: 88, name: 'الغاشية', ayahCount: 26, startPage: 592, endPage: 592, hasBismillah: true },
  { number: 89, name: 'الفجر', ayahCount: 30, startPage: 593, endPage: 594, hasBismillah: true },
  { number: 90, name: 'البلد', ayahCount: 20, startPage: 594, endPage: 594, hasBismillah: true },
  { number: 91, name: 'الشمس', ayahCount: 15, startPage: 595, endPage: 595, hasBismillah: true },
  { number: 92, name: 'الليل', ayahCount: 21, startPage: 595, endPage: 596, hasBismillah: true },
  { number: 93, name: 'الضحى', ayahCount: 11, startPage: 596, endPage: 596, hasBismillah: true },
  { number: 94, name: 'الشرح', ayahCount: 8, startPage: 596, endPage: 596, hasBismillah: true },
  { number: 95, name: 'التين', ayahCount: 8, startPage: 597, endPage: 597, hasBismillah: true },
  { number: 96, name: 'العلق', ayahCount: 19, startPage: 597, endPage: 597, hasBismillah: true },
  { number: 97, name: 'القدر', ayahCount: 5, startPage: 598, endPage: 598, hasBismillah: true },
  { number: 98, name: 'البينة', ayahCount: 8, startPage: 598, endPage: 599, hasBismillah: true },
  { number: 99, name: 'الزلزلة', ayahCount: 8, startPage: 599, endPage: 599, hasBismillah: true },
  { number: 100, name: 'العاديات', ayahCount: 11, startPage: 599, endPage: 600, hasBismillah: true },
  { number: 101, name: 'القارعة', ayahCount: 11, startPage: 600, endPage: 600, hasBismillah: true },
  { number: 102, name: 'التكاثر', ayahCount: 8, startPage: 600, endPage: 600, hasBismillah: true },
  { number: 103, name: 'العصر', ayahCount: 3, startPage: 601, endPage: 601, hasBismillah: true },
  { number: 104, name: 'الهمزة', ayahCount: 9, startPage: 601, endPage: 601, hasBismillah: true },
  { number: 105, name: 'الفيل', ayahCount: 5, startPage: 601, endPage: 601, hasBismillah: true },
  { number: 106, name: 'قريش', ayahCount: 4, startPage: 602, endPage: 602, hasBismillah: true },
  { number: 107, name: 'الماعون', ayahCount: 7, startPage: 602, endPage: 602, hasBismillah: true },
  { number: 108, name: 'الكوثر', ayahCount: 3, startPage: 602, endPage: 602, hasBismillah: true },
  { number: 109, name: 'الكافرون', ayahCount: 6, startPage: 603, endPage: 603, hasBismillah: true },
  { number: 110, name: 'النصر', ayahCount: 3, startPage: 603, endPage: 603, hasBismillah: true },
  { number: 111, name: 'المسد', ayahCount: 5, startPage: 603, endPage: 603, hasBismillah: true },
  { number: 112, name: 'الإخلاص', ayahCount: 4, startPage: 604, endPage: 604, hasBismillah: true },
  { number: 113, name: 'الفلق', ayahCount: 5, startPage: 604, endPage: 604, hasBismillah: true },
  { number: 114, name: 'الناس', ayahCount: 6, startPage: 604, endPage: 604, hasBismillah: true },
];

export const MADINAH_JUZ: JuzMeta[] = [
  { juz: 1, startSurah: 1, startAyah: 1, startPage: 1, endPage: 21 },
  { juz: 2, startSurah: 2, startAyah: 142, startPage: 22, endPage: 41 },
  { juz: 3, startSurah: 2, startAyah: 253, startPage: 42, endPage: 61 },
  { juz: 4, startSurah: 3, startAyah: 93, startPage: 62, endPage: 81 },
  { juz: 5, startSurah: 4, startAyah: 24, startPage: 82, endPage: 101 },
  { juz: 6, startSurah: 4, startAyah: 148, startPage: 102, endPage: 121 },
  { juz: 7, startSurah: 5, startAyah: 82, startPage: 121, endPage: 141 },
  { juz: 8, startSurah: 6, startAyah: 111, startPage: 142, endPage: 161 },
  { juz: 9, startSurah: 7, startAyah: 88, startPage: 162, endPage: 181 },
  { juz: 10, startSurah: 8, startAyah: 41, startPage: 182, endPage: 201 },
  { juz: 11, startSurah: 9, startAyah: 93, startPage: 201, endPage: 221 },
  { juz: 12, startSurah: 11, startAyah: 6, startPage: 222, endPage: 241 },
  { juz: 13, startSurah: 12, startAyah: 53, startPage: 242, endPage: 261 },
  { juz: 14, startSurah: 15, startAyah: 1, startPage: 262, endPage: 281 },
  { juz: 15, startSurah: 17, startAyah: 1, startPage: 282, endPage: 301 },
  { juz: 16, startSurah: 18, startAyah: 75, startPage: 302, endPage: 321 },
  { juz: 17, startSurah: 21, startAyah: 1, startPage: 322, endPage: 341 },
  { juz: 18, startSurah: 23, startAyah: 1, startPage: 342, endPage: 361 },
  { juz: 19, startSurah: 25, startAyah: 21, startPage: 362, endPage: 381 },
  { juz: 20, startSurah: 27, startAyah: 56, startPage: 382, endPage: 401 },
  { juz: 21, startSurah: 29, startAyah: 46, startPage: 402, endPage: 421 },
  { juz: 22, startSurah: 33, startAyah: 31, startPage: 422, endPage: 441 },
  { juz: 23, startSurah: 36, startAyah: 28, startPage: 442, endPage: 461 },
  { juz: 24, startSurah: 39, startAyah: 32, startPage: 462, endPage: 481 },
  { juz: 25, startSurah: 41, startAyah: 47, startPage: 482, endPage: 501 },
  { juz: 26, startSurah: 46, startAyah: 1, startPage: 502, endPage: 521 },
  { juz: 27, startSurah: 51, startAyah: 31, startPage: 522, endPage: 541 },
  { juz: 28, startSurah: 58, startAyah: 1, startPage: 542, endPage: 561 },
  { juz: 29, startSurah: 67, startAyah: 1, startPage: 562, endPage: 581 },
  { juz: 30, startSurah: 78, startAyah: 1, startPage: 582, endPage: 604 },
];

export const SURAH_BY_NUMBER = new Map<number, SurahMeta>(
  MADINAH_SURAHS.map((s) => [s.number, s])
);

export function getSurahMeta(surahNumber: number): SurahMeta {
  return SURAH_BY_NUMBER.get(surahNumber) || MADINAH_SURAHS[1]; // default Al-Baqarah
}

export function getSurahsOnPage(page: number): SurahMeta[] {
  const safe = Math.max(1, Math.min(604, Math.round(page)));
  const list = MADINAH_SURAHS.filter((s) => safe >= s.startPage && safe <= s.endPage);
  return list.length > 0 ? list : [MADINAH_SURAHS[1]];
}

export function getSurahsInJuz(juz: number): SurahMeta[] {
  const safeJuz = Math.max(1, Math.min(30, Math.round(juz)));
  const meta = MADINAH_JUZ[safeJuz - 1];
  if (!meta) return [MADINAH_SURAHS[1]];
  const list = MADINAH_SURAHS.filter(
    (s) => s.endPage >= meta.startPage && s.startPage <= meta.endPage
  );
  return list.length > 0 ? list : [getSurahMeta(meta.startSurah)];
}

export function formatPageSurahHint(page: number): string {
  const surahs = getSurahsOnPage(page);
  if (surahs.length === 1) return `سورة ${surahs[0].name}`;
  if (surahs.length === 2) return `سورتا ${surahs[0].name} و${surahs[1].name}`;
  return `سور ${surahs[0].name}–${surahs[surahs.length - 1].name}`;
}

function stripArabicDiacriticsForMatch(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[ٱأإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
}

export function findSurahByName(nameQuery: string): SurahMeta | null {
  const cleaned = stripArabicDiacriticsForMatch(
    nameQuery.replace(/^سُورَةُ\s+|^سورة\s+/u, '')
  );
  if (!cleaned) return null;
  if (cleaned === 'عم') return getSurahMeta(78);
  if (cleaned === 'تبارك') return getSurahMeta(67);

  for (const s of MADINAH_SURAHS) {
    if (stripArabicDiacriticsForMatch(s.name) === cleaned) return s;
  }
  for (const s of MADINAH_SURAHS) {
    const sn = stripArabicDiacriticsForMatch(s.name);
    if (cleaned.includes(sn) || sn.includes(cleaned)) return s;
  }
  return null;
}

/**
 * Cleans legacy Uthmani Surah names (e.g. "سورة سُورَةُ ٱلْبَقَرَةِ" -> "سورة البقرة")
 * and ensures consistent readable Surah headings in supervisor & coordinator views.
 */
export function normalizeQuranHeading(text?: string | null): string {
  if (!text) return '';
  let out = text
    .replace(/سورة\s+سُورَةُ\s+/g, 'سورة ')
    .replace(/سُورَةُ\s+/g, 'سورة ')
    .replace(/سورة\s+سورة\s+/g, 'سورة ');

  // Match known Uthmani Surah names cleanly and replace with canonical Arabic names
  for (const s of MADINAH_SURAHS) {
    const cleanTarget = s.name;
    // Strip tashkeel inside any "سورة <uthmani>" segment and compare
    out = out.replace(/سورة\s+([^\(\)•—–:\d،,﴿]+)/g, (full, candidate) => {
      const candTrim = candidate.trim();
      const candNorm = stripArabicDiacriticsForMatch(candTrim).replace(/ه$/, 'ة');
      const targetNorm = stripArabicDiacriticsForMatch(cleanTarget).replace(/ه$/, 'ة');
      if (candNorm === targetNorm) {
        return `سورة ${cleanTarget} `;
      }
      return full;
    });
  }

  return out.replace(/\s{2,}/g, ' ').replace(/\s+\(/g, ' (').trim();
}

export function getJuzForPage(page: number): number {
  const safe = Math.max(1, Math.min(604, Math.round(page)));
  for (let i = MADINAH_JUZ.length - 1; i >= 0; i--) {
    if (safe >= MADINAH_JUZ[i].startPage) return MADINAH_JUZ[i].juz;
  }
  return 1;
}

export function toArabicIndicDigits(num: number): string {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num).replace(/\d/g, (d) => digits[Number(d)] || d);
}

/** Instant fallback estimate for an ayah's page when API hasn't returned yet */
export function estimateAyahPage(surahNumber: number, ayahNumber: number): number {
  const s = getSurahMeta(surahNumber);
  const clampedAyah = Math.max(1, Math.min(s.ayahCount, Math.round(ayahNumber) || 1));
  if (clampedAyah === 1) return s.startPage;
  if (clampedAyah === s.ayahCount) return s.endPage;
  const span = s.endPage - s.startPage;
  if (span <= 0) return s.startPage;
  const ratio = (clampedAyah - 1) / Math.max(1, s.ayahCount - 1);
  return Math.max(s.startPage, Math.min(s.endPage, Math.round(s.startPage + ratio * span)));
}

export function compareSurahAyah(
  s1: number,
  a1: number,
  s2: number,
  a2: number
): number {
  if (s1 !== s2) return s1 - s2;
  return a1 - a2;
}

export function isAyahInRange(
  surah: number,
  ayah: number,
  startSurah: number,
  startAyah: number,
  endSurah: number,
  endAyah: number
): boolean {
  return (
    compareSurahAyah(surah, ayah, startSurah, startAyah) >= 0 &&
    compareSurahAyah(surah, ayah, endSurah, endAyah) <= 0
  );
}

function formatPagesCountWord(p: number): string {
  if (p === 1) return 'وجه واحد';
  if (p === 2) return 'وجهان';
  if (p >= 3 && p <= 10) return `${p} أوجه`;
  return `${p} وجهاً`;
}

function formatJuzCountWord(j: number): string {
  if (j === 1) return 'جزء واحد';
  if (j === 2) return 'جزآن';
  if (j >= 3 && j <= 10) return `${j} أجزاء`;
  return `${j} جزءاً`;
}

/**
 * Formats total pages accurately in Arabic:
 * - 1..19 pages => "7 أوجه" / "15 وجهاً" (planMode = 'pages')
 * - 20 pages => "جزء واحد (20 وجهاً)" (planMode = 'juz')
 * - > 20 pages => "جزء و 6 أوجه" / "جزآن و 8 أوجه" / "7 أجزاء" (planMode = 'juz')
 */
export function formatMushafAmount(pages: number): {
  label: string;
  planMode: 'juz' | 'pages';
  juzCount: number;
  remPages: number;
} {
  const safe = Math.max(1, Math.min(604, Math.round(pages)));
  if (safe < 20) {
    return {
      label: formatPagesCountWord(safe),
      planMode: 'pages',
      juzCount: 0,
      remPages: safe,
    };
  }
  if (safe === 20) {
    return {
      label: 'جزء واحد (20 وجهاً)',
      planMode: 'juz',
      juzCount: 1,
      remPages: 0,
    };
  }
  // Standard full Quran is 604 pages = 30 juz
  if (safe >= 600) {
    return {
      label: 'القرآن كاملاً (30 جزءاً)',
      planMode: 'juz',
      juzCount: 30,
      remPages: 0,
    };
  }
  const juzCount = Math.floor(safe / 20);
  const remPages = safe % 20;
  const juzPart = juzCount === 1 ? 'جزء' : formatJuzCountWord(juzCount);
  const label =
    remPages === 0
      ? formatJuzCountWord(juzCount)
      : `${juzPart} و ${formatPagesCountWord(remPages)}`;
  return {
    label,
    planMode: 'juz',
    juzCount,
    remPages,
  };
}

/**
 * Counts exact Quranic ayahs from (startSurah:startAyah) inclusive to (endSurah:endAyah) inclusive
 * using exact Madinah Mushaf surah ayah counts.
 */
export function countAyahsInRange(
  startSurah: number,
  startAyah: number,
  endSurah: number,
  endAyah: number
): number {
  const s1 = Math.max(1, Math.min(114, Math.round(startSurah)));
  const s2 = Math.max(1, Math.min(114, Math.round(endSurah)));
  if (s2 < s1) return 0;

  const meta1 = getSurahMeta(s1);
  const meta2 = getSurahMeta(s2);
  const a1 = Math.max(1, Math.min(meta1.ayahCount, Math.round(startAyah) || 1));
  const a2 = Math.max(1, Math.min(meta2.ayahCount, Math.round(endAyah) || 1));

  if (s1 === s2) {
    return a2 >= a1 ? a2 - a1 + 1 : 0;
  }

  let total = Math.max(0, meta1.ayahCount - a1 + 1);
  for (let s = s1 + 1; s < s2; s++) {
    total += getSurahMeta(s).ayahCount;
  }
  total += a2;
  return total;
}

const AVG_AYAHS_PER_MUSHAF_PAGE = 6236 / 604;

export function estimateAyahsForPage(page: number): number {
  const safe = Math.max(1, Math.min(604, Math.round(page)));
  const surahs = getSurahsOnPage(safe);
  if (surahs.length === 0) return Math.round(AVG_AYAHS_PER_MUSHAF_PAGE);
  let sumDensity = 0;
  for (const s of surahs) {
    const pages = Math.max(1, s.endPage - s.startPage + 1);
    sumDensity += s.ayahCount / pages;
  }
  const avg = sumDensity / surahs.length;
  return Math.max(3, Math.round(avg));
}

export function estimateAyahsForPagesList(pages: number[], fallbackPagesCount = 0): number {
  if (pages.length > 0) {
    return pages.reduce((sum, p) => sum + estimateAyahsForPage(p), 0);
  }
  if (fallbackPagesCount > 0) {
    return Math.round(fallbackPagesCount * AVG_AYAHS_PER_MUSHAF_PAGE);
  }
  return 0;
}

