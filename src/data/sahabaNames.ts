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
  if (/كامل|30|القرآن/i.test(trimmed)) return 30;
  const match = trimmed.match(/(\d+)/);
  if (match) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val >= 1 && val <= 30) return val;
  }
  if (/عم|تبارك|جزء\s*1/.test(trimmed)) return 1;
  if (/نصف/.test(trimmed)) return 15;
  if (/ربع/.test(trimmed)) return 8;
  return 5;
}

export const GHAZAWAT_COMMITTEE_NAMES: string[] = [
  'لجنة غزوة بدر الكبرى',
  'لجنة غزوة أحد',
  'لجنة غزوة الخندق (الأحزاب)',
  'لجنة غزوة خيبر',
  'لجنة غزوة فتح مكة',
  'لجنة غزوة حنين',
  'لجنة غزوة تبوك',
  'لجنة غزوة مؤتة',
  'لجنة صلح الحديبية',
  'لجنة غزوة بني قينقاع',
  'لجنة غزوة بني النضير',
  'لجنة غزوة بني قريظة',
  'لجنة غزوة ذات الرقاع',
  'لجنة غزوة دومة الجندل',
  'لجنة غزوة الطائف',
  'لجنة غزوة بدر الآخرة',
  'لجنة غزوة حمراء الأسد',
  'لجنة غزوة السويق',
  'لجنة غزوة المريسيع',
  'لجنة غزوة ذي قرد',
  'لجنة غزوة بحران',
  'لجنة غزوة ودان (الأبواء)',
  'لجنة غزوة بواط',
  'لجنة غزوة العشيرة',
  'لجنة غزوة بني سليم',
  'لجنة غزوة ذي أمر',
  'لجنة غزوة بني لحيان',
  'لجنة غزوة قرقرة الكدر',
];

export interface ParsedTrackPlan {
  mode: 'juz' | 'pages';
  units: { key: string; label: string; juzNumber: number; pageNumber?: number }[];
}

/**
 * Parses a student's track string into structured exam units.
 * Supports:
 *  - Juz ranges: "من الجزء 8 إلى 12", "الأجزاء 1-5", "الجزء 30"
 *  - Pages under 1 juz: "7 أوجه من البقرة", "5 أوجه (آل عمران)"
 *  - Juz count fallback: "5 أجزاء" -> Juz 1..5
 */
export function parseTrackUnits(track?: string | null, forcedMode?: 'juz' | 'pages'): ParsedTrackPlan {
  const raw = (track || '').trim();
  const isPages =
    forcedMode === 'pages' ||
    (/وجه|أوجه|صفح|تحت جزء/.test(raw) && forcedMode !== 'juz');

  if (isPages) {
    const countMatch = raw.match(/(\d+)/);
    const pageCount = Math.max(1, Math.min(20, countMatch ? Number(countMatch[1]) : 5));
    const startPage = raw.includes('آل عمران')
      ? 50
      : raw.includes('النساء')
      ? 77
      : raw.includes('الكهف')
      ? 293
      : raw.includes('يس')
      ? 440
      : raw.includes('تبارك') || raw.includes('الملك')
      ? 562
      : raw.includes('عم') || raw.includes('النبأ')
      ? 582
      : 2; // البقرة
    const units = Array.from({ length: pageCount }, (_, i) => {
      const p = Math.min(604, startPage + i);
      const j = Math.max(1, Math.min(30, Math.ceil(p / 20)));
      return {
        key: `page-${p}`,
        label: `الوجه ${i + 1} (ص ${p})`,
        juzNumber: j,
        pageNumber: p,
      };
    });
    return { mode: 'pages', units };
  }

  // Range pattern: "8 إلى 12" or "8 - 12" or "8 الى 12"
  const rangeMatch = raw.match(/(\d+)\s*(?:إلى|الى|حتى|-|–)\s*(\d+)/);
  if (rangeMatch) {
    let start = Math.max(1, Math.min(30, Number(rangeMatch[1])));
    let end = Math.max(1, Math.min(30, Number(rangeMatch[2])));
    if (start > end) [start, end] = [end, start];
    const units = [];
    for (let j = start; j <= end; j++) {
      units.push({ key: `juz-${j}`, label: `الجزء ${j}`, juzNumber: j });
    }
    return { mode: 'juz', units };
  }

  if (/عم/.test(raw)) {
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

