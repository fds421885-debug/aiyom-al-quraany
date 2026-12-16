import React from 'react';
import { normalizeQuranHeading } from '../data/madinahMushafData';
import { QuestionEvaluation, UserProfile } from '../types';

interface StudentEvaluationDetailsProps {
  student: UserProfile;
  showEvaluatorNames?: boolean;
}

const CriterionBadge: React.FC<{
  name: string;
  mode: 'numbers' | 'stars';
  score: number;
  maxValue: number;
}> = ({ name, mode, score, maxValue }) => {
  const safeMax = Math.max(1, maxValue || 5);
  const clamped = Math.max(0, Math.min(safeMax, score));

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-body-sm">
      <span className="text-light-on-surface font-medium">{name}</span>
      {mode === 'stars' ? (
        <span className="inline-flex items-center gap-0.5" dir="ltr" aria-label={`${clamped} من ${safeMax}`}>
          {Array.from({ length: safeMax }).map((_, i) => (
            <span
              key={i}
              className={`material-symbols-outlined text-[16px] ${
                i < clamped ? 'text-warning' : 'text-light-outline-variant'
              }`}
              style={
                i < clamped
                  ? { fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 20" }
                  : undefined
              }
            >
              star
            </span>
          ))}
        </span>
      ) : (
        <span className="font-mono tabular-nums font-semibold text-light-primary">
          {clamped} / {safeMax}
        </span>
      )}
    </div>
  );
};

export const FormattedQuranText: React.FC<{ text: string }> = ({ text }) => {
  const normalized = normalizeQuranHeading(text);
  const parts = normalized.split(/(﴿[^﴾]*﴾)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('﴿') && part.endsWith('﴾') ? (
          <span key={i} className="font-quran text-[1.15em] leading-[2.05] text-light-on-surface inline-block mx-1">
            {part}
          </span>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
};

export const StudentEvaluationDetails: React.FC<StudentEvaluationDetailsProps> = ({
  student,
  showEvaluatorNames = false,
}) => {
  const evaluations: QuestionEvaluation[] = Array.isArray(student.examEvaluations)
    ? student.examEvaluations
    : [];
  const examQuestions: string[] = Array.isArray(student.examQuestions)
    ? student.examQuestions
    : [];
  const examMistakes: string[] = Array.isArray(student.examMistakes)
    ? student.examMistakes
    : [];

  return (
    <div className="flex flex-col gap-3">
      {evaluations.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h3 className="font-headline text-title-md text-light-on-surface">
            تفاصيل الأسئلة وتقييم المحكّمين ({evaluations.length})
          </h3>
          {evaluations.map((ev, idx) => (
            <article
              key={`${ev.questionLabel}-${idx}`}
              className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-3.5 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant pb-2">
                <strong className="font-headline text-body-md text-light-on-surface">
                  س{idx + 1}:{' '}
                  <FormattedQuranText
                    text={ev.questionLabel || examQuestions[idx] || 'سؤال تقييم'}
                  />
                </strong>
                {examMistakes[idx] && (
                  <span className="text-label-md font-label text-light-error bg-light-error/10 px-2 py-0.5 rounded-sm">
                    ملاحظات التلاوة: <FormattedQuranText text={examMistakes[idx]} />
                  </span>
                )}
              </div>

              {ev.ayahPreview && (
                <div
                  dir="rtl"
                  className="font-quran text-lg sm:text-xl leading-[2.2] text-light-on-surface bg-light-surface-container-lowest/90 border border-light-outline-variant/70 rounded-sm px-3 py-1.5"
                >
                  {ev.ayahPreview}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Evaluator 1 */}
                <div className="rounded bg-light-surface-container-lowest/90 border border-light-outline-variant p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-light-primary">
                      المقيم الأول
                    </span>
                    {showEvaluatorNames && (
                      <span className="text-body-sm text-light-on-surface-variant">
                        {ev.evaluator1Name || 'غير محدد'}
                      </span>
                    )}
                  </div>
                  {(ev.evaluator1Scores || []).length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {(ev.evaluator1Scores || []).map((sc, sIdx) => (
                        <CriterionBadge
                          key={`${sc.criterionName}-${sIdx}`}
                          name={sc.criterionName}
                          mode={sc.mode || 'numbers'}
                          score={sc.score}
                          maxValue={sc.maxValue}
                        />
                      ))}
                    </div>
                  ) : (
                    <span className="text-body-sm text-light-on-surface-variant">
                      لم تُرصد معايير رقمية بعد
                    </span>
                  )}
                </div>

                {/* Evaluator 2 */}
                <div className="rounded bg-light-surface-container-lowest/90 border border-light-outline-variant p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-light-primary">
                      المقيم الثاني
                    </span>
                    {showEvaluatorNames && (
                      <span className="text-body-sm text-light-on-surface-variant">
                        {ev.evaluator2Name || 'غير محدد'}
                      </span>
                    )}
                  </div>
                  {(ev.evaluator2Scores || []).length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {(ev.evaluator2Scores || []).map((sc, sIdx) => (
                        <CriterionBadge
                          key={`${sc.criterionName}-${sIdx}`}
                          name={sc.criterionName}
                          mode={sc.mode || 'numbers'}
                          score={sc.score}
                          maxValue={sc.maxValue}
                        />
                      ))}
                    </div>
                  ) : (
                    <span className="text-body-sm text-light-on-surface-variant">
                      لم تُرصد معايير رقمية بعد
                    </span>
                  )}
                </div>
              </div>

              {ev.note && (
                <p className="text-body-sm text-light-on-surface-variant bg-light-surface-container-lowest p-2.5 rounded-sm border border-light-outline-variant">
                  ملاحظة السؤال: <FormattedQuranText text={ev.note} />
                </p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <h3 className="font-headline text-title-md text-light-on-surface">
            الأسئلة والأخطاء
          </h3>
          <div className="flex flex-col gap-2 text-body-md">
            {examQuestions.length === 0 ? (
              <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant">
                لم تُسجل أسئلة أو تفاصيل تقييم لهذا الطالب بعد.
              </div>
            ) : (
              examQuestions.map((q, idx) => {
                const errNote = examMistakes[idx] || 'لم تُسجل أخطاء';
                return (
                  <div
                    key={idx}
                    className="p-2.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      س{idx + 1}: <FormattedQuranText text={q} />
                    </span>
                    <span className="text-light-primary font-label text-label-md">
                      <FormattedQuranText text={errNote} />
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {student.examOverallNote && (
        <div className="p-3 rounded bg-info-container/40 border border-light-outline-variant text-body-md">
          <span className="block font-label text-label-md text-light-primary mb-1">
            الملاحظة الختامية للجنة
          </span>
          <p className="text-light-on-surface">{student.examOverallNote}</p>
        </div>
      )}
    </div>
  );
};
