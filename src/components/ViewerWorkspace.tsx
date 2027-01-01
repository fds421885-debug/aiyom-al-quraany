import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { canRolePerformAction } from '../lib/motherSync';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  ROLE_TO_LABEL,
  UserProfile,
} from '../types';
import { userBelongsToMosque } from '../utils/mosqueHelpers';

/**
 * «عارض» (viewer) workspace — READ-ONLY, bound to his complex + mosque
 * (no circle). Lists and reports for that mosque only: students,
 * teachers, staff, halaqat, committees and summary reports. There are
 * NO add / edit / disable / delete / link-creation controls anywhere
 * here, and canRolePerformAction enforces the same in the service
 * layer (registration-link creation throws for a viewer creator).
 */
interface ViewerWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

type ViewerTab = 'overview' | 'students' | 'teachers' | 'staff' | 'reports';

const TABS: Array<{ id: ViewerTab; label: string; icon: string }> = [
  { id: 'overview', label: 'نظرة عامة', icon: 'visibility' },
  { id: 'students', label: 'الطلاب', icon: 'school' },
  { id: 'teachers', label: 'المعلمون', icon: 'menu_book' },
  { id: 'staff', label: 'الطاقم', icon: 'badge' },
  { id: 'reports', label: 'التقارير', icon: 'summarize' },
];

