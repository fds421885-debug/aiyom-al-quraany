import React, { useEffect, useMemo, useState } from 'react';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';

interface ComplexComparisonsProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
}

type CompareMode = 'mosque' | 'halqa' | 'student';

interface CompareSide {
  id: string;
  name: string;
  scoreValue: number;
  metrics: Array<{ label: string; value: string; tone: 'primary' | 'success' | 'neutral' }>;
}

export const ComplexComparisons: React.FC<ComplexComparisonsProps> = ({
  mosques,
  halaqat,
  users,
}) => {
  const [cmpMode, setCmpMode] = useState<CompareMode>('mosque');
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');

  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);

  const options = useMemo<Array<{ id: string; label: string }>>(() => {
    if (cmpMode === 'mosque') {
      return mosques.map((m) => ({ id: m.id, label: m.name }));
    }
    if (cmpMode === 'halqa') {
      return halaqat.map((h) => ({ id: h.id, label: h.name }));
    }
    return students.map((s) => ({ id: s.id, label: s.name }));
  }, [cmpMode, mosques, halaqat, students]);

  useEffect(() => {
    setLeftId(options[0]?.id || '');
    setRightId(options[1]?.id || options[0]?.id || '');
  }, [cmpMode, options]);

  const buildSide = (id: string): CompareSide | null => {
    if (!id) return null;

    if (cmpMode === 'mosque') {
      const m = mosques.find((x) => x.id === id);
      if (!m) return null;
      const mStudents = students.filter((s) => {
        const sidM = s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : undefined);
        return sidM === m.id;
      });
      const attPct =
        mStudents.length > 0
          ? Math.round(
              (mStudents.filter((s) => s.attendanceStatus === 'حاضر').length / mStudents.length) *
                100
            )
          : 0;
      const scored = mStudents.filter((s) => s.examScore !== null && s.examScore !== undefined);
      const avg =
        scored.length > 0
          ? scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length
          : 0;
      const testedPct =
        mStudents.length > 0
          ? Math.round((mStudents.filter((s) => s.hasTested).length / mStudents.length) * 100)
          : 0;

      return {
        id: m.id,
        name: m.name,
        scoreValue: avg * 100 + attPct,
        metrics: [
          { label: 'نسبة الحضور', value: `${attPct}%`, tone: 'primary' },
          {
            label: 'متوسط الدرجات',
            value: scored.length > 0 ? `${avg.toFixed(1)}%` : '—',
            tone: 'success',
          },
          { label: 'نسبة الإتمام', value: `${testedPct}%`, tone: 'neutral' },
        ],
      };
    }

    if (cmpMode === 'halqa') {
      const h = halaqat.find((x) => x.id === id);
      if (!h) return null;
      const hStudents = students.filter((s) => s.halqaId === h.id);
      const attPct =
        hStudents.length > 0
          ? Math.round(
              (hStudents.filter((s) => s.attendanceStatus === 'حاضر').length / hStudents.length) *
                100
            )
          : 0;
      const scored = hStudents.filter((s) => s.examScore !== null && s.examScore !== undefined);
      const avg =
        scored.length > 0
          ? scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length
          : 0;
      const recitePct =
        hStudents.length > 0
          ? Math.round(
              (hStudents.filter((s) => s.recitationStatus === 'سمّع كاملاً').length /
                hStudents.length) *
                100
            )
          : 0;

      return {
        id: h.id,
        name: h.name,
        scoreValue: avg * 100 + attPct,
        metrics: [
          { label: 'الحضور', value: `${attPct}%`, tone: 'primary' },
          {
            label: 'متوسط الدرجة',
            value: scored.length > 0 ? `${avg.toFixed(1)}%` : '—',
            tone: 'success',
          },
          { label: 'التسميع', value: `${recitePct}%`, tone: 'neutral' },
        ],
      };
    }

    const st = students.find((x) => x.id === id);
    if (!st) return null;
    const score = st.examScore ?? 0;
    const mistakesCount = st.examMistakes.filter((m) => m && !m.includes('بدون')).length;

    return {
      id: st.id,
      name: st.name,
      scoreValue: score,
      metrics: [
        {
          label: 'الدرجة',
          value: st.examScore !== null && st.examScore !== undefined ? `${st.examScore}%` : '—',
          tone: 'success',
        },
        { label: 'الأخطاء المسجلة', value: `${mistakesCount}`, tone: 'primary' },
        { label: 'الأسئلة', value: `${st.examQuestions.length} سؤالاً`, tone: 'neutral' },
      ],
    };
  };

  const leftSide = buildSide(leftId);
  const rightSide = buildSide(rightId);

  const leftWins =
    Boolean(leftSide && rightSide) && leftSide!.scoreValue > rightSide!.scoreValue;
  const rightWins =
    Boolean(leftSide && rightSide) && rightSide!.scoreValue > leftSide!.scoreValue;

  const renderCard = (side: CompareSide | null, isWinner: boolean, emptyLabel: string) => {
    if (!side) {
      return (
        <article className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 text-center text-light-on-surface-variant">
          {emptyLabel}
        </article>
      );
    }

    return (
      <article
        className={`bg-light-surface-container-lowest/95 border rounded-md p-6 flex flex-col gap-4 ${
          isWinner ? 'border-success' : 'border-light-outline-variant'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-headline text-headline-sm text-light-on-surface">{side.name}</h2>
          {isWinner ? (
            <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md shrink-0">
              الأفضل أداءً
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-high text-light-on-surface-variant font-label text-label-md shrink-0">
              الطرف المقابل
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-3 text-center pt-2">
          {side.metrics.map((m) => (
            <div key={m.label} className="p-3 rounded bg-light-surface-container-low">
              <span className="block text-body-sm text-light-on-surface-variant">{m.label}</span>
              <strong
                className={`font-headline text-title-md tabular-nums ${
                  m.tone === 'success'
                    ? 'text-success'
                    : m.tone === 'primary'
                    ? 'text-light-primary'
                    : 'text-light-on-surface'
                }`}
              >
                {m.value}
              </strong>
            </div>
          ))}
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Mode Switch & Selectors */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3.5">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCmpMode('mosque')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors ${
              cmpMode === 'mosque'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            مسجد بمسجد
          </button>
          <button
            type="button"
            onClick={() => setCmpMode('halqa')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors ${
              cmpMode === 'halqa'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            حلقة بحلقة
          </button>
          <button
            type="button"
            onClick={() => setCmpMode('student')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors ${
              cmpMode === 'student'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            طالب بطالب
          </button>
        </div>

        {options.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={leftId}
              onChange={(e) => setLeftId(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-md"
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="text-body-sm text-light-on-surface-variant font-label">مقابل</span>
            <select
              value={rightId}
              onChange={(e) => setRightId(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-md"
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Comparison Cards */}
      {options.length < 2 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
          أضف عنصرين على الأقل في هذا القسم لإجراء المقارنة المباشرة بينهما.
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {renderCard(leftSide, leftWins, 'اختر الطرف الأول للمقارنة')}
          {renderCard(rightSide, rightWins, 'اختر الطرف الثاني للمقارنة')}
        </section>
      )}
    </div>
  );
};
