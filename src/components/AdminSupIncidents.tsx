import React, { useMemo, useState } from 'react';
import {
  buildTelLink,
  buildWhatsAppLink,
  createAdminIncident,
  createSupervisorTask,
  isStudentTransferTask,
  resolveAdminIncident,
} from '../services/platformService';
import {
  AdminIncidentRecord,
  IncidentType,
  MosqueRecord,
  QuranDayScheduleRecord,
  SupervisorTaskRecord,
  TaskFailureRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { LiveBusRouteMapModal } from './GoogleMapsWidgets';
import { AppSelect } from './AppSelect';
import { PhoneInput } from './PhoneInput';

export interface UnifiedIncidentItem {
  id: string;
  sourceKey?: string | null;
  type: IncidentType;
  severityLabel: string;
  severityTone: 'error' | 'warning' | 'info';
  title: string;
  subLabel: string;
  description: string;
  contactName: string;
  contactPhone: string;
  solved: boolean;
  assignedAdminId?: string | null;
  resolutionNote?: string;
  solvedAt?: string | null;
  createdAt: string;
  relatedBusId?: string | null;
}

const TRANSFER_STUMBLE_THRESHOLD_MS = 3 * 60 * 1000;

function formatElapsedClock(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function safeTimestampMs(iso?: string | null): number {
  if (!iso) return NaN;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function formatSafeIncidentTime(iso?: string | null): string {
  const ms = safeTimestampMs(iso);
  if (!Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

export function computeUnifiedIncidents(params: {
  buses: TransportBusRecord[];
  mosques: MosqueRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  taskFailures?: TaskFailureRecord[];
  schedule: QuranDayScheduleRecord | null;
  incidents: AdminIncidentRecord[];
  nowMs?: number;
}): UnifiedIncidentItem[] {
  const {
    buses = [],
    mosques = [],
    users = [],
    tasks = [],
    taskFailures = [],
    schedule,
    incidents = [],
    nowMs = Date.now(),
  } = params;

  const mosqueById = new Map(mosques.map((m) => [m.id, m]));
  const userById = new Map(users.map((u) => [u.id, u]));
  const adminStaffByMosque = new Map<string, UserProfile>();
  for (const u of users) {
    if (u.role === 'admin_staff' && u.mosqueId && !adminStaffByMosque.has(u.mosqueId)) {
      adminStaffByMosque.set(u.mosqueId, u);
    }
  }

  const solvedSourceKeys = new Set(
    incidents.filter((i) => i.solved && i.sourceKey).map((i) => i.sourceKey as string)
  );
  const existingDbSourceKeys = new Set(
    incidents.filter((i) => Boolean(i.sourceKey)).map((i) => i.sourceKey as string)
  );

  const scheduleEndMs = safeTimestampMs(schedule?.endsAt);
  const isDayExpired = Number.isFinite(scheduleEndMs) && nowMs > scheduleEndMs;
  const fallbackIso = new Date(nowMs).toISOString();

  const items: UnifiedIncidentItem[] = [];

  // 1) Auto-detected: Bus filling > 20 minutes & route arrival <= 10 mins (active only when day hasn't expired)
  if (!isDayExpired) {
    for (const bus of buses) {
      const passengerCount = Array.isArray(bus.passengerIds) ? bus.passengerIds.length : 0;

      if (bus.status === 'توّه يعبّي') {
        const startIso = bus.fillingStartedAt || bus.statusUpdatedAt || bus.createdAt || fallbackIso;
        const startMs = safeTimestampMs(startIso);
        if (Number.isFinite(startMs)) {
          const elapsedMins = Math.floor((nowMs - startMs) / 60000);
          const sourceKey = `bus_fill:${bus.id}`;
          if (elapsedMins >= 20 && !solvedSourceKeys.has(sourceKey) && !existingDbSourceKeys.has(sourceKey)) {
            const mosque = bus.mosqueId ? mosqueById.get(bus.mosqueId) : undefined;
            const mosqueAdmin = bus.mosqueId ? adminStaffByMosque.get(bus.mosqueId) : undefined;
            items.push({
              id: `auto:${sourceKey}`,
              sourceKey,
              type: 'bus_fill',
              severityLabel: `تأخر تعبئة (${elapsedMins} دقيقة)`,
              severityTone: 'warning',
              title: `تأخر تعبئة ${bus.name} أكثر من 20 دقيقة`,
              subLabel: mosque ? `مسجد ${mosque.name}` : 'الباص غير مربوط بمسجد',
              description: `الباص بقيادة ${bus.driverName} لا يزال في حالة «توّه يعبّي» منذ ${elapsedMins} دقيقة مع ${passengerCount} راكب. يرجى التواصل السريع للاطمئنان وتحريك الرحلة.`,
              contactName: mosqueAdmin ? `${bus.driverName} / إداري المسجد: ${mosqueAdmin.name}` : bus.driverName,
              contactPhone: mosqueAdmin?.phone || bus.driverPhone || '',
              solved: false,
              createdAt: startIso,
              relatedBusId: bus.id,
            });
          }
        }
      }

      // 2) Auto-detected: Bus still on the road with <= 10 mins remaining until Quran Day start
      if (bus.status === 'في الطريق' && schedule) {
        const startMs = safeTimestampMs(schedule.startsAt);
        if (Number.isFinite(startMs)) {
          const minsLeft = Math.ceil((startMs - nowMs) / 60000);
          const sourceKey = `route_delay:${bus.id}`;
          if (minsLeft <= 10 && !solvedSourceKeys.has(sourceKey) && !existingDbSourceKeys.has(sourceKey)) {
            const mosque = bus.mosqueId ? mosqueById.get(bus.mosqueId) : undefined;
            const mosqueAdmin = bus.mosqueId ? adminStaffByMosque.get(bus.mosqueId) : undefined;
            const overdueText =
              minsLeft <= 0
                ? `اليوم القرآني بدأ بالفعل والباص لم يصل بعد`
                : `متبقي ${minsLeft} دقيقة فقط على بداية اليوم القرآني`;
            items.push({
              id: `auto:${sourceKey}`,
              sourceKey,
              type: 'route_delay',
              severityLabel: minsLeft <= 0 ? 'تأخر عن الموعد' : `متبقي ${minsLeft} د`,
              severityTone: 'error',
              title: `تنبيه وصول ${bus.name} — ${overdueText}`,
              subLabel: mosque ? `قادم من ${mosque.name}` : 'رحلة نقل جارية',
              description: `السائق ${bus.driverName} لا يزال في الطريق (${passengerCount} طالب). يمكنك متابعة مسار الباص عبر خرائط جوجل والتحقق من زمن الوصول أو التواصل المباشر.`,
              contactName: mosqueAdmin ? `${bus.driverName} / إداري المسجد: ${mosqueAdmin.name}` : bus.driverName,
              contactPhone: mosqueAdmin?.phone || bus.driverPhone || '',
              solved: false,
              createdAt: bus.departedAt || bus.statusUpdatedAt || bus.createdAt || fallbackIso,
              relatedBusId: bus.id,
            });
          }
        }
      }
    }
  }

  // 2.5) Auto-detected: Admin Staff taking > 3 minutes on a student transfer OR exceeding custom duration
  const activeStumbleKeys = new Set<string>();
  for (const task of tasks) {
    if (task.status !== 'doing' || !task.claimedAt) continue;
    const claimedMs = new Date(task.claimedAt).getTime();
    if (!Number.isFinite(claimedMs)) continue;
    const elapsedMs = Math.max(0, nowMs - claimedMs);
    const assignee = task.assignedToId ? userById.get(task.assignedToId) : undefined;
    const mosque = assignee?.mosqueId ? mosqueById.get(assignee.mosqueId) : undefined;

    if (isStudentTransferTask(task) && elapsedMs > TRANSFER_STUMBLE_THRESHOLD_MS) {
      const sourceKey = `transfer_stumble:${task.id}:${task.assignedToId || 'unknown'}`;
      activeStumbleKeys.add(`${task.id}:${task.assignedToId || 'unknown'}`);
      if (!solvedSourceKeys.has(sourceKey) && !existingDbSourceKeys.has(sourceKey)) {
        items.push({
          id: `auto:${sourceKey}`,
          sourceKey,
          type: 'field_issues',
          severityLabel: `تعثر نقل طالب (${formatElapsedClock(elapsedMs)})`,
          severityTone: 'error',
          title: `تنبيه تعثر: تأخر الإداري «${assignee?.name || 'غير معروف'}» في نقل الطالب (> 3 دقائق)`,
          subLabel: mosque ? `مسجد ${mosque.name}` : 'مهمة نقل طالب جارية',
          description: `استلم الإداري المهمة «${task.title}» منذ ${formatElapsedClock(elapsedMs)} ولم يسلّمها بعد. تواصل معه عبر واتساب أو الاتصال للتحقق وحل التعثر.`,
          contactName: assignee?.name || 'الإداري المعني',
          contactPhone: assignee?.phone || '',
          solved: false,
          assignedAdminId: assignee?.id || null,
          createdAt: task.claimedAt || fallbackIso,
        });
      }
      continue;
    }

    if (
      typeof task.durationMinutes === 'number' &&
      task.durationMinutes > 0 &&
      elapsedMs > task.durationMinutes * 60_000
    ) {
      const sourceKey = `task_overdue:${task.id}:${task.assignedToId || 'unknown'}`;
      if (!solvedSourceKeys.has(sourceKey) && !existingDbSourceKeys.has(sourceKey)) {
        items.push({
          id: `auto:${sourceKey}`,
          sourceKey,
          type: 'field_issues',
          severityLabel: `تجاوز مهلة المهمة (${task.durationMinutes} د)`,
          severityTone: 'warning',
          title: `تأخر إنجاز مهمة: ${task.title}`,
          subLabel: assignee ? `مع الإداري: ${assignee.name}` : 'مهمة جارية',
          description: `المهلة المحددة كانت ${task.durationMinutes} دقيقة ومضى ${formatElapsedClock(elapsedMs)} دون تسليمها.`,
          contactName: assignee?.name || 'الإداري المعني',
          contactPhone: assignee?.phone || '',
          solved: false,
          assignedAdminId: assignee?.id || null,
          createdAt: task.claimedAt || fallbackIso,
        });
      }
    }
  }

  for (const f of taskFailures) {
    const stumbleSourceKey = `transfer_stumble:${f.taskId}:${f.adminId}`;
    const failSourceKey = `transfer_fail:${f.id}`;
    if (
      activeStumbleKeys.has(`${f.taskId}:${f.adminId}`) ||
      solvedSourceKeys.has(stumbleSourceKey) ||
      solvedSourceKeys.has(failSourceKey) ||
      existingDbSourceKeys.has(failSourceKey)
    ) {
      continue;
    }
    const admin = userById.get(f.adminId);
    const mosque = admin?.mosqueId ? mosqueById.get(admin.mosqueId) : undefined;
    items.push({
      id: `auto:${failSourceKey}`,
      sourceKey: failSourceKey,
      type: 'field_issues',
      severityLabel: `تعثر تجاوز المهلة`,
      severityTone: 'error',
      title: `تعثر نقل طالب — ${f.adminName}`,
      subLabel: mosque ? `مسجد ${mosque.name}` : 'سحب المهمة لتجاوز المهلة',
      description: `المهمة «${f.taskTitle}» — ${f.reason}. يرجى التواصل مع الإداري لمتابعة سبب التعثر.`,
      contactName: f.adminName,
      contactPhone: admin?.phone || '',
      solved: false,
      assignedAdminId: f.adminId,
      createdAt: f.failedAt || f.claimedAt || fallbackIso,
    });
  }

  // 3) Auto-detected: Tasks without an assignee or unclaimed for > 10 mins
  for (const task of tasks) {
    if (task.status !== 'pending') continue;
    const createdMs = safeTimestampMs(task.createdAt);
    const elapsedMins = Number.isFinite(createdMs) ? Math.floor((nowMs - createdMs) / 60000) : 0;
    const isUnassignedOrDelayed = !task.assignedToId || elapsedMins >= 10;
    const sourceKey = `unclaimed_task:${task.id}`;
    if (isUnassignedOrDelayed && !solvedSourceKeys.has(sourceKey) && !existingDbSourceKeys.has(sourceKey)) {
      const assignee = task.assignedToId ? userById.get(task.assignedToId) : undefined;
      items.push({
        id: `auto:${sourceKey}`,
        sourceKey,
        type: 'unclaimed_task',
        severityLabel: assignee ? `لم تُستلم منذ ${elapsedMins} د` : 'مهمة عامة غير مستلمة',
        severityTone: 'warning',
        title: `مهمة بانتظار الاستلام: ${task.title}`,
        subLabel: assignee ? `المسند إليه: ${assignee.name}` : 'مهمة عامة لجميع الإداريين',
        description:
          task.description ||
          'لم يستلم أحد هذه المهمة حتى الآن. يمكنك توجيهها لإداري محدد أو تولي معالجتها.',
        contactName: assignee?.name || 'إداريو المجمع',
        contactPhone: assignee?.phone || '',
        solved: false,
        createdAt: task.createdAt || fallbackIso,
      });
    }
  }

  // 4) Persisted DB incidents (manual field reports + solved/open DB alerts)
  for (const row of incidents) {
    items.push({
      id: row.id,
      sourceKey: row.sourceKey,
      type: row.type,
      severityLabel: row.severityLabel || 'تعثر ميداني',
      severityTone: row.solved ? 'info' : 'error',
      title: row.title,
      subLabel: row.subLabel || 'تعثر ميداني',
      description: row.description,
      contactName: row.contactName,
      contactPhone: row.contactPhone,
      solved: row.solved,
      assignedAdminId: row.assignedAdminId,
      resolutionNote: row.resolutionNote,
      solvedAt: row.solvedAt,
      createdAt: row.createdAt || fallbackIso,
    });
  }

  items.sort((a, b) => {
    if (a.solved !== b.solved) return a.solved ? 1 : -1;
    const aErr = a.severityTone === 'error' ? 0 : 1;
    const bErr = b.severityTone === 'error' ? 0 : 1;
    if (aErr !== bErr) return aErr - bErr;
    const ta = safeTimestampMs(a.createdAt);
    const tb = safeTimestampMs(b.createdAt);
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  return items;
}

interface AdminSupIncidentsProps {
  complexId: string;
  mosques: MosqueRecord[];
  buses: TransportBusRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  taskFailures?: TaskFailureRecord[];
  schedule: QuranDayScheduleRecord | null;
  incidents: AdminIncidentRecord[];
  isQuranDayLive?: boolean;
  nowMs?: number;
  createModalOpen?: boolean;
  onCloseCreateModal?: () => void;
  onOpenCreateModal?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const AdminSupIncidents: React.FC<AdminSupIncidentsProps> = ({
  complexId,
  mosques,
  buses,
  users,
  tasks,
  taskFailures = [],
  schedule,
  incidents,
  isQuranDayLive = true,
  nowMs,
  createModalOpen = false,
  onCloseCreateModal,
  onOpenCreateModal,
  onRefresh,
  onShowToast,
}) => {
  const [filterType, setFilterType] = useState<'all' | IncidentType>('all');
  const [showSolved, setShowSolved] = useState(false);

  // Manual Incident Creation Modal State
  const [internalAddOpen, setInternalAddOpen] = useState(false);
  const addModalOpen = createModalOpen || internalAddOpen;
  const closeAddModal = () => {
    setInternalAddOpen(false);
    onCloseCreateModal?.();
  };

  const [newTitle, setNewTitle] = useState('');
  const [newSubLabel, setNewSubLabel] = useState('لجان التسميع / حركة الطلاب');
  const [newDescription, setNewDescription] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [creating, setCreating] = useState(false);

  // Resolve Modal State
  const [resolvingItem, setResolvingItem] = useState<UnifiedIncidentItem | null>(null);
  const [assigneeId, setAssigneeId] = useState(''); // '' = myself (admin_supervisor)
  const [resolutionNote, setResolutionNote] = useState('');
  const [createFollowupTask, setCreateFollowupTask] = useState(true);
  const [submittingResolve, setSubmittingResolve] = useState(false);

  // Live Route Modal from alert card
  const [routeBusId, setRouteBusId] = useState<string | null>(null);

  const adminStaffList = useMemo(
    () => users.filter((u) => u.role === 'admin_staff'),
    [users]
  );
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const busById = useMemo(() => new Map(buses.map((b) => [b.id, b])), [buses]);

  const routeBus = useMemo(
    () => (routeBusId ? busById.get(routeBusId) || null : null),
    [busById, routeBusId]
  );

  const unifiedList = useMemo(
    () =>
      computeUnifiedIncidents({
        buses,
        mosques,
        users,
        tasks,
        taskFailures,
        schedule,
        incidents,
        nowMs,
      }),
    [buses, mosques, users, tasks, taskFailures, schedule, incidents, nowMs]
  );

  const filtered = useMemo(() => {
    return unifiedList.filter((item) => {
      if (!showSolved && item.solved) return false;
      if (filterType !== 'all' && item.type !== filterType) return false;
      return true;
    });
  }, [unifiedList, showSolved, filterType]);

  const openCount = unifiedList.filter((i) => !i.solved).length;
  const solvedCount = unifiedList.filter((i) => i.solved).length;

  const handleCopyPhone = async (phone: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(phone);
      } else {
        const el = document.createElement('textarea');
        el.value = phone;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(el);
        if (!copied) throw new Error('copy_failed');
      }
      onShowToast({ type: 'success', text: `تم نسخ الرقم: ${phone}` });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر نسخ الرقم تلقائياً.' });
    }
  };

  const handleCreateFieldIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة عنوان التعثر.' });
      return;
    }
    setCreating(true);
    try {
      const res = await createAdminIncident({
        complexId,
        type: 'field_issues',
        severityLabel: 'تعثر ميداني',
        title: newTitle,
        subLabel: newSubLabel,
        description: newDescription,
        contactName: newContactName,
        contactPhone: newContactPhone,
      });

      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      setNewTitle('');
      setNewDescription('');
      setNewContactName('');
      setNewContactPhone('');
      closeAddModal();
      onShowToast({ type: 'success', text: 'تم تسجيل التعثر الميداني بنجاح.' });
      await onRefresh();
    } catch {
      onShowToast({ type: 'error', text: 'حدث خطأ غير متوقع أثناء تسجيل التعثر.' });
    } finally {
      setCreating(false);
    }
  };

  const handleOpenResolveModal = (item: UnifiedIncidentItem) => {
    setResolvingItem(item);
    setAssigneeId('');
    setResolutionNote('');
    setCreateFollowupTask(isQuranDayLive);
  };

  const handleConfirmResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingItem) return;

    setSubmittingResolve(true);
    try {
      const selectedAdmin = adminStaffList.find((a) => a.id === assigneeId);
      const noteText =
        resolutionNote.trim() ||
        (selectedAdmin
          ? `تم توجيه المعالجة إلى الإداري: ${selectedAdmin.name}`
          : 'تمت المعالجة المباشرة بواسطة المشرف الإداري');

      const res = await resolveAdminIncident({
        incidentId: resolvingItem.id,
        complexId,
        type: resolvingItem.type,
        severityLabel: resolvingItem.severityLabel,
        title: resolvingItem.title,
        subLabel: resolvingItem.subLabel,
        description: resolvingItem.description,
        contactName: resolvingItem.contactName,
        contactPhone: resolvingItem.contactPhone,
        sourceKey: resolvingItem.sourceKey,
        assignedAdminId: assigneeId || null,
        resolutionNote: noteText,
      });

      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }

      let followupError: string | undefined;
      if (assigneeId && createFollowupTask && isQuranDayLive) {
        const taskRes = await createSupervisorTask({
          complexId,
          title: `متابعة تعثر: ${resolvingItem.title}`,
          description: `${noteText}${resolvingItem.contactPhone ? ` — للتواصل: ${resolvingItem.contactPhone}` : ''}`,
          assignedToId: assigneeId,
        });
        followupError = taskRes.error;
      }

      setResolvingItem(null);
      if (followupError) {
        onShowToast({
          type: 'error',
          text: `تم إغلاق التعثر، لكن تعذر إنشاء مهمة المتابعة: ${followupError}`,
        });
      } else {
        onShowToast({ type: 'success', text: 'تم إغلاق التعثر وحفظ المعالجة.' });
      }
      await onRefresh();
    } catch {
      onShowToast({ type: 'error', text: 'تعذر حفظ حل التعثر بسبب خطأ في الاتصال.' });
    } finally {
      setSubmittingResolve(false);
    }
  };

  const tabs: Array<{ id: 'all' | IncidentType; label: string }> = [
    { id: 'all', label: 'الكل' },
    { id: 'field_issues', label: 'تعثرات النقل والميدان' },
    { id: 'bus_fill', label: 'تأخر تعبئة الباص (+20 د)' },
    { id: 'route_delay', label: 'تأخر الوصول (10 د / الزحمة)' },
    { id: 'unclaimed_task', label: 'مهام بدون مستجيب' },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Top Filters & Action Row */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {tabs.map((tab) => {
              const active = filterType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterType(tab.id)}
                  className={`px-3 py-1.5 rounded-sm font-label text-label-md transition-colors ${
                    active
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSolved((v) => !v)}
              className={`px-3 py-1.5 rounded-sm border font-label text-label-md ${
                showSolved
                  ? 'border-light-primary bg-light-primary/10 text-light-primary'
                  : 'border-light-outline-variant text-light-on-surface-variant'
              }`}
            >
              {showSolved ? `إخفاء المحلولة (${solvedCount})` : `عرض المحلولة (${solvedCount})`}
            </button>

            <button
              type="button"
              onClick={() => (onOpenCreateModal ? onOpenCreateModal() : setInternalAddOpen(true))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
            >
              <span className="material-symbols-outlined text-[18px]">add_alert</span>
              <span>تسجيل تعثر ميداني</span>
            </button>
          </div>
        </div>

        <div className="text-body-sm text-light-on-surface-variant flex flex-wrap items-center gap-4">
          <span>
            التعثرات المفتوحة حاليًا: <strong className="text-light-error tabular-nums">{openCount}</strong>
          </span>
          <span>
            يتم رصد تأخر نقل الطلاب (+3 د)، وتجاوز مهلة المهام، وتأخر تعبئة ووصول الباصات تلقائيًا.
          </span>
        </div>
      </section>

      {/* Incident Cards */}
      {filtered.length === 0 ? (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2">
          <span className="material-symbols-outlined text-[36px] text-light-primary">
            verified
          </span>
          <h3 className="font-title text-title-md text-light-on-surface">
            لا توجد تعثرات مفتوحة في هذا القسم
          </h3>
          <p className="text-body-md text-light-on-surface-variant">
            جميع الباصات والمهام وعمليات نقل الطلاب مستقرة حاليًا.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => {
            const waUrl = buildWhatsAppLink(item.contactPhone);
            const linkedBus = item.relatedBusId ? busById.get(item.relatedBusId) : null;

            return (
              <article
                key={item.id}
                className={`bg-light-surface-container-lowest/95 border rounded-md p-4 flex flex-col justify-between gap-3 shadow-sm ${
                  item.solved
                    ? 'border-light-outline-variant opacity-80'
                    : item.severityTone === 'error'
                      ? 'border-light-error/40'
                      : 'border-warning/40'
                }`}
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-label-sm font-label ${
                        item.solved
                          ? 'bg-success-container text-on-success-container'
                          : item.severityTone === 'error'
                            ? 'bg-light-error-container text-light-on-error-container'
                            : 'bg-warning-container text-on-warning-container'
                      }`}
                    >
                      {item.solved ? 'تمت المعالجة' : item.severityLabel}
                    </span>

                    <span className="text-body-sm text-light-on-surface-variant truncate">
                      {item.subLabel}
                    </span>
                  </div>

                  <h3 className="font-title text-title-md text-light-on-surface">{item.title}</h3>
                  {item.description && (
                    <p className="text-body-sm text-light-on-surface-variant leading-relaxed">
                      {item.description}
                    </p>
                  )}

                  {(item.contactName || item.contactPhone) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60">
                      <div className="min-w-0">
                        <span className="block text-label-sm font-label text-light-on-surface truncate">
                          {item.contactName || 'جهة التواصل'}
                        </span>
                        {item.contactPhone && (
                          <span className="font-mono text-body-sm tabular-nums text-light-on-surface-variant" dir="ltr">
                            {item.contactPhone}
                          </span>
                        )}
                      </div>

                      {item.contactPhone && (
                        <div className="flex items-center gap-1.5">
                          {buildTelLink(item.contactPhone) && (
                            <a
                              href={buildTelLink(item.contactPhone)}
                              className="px-2 py-1 rounded-sm border border-light-outline-variant text-label-sm font-label hover:bg-light-surface-container-lowest"
                            >
                              اتصال
                            </a>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 rounded-sm bg-success-container text-on-success-container text-label-sm font-label"
                            >
                              واتساب
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopyPhone(item.contactPhone)}
                            className="px-2 py-1 rounded-sm border border-light-outline-variant text-label-sm font-label"
                          >
                            نسخ
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {item.solved && item.resolutionNote && (
                    <div className="p-2.5 rounded-sm bg-success-container/40 border border-success/20 text-body-sm text-on-success-container">
                      <strong>المعالجة:</strong> {item.resolutionNote}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/50">
                  {linkedBus ? (
                    <button
                      type="button"
                      onClick={() => setRouteBusId(linkedBus.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-light-primary text-light-primary font-label text-label-md hover:bg-light-primary/5"
                    >
                      <span className="material-symbols-outlined text-[17px]">route</span>
                      <span>تابع الرحلة على الخريطة</span>
                    </button>
                  ) : (
                    <span className="text-body-sm text-light-on-surface-variant font-mono tabular-nums" dir="ltr">
                      {formatSafeIncidentTime(item.createdAt)}
                    </span>
                  )}

                  {!item.solved && (
                    <button
                      type="button"
                      onClick={() => handleOpenResolveModal(item)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
                    >
                      <span className="material-symbols-outlined text-[17px]">check_circle</span>
                      <span>حل المشكلة</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Manual Field Incident Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 flex flex-col gap-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-md text-light-on-surface">
                تسجيل تعثر ميداني جديد
              </h3>
              <button
                type="button"
                onClick={closeAddModal}
                className="p-1 text-light-on-surface-variant hover:text-light-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <form onSubmit={handleCreateFieldIncident} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">عنوان التعثر *</span>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="مثال: نقص في أوراق التحكيم لدى اللجنة ٣"
                  className="h-10 px-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">القسم / المسجد</span>
                <AppSelect
                  value={newSubLabel}
                  onChange={setNewSubLabel}
                  searchable={false}
                  options={[
                    { value: 'لجان التسميع / حركة الطلاب', label: 'لجان التسميع / حركة الطلاب' },
                    { value: 'تنسيق المعلمين', label: 'تنسيق المعلمين' },
                    { value: 'تعثر نقل طلاب', label: 'تعثر نقل طلاب' },
                    { value: 'تجهيزات المسجد المستضيف', label: 'تجهيزات المسجد المستضيف' },
                  ]}
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">تفاصيل التعثر</span>
                <textarea
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="وصف مختصر للمشكلة والموقع الدقيق..."
                  className="p-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-light-on-surface">اسم المُبلغ / المسؤول</span>
                  <input
                    type="text"
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    placeholder="الاسم"
                    className="h-10 px-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
                  />
                </label>

                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-light-on-surface">رقم الجوال</span>
                  <PhoneInput
                    value={newContactPhone}
                    onChange={setNewContactPhone}
                    placeholder="05XXXXXXXX"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeAddModal}
                  className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
                >
                  {creating ? 'جارٍ الحفظ...' : 'إدراج التعثر'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resolve Incident Modal */}
      {resolvingItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 flex flex-col gap-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-md text-light-on-surface">
                معالجة التعثر وإغلاقه
              </h3>
              <button
                type="button"
                onClick={() => setResolvingItem(null)}
                className="p-1 text-light-on-surface-variant hover:text-light-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant/70 flex flex-col gap-1.5">
              <strong className="font-title text-title-sm text-light-on-surface">
                {resolvingItem.title}
              </strong>
              <span className="text-body-sm text-light-on-surface-variant">
                {resolvingItem.description}
              </span>
              {resolvingItem.contactPhone && (
                <div className="flex flex-wrap items-center gap-2 pt-1.5">
                  <span className="font-mono text-body-sm tabular-nums" dir="ltr">
                    {resolvingItem.contactPhone}
                  </span>
                  {buildWhatsAppLink(resolvingItem.contactPhone) && (
                    <a
                      href={buildWhatsAppLink(resolvingItem.contactPhone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-sm bg-success-container text-on-success-container text-label-sm font-label"
                    >
                      مراسلة واتساب
                    </a>
                  )}
                  {buildTelLink(resolvingItem.contactPhone) && (
                    <a
                      href={buildTelLink(resolvingItem.contactPhone)}
                      className="px-2.5 py-1 rounded-sm border border-light-outline-variant text-label-sm font-label"
                    >
                      اتصال هاتفي
                    </a>
                  )}
                </div>
              )}
            </div>

            <form onSubmit={handleConfirmResolve} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">
                  من سيتولى حل المشكلة؟
                </span>
                <AppSelect
                  value={assigneeId}
                  onChange={setAssigneeId}
                  placeholder="أحل المشكلة بنفسي (المشرف الإداري)"
                  options={[
                    { value: '', label: 'أحل المشكلة بنفسي (المشرف الإداري)' },
                    ...adminStaffList.map((admin) => {
                      const mName = admin.mosqueId ? mosqueById.get(admin.mosqueId)?.name : '';
                      return {
                        value: admin.id,
                        label: `توجيه للإداري: ${admin.name || 'إداري'}`,
                        subLabel: mName || undefined,
                      };
                    }),
                  ]}
                />
              </div>

              {assigneeId && (
                <label className={`flex items-center gap-2 ${isQuranDayLive ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    disabled={!isQuranDayLive}
                    checked={isQuranDayLive && createFollowupTask}
                    onChange={(e) => setCreateFollowupTask(e.target.checked)}
                    className="w-4 h-4 accent-light-primary"
                  />
                  <span className="text-body-sm text-light-on-surface">
                    {isQuranDayLive
                      ? 'إدراج مهمة متابعة تلقائية في «تعيين المهام» باسم الإداري المختار'
                      : 'إدراج مهمة المتابعة متاح فقط أثناء وقت اليوم القرآني'}
                  </span>
                </label>
              )}

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">
                  ملاحظة الحل / الإجراء المتخذ
                </span>
                <textarea
                  rows={3}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="مثال: تم التواصل مع السائق وانطلق الباص نحو المسجد المستضيف..."
                  className="p-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResolvingItem(null)}
                  className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingResolve}
                  className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
                >
                  {submittingResolve ? 'جارٍ الحفظ...' : 'اعتماد الحل وإغلاق التعثر'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Live Bus Route Map Modal */}
      {routeBus && (
        <LiveBusRouteMapModal
          bus={routeBus}
          mosques={mosques}
          schedule={schedule}
          onClose={() => setRouteBusId(null)}
        />
      )}
    </div>
  );
};