export const ViewerWorkspace: React.FC<ViewerWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [tab, setTab] = useState<ViewerTab>('overview');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosque, setMosque] = useState<MosqueRecord | null>(null);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [committeesCount, setCommitteesCount] = useState(0);

  const mosqueId = currentUser.mosqueId ?? currentUser.mosqueIds?.[0] ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    const resolved = await resolveManagerComplex(currentUser);
    const target = resolved.data ?? null;
    setComplex(target);
    if (!target || !mosqueId) {
      setLoading(false);
      return;
    }
    const snap = await fetchComplexWorkspaceSnapshot(target.id);
    setLoading(false);
    if (!snap.data) return;
    // Scope enforcement: ONLY his mosque, its halaqat and its people.
    setMosque(snap.data.mosques.find((m) => m.id === mosqueId) ?? null);
    const scopedHalaqat = snap.data.halaqat.filter((h) => h.mosqueId === mosqueId);
    setHalaqat(scopedHalaqat);
    setUsers(
      snap.data.users.filter(
        (u) => u.isActive && userBelongsToMosque(u, mosqueId, scopedHalaqat),
      ),
    );
    setCommitteesCount(
      snap.data.committees.filter((c) => !c.mosqueId || c.mosqueId === mosqueId).length,
    );
  }, [currentUser, mosqueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const byRole = useCallback(
    (roles: string[]) =>
      users.filter((u) =>
        [u.role, ...(u.roleAssignments ?? []).map((a) => a.role)].some((r) =>
          roles.includes(r),
        ),
      ),
    [users],
  );
  const students = useMemo(() => byRole(['student']), [byRole]);
  const teachers = useMemo(() => byRole(['teacher']), [byRole]);
  const staff = useMemo(
    () =>
      byRole([
        'edu_supervisor', 'admin_supervisor', 'supervisor',
        'edu_coordinator', 'coordinator', 'admin_staff', 'display',
      ]),
    [byRole],
  );

  const report = useMemo(() => {
    const present = students.filter((u) => u.attendanceStatus === 'حاضر').length;
    const recited = students.filter((u) => u.recitationStatus === 'سمّع كاملاً').length;
    const tested = students.filter((u) => u.hasTested);
    const avgScore = tested.length
      ? Math.round(
          tested.reduce((sum, u) => sum + (u.examScore ?? 0), 0) / tested.length,
        )
      : null;
    const top = [...students]
      .filter((u) => typeof u.examScore === 'number')
      .sort((a, b) => (b.examScore ?? 0) - (a.examScore ?? 0))
      .slice(0, 10);
    return { present, recited, testedCount: tested.length, avgScore, top };
  }, [students]);

  const filtered = (list: UserProfile[]) => {
    const q = search.trim();
    return q ? list.filter((u) => u.name.includes(q)) : list;
  };

  const halqaName = (u: UserProfile) =>
    halaqat.find((h) => h.id === u.halqaId)?.name || u.halqaName || '—';

  const renderList = (list: UserProfile[], empty: string) => (
    <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
      {filtered(list).length === 0 ? (
        <p className="p-8 text-center text-body-sm text-light-on-surface-variant">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-right border-collapse">
            <thead>
              <tr className="bg-light-surface-container-low border-b border-light-outline-variant text-label-sm font-label text-light-on-surface-variant">
                <th className="py-3 px-4">الاسم</th>
                <th className="py-3 px-3">الدور</th>
                <th className="py-3 px-3">الحلقة</th>
                <th className="py-3 px-3">الحضور</th>
                <th className="py-3 px-3">التسميع</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/60 text-body-sm">
              {filtered(list).map((u) => (
                <tr key={u.id} className="hover:bg-light-surface-container-low/50">
                  <td className="py-3 px-4 font-medium text-light-on-surface">{u.name}</td>
                  <td className="py-3 px-3">
                    <span className="inline-flex px-2.5 py-0.5 rounded-full font-label text-[12px] bg-info-container text-on-info-container">
                      {ROLE_TO_LABEL[u.role] || u.roleTitle}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-light-on-surface-variant">{halqaName(u)}</td>
                  <td className="py-3 px-3 text-light-on-surface-variant">{u.attendanceStatus}</td>
                  <td className="py-3 px-3 text-light-on-surface-variant">{u.recitationStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  const statCard = (label: string, value: React.ReactNode, icon: string) => (
    <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-1.5">
      <span className="flex items-center justify-between font-label text-label-md text-light-on-surface-variant">
        {label}
        <span className="material-symbols-outlined text-[20px] text-light-primary">{icon}</span>
      </span>
      <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
        {value}
      </strong>
    </div>
  );

  return (
    <div dir="rtl" className="min-h-screen bg-light-surface text-light-on-surface">
      <header className="border-b border-light-outline-variant bg-light-surface-container-lowest/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="min-w-0">
            <h1 className="font-headline text-headline-sm flex flex-wrap items-center gap-2">
              {currentUser.name}
              <span className="inline-flex items-center rounded-full bg-info-container px-2.5 py-0.5 text-label-sm font-label text-on-info-container">
                عارض
              </span>
              <span className="inline-flex items-center rounded-full bg-light-surface-container-low px-2.5 py-0.5 text-label-sm font-label text-light-on-surface-variant">
                قراءة فقط
              </span>
            </h1>
            <p className="text-body-sm text-light-on-surface-variant">
              {complex?.name || currentUser.assignedComplex || 'المجمع'}
              {' — '}
              {mosque?.name || currentUser.mosqueName || 'المسجد'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canRolePerformAction(currentUser.role, 'refresh') && (
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-sm border border-light-outline-variant px-3 py-2 font-label text-label-md hover:bg-light-surface-container-low touch-manipulation"
              >
                <span className="material-symbols-outlined text-[18px]">refresh</span>
                تحديث
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-sm bg-light-primary px-3 py-2 font-label text-label-md text-light-on-primary hover:bg-light-primary-container touch-manipulation"
            >
              <span className="material-symbols-outlined text-[18px]">logout</span>
              خروج
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl flex-wrap gap-1.5 px-4 pb-3" aria-label="أقسام العارض">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-md touch-manipulation ${
                tab === t.id
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-5">
        {loading ? (
          <p className="p-8 text-center text-body-sm text-light-on-surface-variant">
            جارٍ تحميل بيانات مسجدك…
          </p>
        ) : !mosqueId || !complex ? (
          <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center">
            <p className="font-headline text-title-md">نطاق حسابك غير مكتمل</p>
            <p className="mt-1 text-body-sm text-light-on-surface-variant">
              حساب «عارض» يجب أن يرتبط بمجمع ومسجد. تواصل مع إدارة المجمع لاستكمال النطاق.
            </p>
          </section>
        ) : (
          <>
            {(tab === 'students' || tab === 'teachers' || tab === 'staff') && (
              <label className="relative block max-w-sm">
                <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2">
                  search
                </span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث بالاسم…"
                  className="w-full h-10 pr-9 pl-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm focus:border-light-primary focus:outline-none"
                />
              </label>
            )}

            {tab === 'overview' && (
              <>
                <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {statCard('الطلاب', students.length, 'school')}
                  {statCard('المعلمون', teachers.length, 'menu_book')}
                  {statCard('الحلقات', halaqat.length, 'groups')}
                  {statCard('اللجان', committeesCount, 'gavel')}
                </section>
                <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
                  <h2 className="font-headline text-headline-sm">حلقات المسجد</h2>
                  {halaqat.length === 0 ? (
                    <p className="text-body-sm text-light-on-surface-variant">لا توجد حلقات بعد.</p>
                  ) : (
                    <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {halaqat.map((h) => (
                        <li
                          key={h.id}
                          className="rounded-sm border border-light-outline-variant/70 px-3 py-2 text-body-sm"
                        >
                          <strong className="font-medium">{h.name}</strong>
                          <span className="text-light-on-surface-variant">
                            {' — '}
                            {students.filter((u) => u.halqaId === h.id).length} طالب
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}

            {tab === 'students' && renderList(students, 'لا يوجد طلاب في مسجدك بعد.')}
            {tab === 'teachers' && renderList(teachers, 'لا يوجد معلمون في مسجدك بعد.')}
            {tab === 'staff' && renderList(staff, 'لا يوجد طاقم في مسجدك بعد.')}

            {tab === 'reports' && (
              <>
                <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {statCard('حاضر اليوم', `${report.present} / ${students.length}`, 'how_to_reg')}
                  {statCard('سمّع كاملاً', report.recited, 'record_voice_over')}
                  {statCard('اختُبر', report.testedCount, 'quiz')}
                  {statCard('متوسط الدرجة', report.avgScore ?? '—', 'leaderboard')}
                </section>
                <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
                  <h2 className="font-headline text-headline-sm">أوائل الطلاب بالدرجة</h2>
                  {report.top.length === 0 ? (
                    <p className="text-body-sm text-light-on-surface-variant">
                      لا توجد درجات مسجلة بعد.
                    </p>
                  ) : (
                    <ol className="flex flex-col gap-2">
                      {report.top.map((u, i) => (
                        <li
                          key={u.id}
                          className="flex items-center justify-between gap-2 rounded-sm border border-light-outline-variant/70 px-3 py-2 text-body-sm"
                        >
                          <span>
                            {i + 1}. {u.name}
                            <span className="text-light-on-surface-variant"> — {halqaName(u)}</span>
                          </span>
                          <strong className="tabular-nums">{u.examScore}</strong>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
};
