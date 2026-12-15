import React, { useMemo } from 'react';
import { SupervisorTaskRecord, TaskFailureRecord, TaskType } from '../types';

interface AdminStaffHistoryProps {
  currentUserId: string;
  tasks: SupervisorTaskRecord[];
  taskFailures?: TaskFailureRecord[];
}

const TYPE_LABEL: Record<TaskType, string> = {
  idle_sheikh: 'تنبيه شيخ متوقف',
  teacher_request: 'نداء معلم',
  committee_transfer: 'نقل طالب',
  late_student: 'توجيه طالب متأخر',
  early_return_replace: 'استبدال انصراف مبكر',
  general: 'مهمة ميدانية',
};

type HistoryRow =
  | {
      kind: 'done';
      id: string;
      claimedAt?: string | null;
      completedAt: string;
      taskType: TaskType;
      title: string;
      description?: string;
      durationSeconds: number | null;
      durationMinutes?: number | null;
    }
  | {
      kind: 'failed';
      id: string;
      claimedAt?: string | null;
      completedAt: string;
      taskType: TaskType;
      title: string;
      reason: string;
      durationSeconds: number;
    };

function formatClockHHmm(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export const AdminStaffHistory: React.FC<AdminStaffHistoryProps> = ({
  currentUserId,
  tasks,
  taskFailures = [],
}) => {
  const formatSeconds = (secs: number | null | undefined) => {
    if (secs === null || secs === undefined || !Number.isFinite(secs)) return '—';
    const safe = Math.max(1, Math.round(secs));
    if (safe < 60) return `${safe} ث`;
    const mins = Math.floor(safe / 60);
    const remSecs = safe % 60;
    return `${mins} د ${remSecs} ث`;
  };

  const { rows, doneCount, failedCount } = useMemo(() => {
    const doneRows: HistoryRow[] = tasks
      .filter((t) => t.assignedToId === currentUserId && t.status === 'done')
      .map((t) => {
        const secs =
          t.claimedAt && t.completedAt
            ? Math.max(
                1,
                Math.round(
                  (new Date(t.completedAt).getTime() - new Date(t.claimedAt).getTime()) / 1000
                )
              )
            : null;
        return {
          kind: 'done' as const,
          id: `done:${t.id}`,
          claimedAt: t.claimedAt || null,
          completedAt: t.completedAt || t.createdAt,
          taskType: t.taskType || 'general',
          title: t.title,
          description: t.description,
          durationSeconds: secs,
          durationMinutes: t.durationMinutes ?? null,
        };
      });

    const failedRows: HistoryRow[] = taskFailures
      .filter((f) => f.adminId === currentUserId)
      .map((f) => ({
        kind: 'failed' as const,
        id: `fail:${f.id}`,
        claimedAt: f.claimedAt || null,
        completedAt: f.failedAt || f.claimedAt,
        taskType: f.taskType || 'committee_transfer',
        title: f.taskTitle,
        reason: f.reason,
        durationSeconds: f.durationSeconds,
      }));

    const merged = [...doneRows, ...failedRows].sort(
      (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
    );

    return {
      rows: merged,
      doneCount: doneRows.length,
      failedCount: failedRows.length,
    };
  }, [tasks, taskFailures, currentUserId]);

  return (
    <div className="flex flex-col gap-5">
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            سجل مهامي المنجزة والفاشلة
          </h2>
          <span className="text-body-sm text-light-on-surface-variant">
            توثيق ساعة ودقيقة الاستلام وساعة ودقيقة التسليم والمدة المستغرقة لكل مهمة
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="px-3.5 py-1.5 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums">
            منجزة: {doneCount}
          </span>
          {failedCount > 0 && (
            <span className="px-3.5 py-1.5 rounded-full bg-light-error text-light-on-error font-label text-label-md tabular-nums">
              فشل: {failedCount}
            </span>
          )}
        </div>
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">وقت الاستلام</th>
                <th className="px-4 py-3 font-medium">وقت التسليم</th>
                <th className="px-4 py-3 font-medium">النوع</th>
                <th className="px-4 py-3 font-medium">المهمة / السبب</th>
                <th className="px-4 py-3 font-medium">مدة التنفيذ</th>
                <th className="px-4 py-3 font-medium">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-light-on-surface-variant">
                    لا توجد مهام مسجلة لك بعد في هذا اليوم القرآني.
                  </td>
                </tr>
              ) : (
                rows.map((row) =>
                  row.kind === 'failed' ? (
                    <tr
                      key={row.id}
                      className="bg-light-error-container/40 text-light-on-error-container"
                    >
                      <td className="px-4 py-3 font-mono tabular-nums text-body-sm">
                        <span dir="ltr">{formatClockHHmm(row.claimedAt)}</span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-body-sm">
                        <span dir="ltr">{formatClockHHmm(row.completedAt)}</span>
                      </td>
                      <td className="px-4 py-3 text-body-sm">
                        <span className="px-2.5 py-0.5 rounded bg-light-error-container border border-light-error/30 font-label">
                          {TYPE_LABEL[row.taskType] || 'نقل طالب'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <strong className="block font-medium text-light-error">
                          {row.title}
                        </strong>
                        <span className="block text-body-sm font-label text-light-on-error-container mt-0.5">
                          السبب: {row.reason}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-body-sm text-light-error">
                        {formatSeconds(row.durationSeconds)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-3 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-label-md">
                          فشل
                        </span>
                      </td>
                    </tr>
                  ) : (
                    <tr key={row.id}>
                      <td className="px-4 py-3 font-mono tabular-nums text-body-sm text-light-primary">
                        <span dir="ltr">{formatClockHHmm(row.claimedAt)}</span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-body-sm text-light-on-surface-variant">
                        <span dir="ltr">{formatClockHHmm(row.completedAt)}</span>
                      </td>
                      <td className="px-4 py-3 text-body-sm">
                        <span className="px-2.5 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant">
                          {TYPE_LABEL[row.taskType] || 'مهمة ميدانية'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <strong className="block font-medium text-light-on-surface">
                          {row.title}
                        </strong>
                        {row.description && (
                          <span className="block text-body-sm text-light-on-surface-variant">
                            {row.description}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-body-sm">
                        <span>{formatSeconds(row.durationSeconds)}</span>
                        {row.durationMinutes && (
                          <span className="block text-[11px] text-light-on-surface-variant">
                            المهلة: {row.durationMinutes} د
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                          مكتملة
                        </span>
                      </td>
                    </tr>
                  )
                )
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
