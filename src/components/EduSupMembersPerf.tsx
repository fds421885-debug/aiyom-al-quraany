import React, { useMemo } from 'react';
import {
  EvaluatorScoreEntry,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  ROLE_TO_LABEL,
  UserProfile,
} from '../types';
import { formatUserMosquesLabel, getUserMosqueIds } from '../utils/mosqueHelpers';

interface EduSupMembersPerfProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
}

function calcPctFromEntries(entries: EvaluatorScoreEntry[]): number | null {
  if (!entries || entries.length === 0) return null;
  const totalMax = entries.reduce((acc, e) => acc + (e.maxValue || 0), 0);
  if (totalMax <= 0) return null;
  const totalScore = entries.reduce((acc, e) => acc + (e.score || 0), 0);
  return Math.round((totalScore / totalMax) * 1000) / 10;
}

export const EduSupMembersPerf: React.FC<EduSupMembersPerfProps> = ({
  mosques,
  halaqat,
  committees,
  users,
}) => {
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const resolveMemberObjects = (
    c: QuranCommitteeRecord
  ): Array<{
    id: string;
    name: string;
    mosqueId?: string;
    mosqueIds: string[];
    mosquesLabel: string;
    roleLabel: string;
  }> => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        mosqueId?: string;
        mosqueIds: string[];
        mosquesLabel: string;
        roleLabel: string;
      }
    >();
    const addUser = (u: UserProfile) => {
      const mIds = getUserMosqueIds(u, halaqat);
      map.set(u.id, {
        id: u.id,
        name: u.name,
        mosqueId: mIds[0] || u.mosqueId,
        mosqueIds: mIds,
        mosquesLabel: formatUserMosquesLabel(u, mosqueById, halaqat, ''),
        roleLabel: ROLE_TO_LABEL[u.role] || u.roleTitle,
      });
    };
    if (c.leadTeacherId && userById.get(c.leadTeacherId)) {
      addUser(userById.get(c.leadTeacherId)!);
    }
    for (const id of c.memberIds || []) {
      const u = userById.get(id);
      if (u) addUser(u);
    }
    for (const u of users) {
      if (u.quranCommitteeId === c.id && u.role !== 'student') {
        addUser(u);
      }
    }
    if (map.size === 0 && c.sheikhNames) {
      c.sheikhNames
        .split(/[،,]/)
        .map((n) => n.trim())
        .filter(Boolean)
        .forEach((name, idx) => {
          const matchedUser = users.find((u) => u.name.trim() === name);
          if (matchedUser) {
            addUser(matchedUser);
          } else {
            map.set(`name:${idx}:${name}`, {
              id: `name:${idx}:${name}`,
              name,
              mosqueId: c.mosqueId || undefined,
              mosqueIds: c.mosqueId ? [c.mosqueId] : [],
              mosquesLabel: c.mosqueId ? mosqueById.get(c.mosqueId)?.name || '' : '',
              roleLabel: 'عضو لجنة',
            });
          }
        });
    }
    return Array.from(map.values());
  };

  const resolveStudentMosqueId = (s: UserProfile): string => {
    if (s.mosqueId) return s.mosqueId;
    if (s.halqaId) return halqaById.get(s.halqaId)?.mosqueId || '';
    return '';
  };

  const getScoreForMemberOnStudent = (memberName: string, student: UserProfile): number | null => {
    const evals = student.examEvaluations || [];
    if (evals.length > 0) {
      const matchedPcts: number[] = [];
      for (const ev of evals) {
        if (ev.evaluator1Name && ev.evaluator1Name.trim() === memberName.trim()) {
          const p = calcPctFromEntries(ev.evaluator1Scores);
          if (p !== null) matchedPcts.push(p);
        }
        if (ev.evaluator2Name && ev.evaluator2Name.trim() === memberName.trim()) {
          const p = calcPctFromEntries(ev.evaluator2Scores);
          if (p !== null) matchedPcts.push(p);
        }
      }
      if (matchedPcts.length > 0) {
        return Math.round((matchedPcts.reduce((a, b) => a + b, 0) / matchedPcts.length) * 10) / 10;
      }
    }
    if (student.examScore !== null && student.examScore !== undefined) {
      return student.examScore;
    }
    return null;
  };

  if (committees.length === 0) {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
        <span className="material-symbols-outlined text-[36px] text-light-primary">analytics</span>
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          لا توجد لجان لعرض أداء الأعضاء بعد
        </h2>
        <p className="text-body-md text-light-on-surface-variant max-w-md">
          بعد تشكيل لجان التقييم وإجراء الاختبارات، سيظهر هنا متوسط تقييم كل محكّم موزعاً على المساجد.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {committees.map((c) => {
        const members = resolveMemberObjects(c);
        const committeeStudents = students.filter((s) => s.quranCommitteeId === c.id);
        const evaluatedStudents = committeeStudents.filter(
          (s) => s.hasTested || (s.examScore !== null && s.examScore !== undefined)
        );

        return (
          <section
            key={c.id}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col"
          >
            <div className="px-5 py-4 bg-light-surface-container-low border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">{c.name}</h2>
                <span className="text-body-sm text-light-on-surface-variant">
                  {(c.mosqueId && mosqueById.get(c.mosqueId)?.name) || 'مقر المجمع الرئيسي'} •{' '}
                  {members.length} أعضاء
                </span>
              </div>
              <span className="px-3 py-1 rounded-full bg-info-container text-on-info-container font-label text-label-md tabular-nums">
                تم تقييم {evaluatedStudents.length} من أصل {committeeStudents.length} طالباً
              </span>
            </div>

            {members.length === 0 ? (
              <div className="p-6 text-center text-light-on-surface-variant">
                لم يُدرج أعضاء محكّمون لهذه اللجنة بعد.
              </div>
            ) : (
              <div className="p-4 sm:p-5 flex flex-col gap-4">
                {members.map((member) => {
                  const ownMosqueName = member.mosquesLabel || undefined;

                  // Group committee evaluated students by mosque + 'other'
                  const byMosque = new Map<string, number[]>();
                  const ownMosqueScores: number[] = [];

                  for (const st of evaluatedStudents) {
                    const score = getScoreForMemberOnStudent(member.name, st);
                    if (score === null) continue;
                    const stMosqueId = resolveStudentMosqueId(st);
                    const groupKey = stMosqueId && mosqueById.has(stMosqueId) ? stMosqueId : '__other__';
                    const arr = byMosque.get(groupKey) || [];
                    arr.push(score);
                    byMosque.set(groupKey, arr);

                    if (stMosqueId && member.mosqueIds.includes(stMosqueId)) {
                      ownMosqueScores.push(score);
                    }
                  }

                  const ownAvg =
                    ownMosqueScores.length > 0
                      ? (ownMosqueScores.reduce((a, b) => a + b, 0) / ownMosqueScores.length).toFixed(1)
                      : null;

                  // Ensure mosques present in complex + any 'other' are nicely ordered
                  const orderedGroupKeys = [
                    ...mosques.map((m) => m.id).filter((id) => byMosque.has(id)),
                    ...(byMosque.has('__other__') ? ['__other__'] : []),
                  ];

                  return (
                    <article
                      key={member.id}
                      className="rounded-md border border-light-outline-variant bg-light-surface-container-low/60 p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <strong className="font-headline text-title-md text-light-on-surface">
                            {member.name}
                          </strong>
                          <span className="block text-body-sm text-light-on-surface-variant">
                            {member.roleLabel}
                            {ownMosqueName ? ` • مسجده الأساسي: ${ownMosqueName}` : ''}
                          </span>
                        </div>

                        <div className="px-3 py-1.5 rounded-sm bg-warning-container text-on-warning-container border border-warning/30 font-label text-label-md tabular-nums">
                          تقييم طلاب مسجده{ownMosqueName ? ` (${ownMosqueName})` : ''}:{' '}
                          {ownAvg !== null ? `${ownAvg}% (${ownMosqueScores.length} طالباً)` : 'لا يوجد طلاب بعد'}
                        </div>
                      </div>

                      {orderedGroupKeys.length === 0 ? (
                        <div className="text-body-sm text-light-on-surface-variant">
                          لا توجد تقييمات مرصودة لهذا العضو في هذه اللجنة حتى الآن.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {orderedGroupKeys.map((gKey) => {
                            const scores = byMosque.get(gKey) || [];
                            const avg = (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1);
                            const label =
                              gKey === '__other__'
                                ? 'أخرى'
                                : mosqueById.get(gKey)?.name || 'مسجد';
                            const isOwn = member.mosqueIds.includes(gKey);

                            return (
                              <div
                                key={gKey}
                                className={`p-3 rounded border flex items-center justify-between gap-2 ${
                                  isOwn
                                    ? 'bg-info-container/40 border-light-primary/40'
                                    : 'bg-light-surface-container-lowest border-light-outline-variant'
                                }`}
                              >
                                <div className="min-w-0">
                                  <span className="block font-medium text-body-md text-light-on-surface truncate">
                                    {label}
                                  </span>
                                  <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                                    {scores.length} طالباً
                                  </span>
                                </div>
                                <strong className="font-mono text-title-md text-success tabular-nums shrink-0">
                                  {avg}%
                                </strong>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
