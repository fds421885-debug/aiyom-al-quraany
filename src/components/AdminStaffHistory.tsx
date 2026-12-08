import React, { useMemo } from 'react';
import { SupervisorTaskRecord, TaskType } from '../types';

interface AdminStaffHistoryProps {
  currentUserId: string;
  tasks: SupervisorTaskRecord[];
}

const TYPE_LABEL: Record<TaskType, string> = {
  idle_sheikh: 'تنبيه شيخ متوقف',
  teacher_request: 'نداء معلم',
  committee_transfer: 'نقل لجنة',
  late_student: 'توجيه طالب متأخر',
  early_return_replace: 'استبدال انصراف مبكر',
  general: 'مهمة ميدانية',
};

export const AdminStaffHistory: React.FC<AdminStaffHistoryProps> = ({
  currentUserId,
  tasks,
}) => {
  const completedTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.assignedToId === currentUserId && t.status === 'done')
        .sort(
          (a, b) =>
            new Date(b.completedAt || b.createdAt).getTime() -
            new Date(a.completedAt || a.createdAt).getTime()
        ),
    [tasks, currentUserId]
  );

  const formatDuration = (claimed?: string | null, completed?: string | null) => {
    if (!claimed || !completed) return '—';
    const secs = Math.max(
      1,
      Math.round((new Date(completed).getTime() - new Date(claimed).getTime()) / 1000)
    );
    if (secs < 60) return `${secs} ث`;
    const mins = Math.floor(secs / 60);
    const remSecs = secs % 60;
    return `${mins} د ${remSecs} ث`;
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            سجل مهامي المنجزة
          </h2>
          <span className="text-body-sm text-light-on-surface-variant">
            كافة المهام اللحظية التي استلمتها وأتممتها خلال اليوم القرآني
          </span>
        </div>
        <span className="px-3.5 py-1.5 rounded-full bg-success-container text-on-success-container font-mono text-title-md tabular-nums">
          {completedTasks.length}
        </span>
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">الوقت</th>
                <th className="px-4 py-3 font-medium">النوع</th>
                <th className="px-4 py-3 font-medium">المهمة</th>
                <th className="px-4 py-3 font-medium">مدة التنفيذ</th>
                <th className="px-4 py-3 font-medium">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {completedTasks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-light-on-surface-variant">
                    لم تُتم أي مهام لحظية بعد في هذا اليوم القرآني.
                  </td>
                </tr>
              ) : (
                completedTasks.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-mono tabular-nums text-body-sm text-light-on-surface-variant">
                      {new Date(t.completedAt || t.createdAt).toLocaleTimeString('ar-SA', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-3 text-body-sm">
                      <span className="px-2.5 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant">
                        {TYPE_LABEL[t.taskType || 'general'] || 'مهمة ميدانية'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <strong className="block font-medium text-light-on-surface">
                        {t.title}
                      </strong>
                      {t.description && (
                        <span className="block text-body-sm text-light-on-surface-variant">
                          {t.description}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-body-sm">
                      {formatDuration(t.claimedAt, t.completedAt)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                        مكتملة
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
