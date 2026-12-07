import React, { useMemo, useState } from 'react';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  UserProfile,
} from '../types';

interface ComplexResultsProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
}

export const ComplexResults: React.FC<ComplexResultsProps> = ({
  mosques,
  halaqat,
  committees,
  users,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [level, setLevel] = useState<'mosques' | 'halaqat' | 'students'>('mosques');
  const [selectedMosqueId, setSelectedMosqueId] = useState<string | null>(null);
  const [selectedHalqaId, setSelectedHalqaId] = useState<string | null>(null);
  const [modalStudent, setModalStudent] = useState<UserProfile | null>(null);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const committeeById = useMemo(() => new Map(committees.map((c) => [c.id, c])), [committees]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const avgScoreOf = (list: UserProfile[]): number | null => {
    const scored = list.filter((s) => s.examScore !== null && s.examScore !== undefined);
    if (scored.length === 0) return null;
    return scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length;
  };

  const mosqueStats = useMemo(() => {
    return mosques
      .map((m) => {
        const mHalaqat = halaqat.filter((h) => h.mosqueId === m.id);
        const mStudents = students.filter((s) => {
          const sidMosque = s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : undefined);
          return sidMosque === m.id;
        });
        const avg = avgScoreOf(mStudents);
        return {
          mosque: m,
          halaqatCount: mHalaqat.length,
          studentsCount: mStudents.length,
          avg,
        };
      })
      .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
  }, [mosques, halaqat, students, halqaById]);

  const selectedMosque = selectedMosqueId ? mosqueById.get(selectedMosqueId) || null : null;
  const selectedHalqa = selectedHalqaId ? halqaById.get(selectedHalqaId) || null : null;

  const mosqueHalaqatStats = useMemo(() => {
    if (!selectedMosqueId) return [];
    return halaqat
      .filter((h) => h.mosqueId === selectedMosqueId)
      .map((h) => {
        const hStudents = students.filter((s) => s.halqaId === h.id);
        return {
          halqa: h,
          studentsCount: hStudents.length,
          avg: avgScoreOf(hStudents),
        };
      })
      .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
  }, [selectedMosqueId, halaqat, students]);

  const halqaStudentsRanked = useMemo(() => {
    if (!selectedHalqaId) return [];
    return students
      .filter((s) => s.halqaId === selectedHalqaId)
      .slice()
      .sort((a, b) => (b.examScore ?? -1) - (a.examScore ?? -1));
  }, [selectedHalqaId, students]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    return students
      .filter((s) => s.name.includes(q) || s.nationalId.includes(q))
      .sort((a, b) => (b.examScore ?? -1) - (a.examScore ?? -1));
  }, [searchQuery, students]);

  const resolveCommitteeLabel = (s: UserProfile) => {
    const c = s.quranCommitteeId ? committeeById.get(s.quranCommitteeId) : undefined;
    if (!c) return s.assignedCommittee || 'لم تحدد لجنة بعد';
    const memberNames = (c.memberIds || [])
      .map((id) => userById.get(id)?.name)
      .filter((n): n is string => Boolean(n));
    const coordinators = memberNames.length > 0 ? memberNames.join('، ') : c.sheikhNames;
    return coordinators ? `${c.name} — ${coordinators}` : c.name;
  };

  const resolveQuranDayTeacher = (s: UserProfile) => {
    const c = s.quranCommitteeId ? committeeById.get(s.quranCommitteeId) : undefined;
    if (c?.leadTeacherId && userById.get(c.leadTeacherId)) {
      return userById.get(c.leadTeacherId)!.name;
    }
    if (c?.sheikhNames) return c.sheikhNames;
    const h = s.halqaId ? halqaById.get(s.halqaId) : undefined;
    if (h?.teacherId && userById.get(h.teacherId)) {
      return userById.get(h.teacherId)!.name;
    }
    return 'غير محدد';
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Search Bar & Breadcrumbs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3.5">
        <div className="flex flex-wrap items-center gap-2 text-body-md">
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setLevel('mosques');
              setSelectedMosqueId(null);
              setSelectedHalqaId(null);
            }}
            className="font-label text-label-md text-light-primary hover:underline"
          >
            جميع المساجد
          </button>
          {selectedMosque && level !== 'mosques' && (
            <span className="text-light-on-surface-variant flex items-center gap-2">
              <span>/</span>
              <button
                type="button"
                onClick={() => {
                  setLevel('halaqat');
                  setSelectedHalqaId(null);
                }}
                className="text-light-primary font-label text-label-md hover:underline"
              >
                {selectedMosque.name}
              </button>
            </span>
          )}
          {selectedHalqa && level === 'students' && (
            <span className="text-light-on-surface-variant flex items-center gap-2">
              <span>/</span>
              <span className="font-medium text-light-on-surface">{selectedHalqa.name}</span>
            </span>
          )}
        </div>

        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="ابحث باسم الطالب أو رقم هويته..."
          className="w-full sm:w-64 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 text-body-md"
        />
      </div>

      {/* Search Results Mode */}
      {searchQuery.trim() ? (
        <section className="flex flex-col gap-3">
          {searchMatches.length === 0 ? (
            <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center text-light-on-surface-variant">
              لا توجد نتائج مطابقة للبحث «{searchQuery.trim()}».
            </div>
          ) : (
            searchMatches.map((s) => {
              const halqaObj = s.halqaId ? halqaById.get(s.halqaId) : undefined;
              const mId = s.mosqueId || halqaObj?.mosqueId;
              const mName = (mId && mosqueById.get(mId)?.name) || 'مسجد غير محدد';
              return (
                <article
                  key={s.id}
                  onClick={() => setModalStudent(s)}
                  className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
                >
                  <div>
                    <strong className="font-medium block text-light-on-surface">{s.name}</strong>
                    <span className="text-body-sm text-light-on-surface-variant">
                      {mName} — {halqaObj?.name || s.halqaName || 'بدون حلقة'}
                    </span>
                  </div>
                  <strong className="font-mono text-title-md text-success tabular-nums">
                    {s.examScore !== null && s.examScore !== undefined ? `${s.examScore}%` : '—'}
                  </strong>
                </article>
              );
            })
          )}
        </section>
      ) : level === 'mosques' ? (
        mosqueStats.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
            لا توجد مساجد مسجلة في المجمع بعد.
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {mosqueStats.map((item) => (
              <article
                key={item.mosque.id}
                onClick={() => {
                  setSelectedMosqueId(item.mosque.id);
                  setLevel('halaqat');
                }}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div>
                  <strong className="font-headline text-title-md block text-light-on-surface">
                    {item.mosque.name}
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                    {item.halaqatCount} حلقات • {item.studentsCount} طلاب
                  </span>
                </div>
                <strong className="font-display text-headline-md text-success tabular-nums">
                  {item.avg !== null ? `${item.avg.toFixed(1)}%` : '—'}
                </strong>
              </article>
            ))}
          </section>
        )
      ) : level === 'halaqat' ? (
        mosqueHalaqatStats.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
            لا توجد حلقات مسجلة في هذا المسجد بعد.
          </div>
        ) : (
          <section className="flex flex-col gap-3">
            {mosqueHalaqatStats.map((item, idx) => (
              <article
                key={item.halqa.id}
                onClick={() => {
                  setSelectedHalqaId(item.halqa.id);
                  setLevel('students');
                }}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div>
                  <strong className="font-headline text-title-md block text-light-on-surface">
                    {idx + 1}. {item.halqa.name}
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                    {item.studentsCount} طلاب
                  </span>
                </div>
                <strong className="font-headline text-title-md text-light-primary tabular-nums">
                  {item.avg !== null ? `${item.avg.toFixed(1)}%` : '—'}
                </strong>
              </article>
            ))}
          </section>
        )
      ) : halqaStudentsRanked.length === 0 ? (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
          لا يوجد طلاب مسجلون في هذه الحلقة بعد.
        </div>
      ) : (
        <section className="flex flex-col gap-3">
          {halqaStudentsRanked.map((s, idx) => (
            <article
              key={s.id}
              onClick={() => setModalStudent(s)}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
            >
              <div>
                <strong className="font-medium block text-light-on-surface">
                  {idx + 1}. {s.name}
                </strong>
                <span className="text-body-sm text-light-on-surface-variant">
                  {resolveCommitteeLabel(s)}
                </span>
              </div>
              <strong className="font-mono text-title-md text-success tabular-nums">
                {s.examScore !== null && s.examScore !== undefined ? `${s.examScore}%` : 'لم يختبر'}
              </strong>
            </article>
          ))}
        </section>
      )}

      {/* Student Exam Result & Mistakes Modal */}
      {modalStudent && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-xl w-full p-6 flex flex-col gap-4 shadow-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {modalStudent.name}
                </h2>
                <span className="font-mono text-body-md text-success font-semibold tabular-nums">
                  النتيجة:{' '}
                  {modalStudent.examScore !== null && modalStudent.examScore !== undefined
                    ? `${modalStudent.examScore}%`
                    : 'لم تُرصد درجة بعد'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setModalStudent(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-md">
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  المعلم في اليوم القرآني
                </span>
                <strong className="font-medium">{resolveQuranDayTeacher(modalStudent)}</strong>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  اللجنة والمنسقون التعليميون
                </span>
                <strong className="font-medium">{resolveCommitteeLabel(modalStudent)}</strong>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="font-headline text-title-md text-light-on-surface">
                الأسئلة والأخطاء
              </h3>
              <div className="flex flex-col gap-2 text-body-md">
                {modalStudent.examQuestions.length === 0 ? (
                  <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant">
                    لم تُسجل أسئلة اختبار لهذا الطالب بعد.
                  </div>
                ) : (
                  modalStudent.examQuestions.map((q, idx) => {
                    const errNote = modalStudent.examMistakes[idx] || 'لم تُسجل أخطاء';
                    return (
                      <div
                        key={idx}
                        className="p-2.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-wrap items-center justify-between gap-2"
                      >
                        <span>
                          س{idx + 1}: {q}
                        </span>
                        <span className="text-light-primary font-label text-label-md">
                          {errNote}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
