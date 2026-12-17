import { Dispatch, SetStateAction, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  ComplexTableSyncPayload,
  SyncTableName,
  clearComplexLocalOperationalCaches,
  fetchComplexBusesOnly,
  fetchComplexCommitteesOnly,
  fetchComplexCriteriaOnly,
  fetchComplexHalaqatOnly,
  fetchComplexIncidentsOnly,
  fetchComplexMosquesOnly,
  fetchComplexScheduleOnly,
  fetchComplexTasksAndFailuresOnly,
  fetchComplexTasksOnly,
  fetchComplexTransfersOnly,
  fetchComplexUsersOnly,
  mapRealtimeBusRow,
  mapRealtimeCommitteeRow,
  mapRealtimeComplexRow,
  mapRealtimeCriterionRow,
  mapRealtimeHalqaRow,
  mapRealtimeIncidentRow,
  mapRealtimeMosqueRow,
  mapRealtimeScheduleRow,
  mapRealtimeTaskRow,
  mapRealtimeTransferRow,
  mapRealtimeUserRow,
} from '../services/platformService';
import {
  AdminIncidentRecord,
  ComplexRecord,
  EvaluationCriterionRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  StudentTransferRecord,
  SupervisorTaskRecord,
  TaskFailureRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { useAutoRefreshOnReturn } from './useAutoRefreshOnReturn';

export interface UseComplexRealtimeSyncOptions {
  complexId?: string | null;
  currentUserId: string;
  mode:
    | 'admin_staff'
    | 'admin_supervisor'
    | 'complex_manager'
    | 'edu_supervisor'
    | 'edu_coordinator'
    | 'teacher'
    | 'student'
    | 'parent'
    | 'companion'
    | 'display';
  setComplex?: Dispatch<SetStateAction<ComplexRecord | null>>;
  setMosques?: Dispatch<SetStateAction<MosqueRecord[]>>;
  setHalaqat?: Dispatch<SetStateAction<HalqaRecord[]>>;
  setCommittees?: Dispatch<SetStateAction<QuranCommitteeRecord[]>>;
  setUsers?: Dispatch<SetStateAction<UserProfile[]>>;
  setSchedule?: Dispatch<SetStateAction<QuranDayScheduleRecord | null>>;
  setBuses?: Dispatch<SetStateAction<TransportBusRecord[]>>;
  setTasks?: Dispatch<SetStateAction<SupervisorTaskRecord[]>>;
  setTaskFailures?: Dispatch<SetStateAction<TaskFailureRecord[]>>;
  setIncidents?: Dispatch<SetStateAction<AdminIncidentRecord[]>>;
  setTransfers?: Dispatch<SetStateAction<StudentTransferRecord[]>>;
  setCriteria?: Dispatch<SetStateAction<EvaluationCriterionRecord[]>>;
  refreshKey?: string | number;
  onArchiveChange?: () => Promise<void> | void;
  onRefreshAll?: () => Promise<void> | void;
  onTaskClaimable?: (task: SupervisorTaskRecord) => void;
  triggerSync: (title?: string, subtitle?: string) => void;
  completeSync: (doneTitle?: string, doneSubtitle?: string) => void;
}

const SIGNIFICANT_USER_COLUMNS = [
  'name',
  'national_id',
  'age',
  'phone',
  'parent_phone',
  'parent_national_id',
  'children_names',
  'role',
  'role_title',
  'complex_id',
  'assigned_complex',
  'mosque_id',
  'mosque_ids',
  'halqa_id',
  'halqa_name',
  'quran_committee_id',
  'assigned_committee',
  'track',
  'plan_mode',
  'plan_approval_status',
  'plan_rejection_note',
  'plan_start_surah',
  'plan_start_ayah',
  'plan_end_surah',
  'plan_end_ayah',
  'plan_start_page',
  'plan_end_page',
  'plan_pages_count',
  'recitation_stop_surah',
  'recitation_stop_ayah',
  'recitation_stop_page',
  'active_reciting_student_id',
  'active_reciting_surah',
  'active_reciting_page',
  'recitation_telemetry',
  'recitation_started_at',
  'recitation_ended_at',
  'recitation_duration_seconds',
  'exam_started_at',
  'exam_ended_at',
  'exam_duration_seconds',
  'trip_approved',
  'transport_assignment',
  'companion_user_id',
  'companion_name',
  'companion_phone',
  'trip_status',
  'delivery_verified_at',
  'returned_at',
  'returned_with',
  'return_recorded_by',
  'temporary_halqa_name',
  'temporary_teacher_id',
  'late_delivered',
  'attendance_status',
  'arrival_method',
  'recitation_status',
  'committee_transfer_status',
  'has_tested',
  'failed_parts',
  'exam_score',
  'exam_questions',
  'exam_mistakes',
  'exam_evaluations',
  'exam_overall_note',
  'outside_exam_score',
  'is_online',
  'is_active',
];

const SIGNIFICANT_BUS_COLUMNS = [
  'name',
  'mosque_id',
  'driver_name',
  'driver_national_id',
  'driver_phone',
  'trip_direction',
  'is_accompanied',
  'boarding_stage',
  'driver_token',
  'driver_link_expires_at',
  'status',
  'passenger_ids',
  'filling_started_at',
  'departed_at',
];

function rowColumnsChanged(
  oldRow: Record<string, unknown> | null,
  newRow: Record<string, unknown> | null,
  columns: string[]
): boolean {
  if (!oldRow || !newRow || Object.keys(oldRow).length === 0) return true;
  for (const col of columns) {
    const prevVal = oldRow[col];
    const nextVal = newRow[col];
    if (prevVal === nextVal) continue;
    if (
      (prevVal === null || prevVal === undefined) &&
      (nextVal === null || nextVal === undefined)
    ) {
      continue;
    }
    if (typeof prevVal === 'object' || typeof nextVal === 'object') {
      if (JSON.stringify(prevVal) === JSON.stringify(nextVal)) continue;
    }
    return true;
  }
  return false;
}

function upsertById<T extends { id: string }>(prev: T[], item: T, prepend = false): T[] {
  const idx = prev.findIndex((r) => r.id === item.id);
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = item;
    return next;
  }
  return prepend ? [item, ...prev] : [...prev, item];
}

export function useComplexRealtimeSync({
  complexId,
  currentUserId,
  mode,
  setComplex,
  setMosques,
  setHalaqat,
  setCommittees,
  setUsers,
  setSchedule,
  setBuses,
  setTasks,
  setTaskFailures,
  setIncidents,
  setTransfers,
  setCriteria,
  refreshKey,
  onArchiveChange,
  onRefreshAll,
  onTaskClaimable,
  triggerSync,
  completeSync,
}: UseComplexRealtimeSyncOptions) {
  const recentSigRef = useRef<Map<string, number>>(new Map());
  const onTaskClaimableRef = useRef(onTaskClaimable);
  const onArchiveChangeRef = useRef(onArchiveChange);
  const onRefreshAllRef = useRef(onRefreshAll);
  onTaskClaimableRef.current = onTaskClaimable;
  onArchiveChangeRef.current = onArchiveChange;
  onRefreshAllRef.current = onRefreshAll;

  // Automatic full refresh + LiveSyncToast whenever the user returns from another browser tab,
  // switches back to the window, or recovers network connectivity.
  const { runSyncRefresh } = useAutoRefreshOnReturn({
    enabled: Boolean(complexId && onRefreshAll),
    onRefresh: async () => {
      if (onRefreshAllRef.current) {
        await onRefreshAllRef.current();
      }
    },
    triggerSync,
    completeSync,
    syncTitle: 'جاري مزامنة أحدث البيانات...',
    syncSubtitle: 'تحديث تلقائي مع قاعدة البيانات عند العودة',
    doneTitle: 'تم تحديث جميع البيانات لحظياً',
    doneSubtitle: 'تمت المزامنة بدون إعادة تحميل الصفحة',
  });

  const runSyncRefreshRef = useRef(runSyncRefresh);
  runSyncRefreshRef.current = runSyncRefresh;

  const prevRefreshKeyRef = useRef(refreshKey);
  useEffect(() => {
    if (prevRefreshKeyRef.current === refreshKey) return;
    prevRefreshKeyRef.current = refreshKey;
    if (!complexId || !onRefreshAllRef.current) return;
    void runSyncRefreshRef.current(
      'جاري تحديث بيانات التبويب...',
      'مزامنة تلقائية مع قاعدة البيانات'
    );
  }, [refreshKey, complexId]);

  useEffect(() => {
    const sb = supabase;
    if (!sb || !complexId) return;

    const cid = complexId;
    const timers: Partial<Record<string, number>> = {};
    let hadDisconnect = false;

    const isDupSig = (sig: string, windowMs = 1500): boolean => {
      const now = Date.now();
      const prev = recentSigRef.current.get(sig);
      if (prev && now - prev < windowMs) return true;
      recentSigRef.current.set(sig, now);
      if (recentSigRef.current.size > 400) {
        const cutoff = now - 10000;
        for (const [k, ts] of recentSigRef.current.entries()) {
          if (ts < cutoff) recentSigRef.current.delete(k);
        }
      }
      return false;
    };

    const flashSync = (syncTitle: string, syncSub: string, doneTitle: string, doneSub: string) => {
      triggerSync(syncTitle, syncSub);
      completeSync(doneTitle, doneSub);
    };

    const scheduleTableFetch = (
      key: string,
      syncTitle: string,
      doneTitle: string,
      fn: () => Promise<void>
    ) => {
      triggerSync(syncTitle, 'جاري مزامنة أحدث البيانات لحظياً');
      if (timers[key] !== undefined) {
        window.clearTimeout(timers[key]);
      }
      timers[key] = window.setTimeout(() => {
        delete timers[key];
        void fn().finally(() => {
          completeSync(doneTitle, 'تم التحديث بدون إعادة تحميل الصفحة');
        });
      }, 65);
    };

    // ---- 0ms Entity Upsert / Delete Handlers ----

    const applyTaskUpsert = (task: SupervisorTaskRecord, sourceLabel?: string) => {
      if (!setTasks) return;
      const sig = `task:${task.id}:${task.status}:${task.assignedToId || ''}:${task.failedAttempts?.length || 0}:${task.title}`;
      if (isDupSig(sig)) return;

      const isForMeOrOpen =
        task.status === 'pending' &&
        (!task.assignedToId || task.assignedToId === currentUserId);

      const syncTitle =
        mode === 'admin_staff' && isForMeOrOpen
          ? task.assignedToId === currentUserId
            ? 'مهمة موجّهة لك الآن...'
            : 'مهمة عامة جديدة...'
          : task.status === 'doing'
            ? 'تم استلام مهمة وجاري تنفيذها...'
            : task.status === 'done'
              ? 'تم إنجاز مهمة ميدانية...'
              : sourceLabel || 'تحديث المهام في قاعدة البيانات...';

      triggerSync(syncTitle, task.title);
      setTasks((prev) => upsertById(prev, task, true));

      if (setTaskFailures && task.failedAttempts && task.failedAttempts.length > 0) {
        setTaskFailures((prev) => {
          const map = new Map<string, TaskFailureRecord>();
          for (const item of [...task.failedAttempts!, ...prev]) {
            const key = `${item.taskId}::${item.adminId}::${item.claimedAt}`;
            if (!map.has(key)) map.set(key, item);
          }
          return Array.from(map.values()).sort(
            (a, b) => new Date(b.failedAt).getTime() - new Date(a.failedAt).getTime()
          );
        });
      }

      if (isForMeOrOpen && onTaskClaimableRef.current) {
        onTaskClaimableRef.current(task);
      }

      completeSync(
        mode === 'admin_staff' && isForMeOrOpen
          ? 'وصلت مهمة جديدة وتحدّثت القائمة'
          : 'تم تحديث المهام لحظياً',
        task.title
      );
    };

    const applyTaskDelete = (taskId: string) => {
      if (!setTasks) return;
      setTasks((prev) => {
        if (!prev.some((t) => t.id === taskId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`task-del:${taskId}`)) {
            flashSync(
              'تحديث قائمة المهام...',
              'إزالة مهمة من قاعدة البيانات',
              'تم تحديث المهام لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((t) => t.id !== taskId);
      });
    };

    const applyUserDelete = (userId: string) => {
      if (!setUsers) return;
      setUsers((prev) => {
        if (!prev.some((u) => u.id === userId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`user-del:${userId}`)) {
            flashSync(
              'تحديث الحسابات والطلاب...',
              'إزالة سجل من القاعدة',
              'تم تحديث الحسابات لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((u) => u.id !== userId);
      });
    };

    const mergeRealtimeUserPreservingMosques = (prev: UserProfile[], user: UserProfile): UserProfile[] => {
      const existing = prev.find((u) => u.id === user.id);
      if (existing && (!user.mosqueIds || user.mosqueIds.length === 0)) {
        const mergedIds = Array.from(
          new Set([
            ...(existing.mosqueIds || []),
            ...(existing.mosqueId ? [existing.mosqueId] : []),
            ...(user.mosqueId ? [user.mosqueId] : []),
          ].filter(Boolean))
        );
        if (mergedIds.length > 0) {
          user = {
            ...user,
            mosqueIds: mergedIds,
          };
        }
      }
      return upsertById(prev, user);
    };

    const applyUserUpsert = (user: UserProfile, silent = false) => {
      if (!setUsers) return;
      if (!user.isActive || user.complexId !== cid) {
        applyUserDelete(user.id);
        return;
      }
      const sig = `user:${user.id}:${user.name}:${user.phone || ''}:${user.parentPhone || ''}:${user.parentNationalId || ''}:${user.role}:${user.track || ''}:${user.planMode || ''}:${user.planApprovalStatus || ''}:${user.planRejectionNote || ''}:${user.planStartSurah ?? ''}-${user.planStartAyah ?? ''}:${user.planEndSurah ?? ''}-${user.planEndAyah ?? ''}:${user.planStartPage ?? ''}-${user.planEndPage ?? ''}:${user.planPagesCount ?? ''}:${user.recitationStopPage ?? ''}:${user.recitationStopSurah ?? ''}-${user.recitationStopAyah ?? ''}:${user.activeRecitingSurah || ''}:${user.activeRecitingPage ?? ''}:${user.attendanceStatus}:${user.tripStatus}:${user.transportAssignment}:${user.temporaryHalqaName || ''}:${user.temporaryTeacherId || ''}:${user.lateDelivered ? '1' : '0'}:${user.returnedAt || ''}:${user.recitationStatus}:${user.hasTested ? '1' : '0'}:${user.failedParts?.join('|') || ''}:${user.examScore ?? ''}:${user.examQuestions.length}:${user.activeRecitingStudentId || ''}:${user.recitationTelemetry?.updatedAt || ''}:${user.recitationTelemetry?.totalPagesRecited ?? ''}:${user.recitationDurationSeconds ?? ''}:${user.examDurationSeconds ?? ''}:${user.isOnline ? '1' : '0'}:${user.mosqueId || ''}:${(user.mosqueIds || []).join(',')}:${user.halqaId || ''}:${user.quranCommitteeId || ''}:${user.assignedCommittee || ''}:${user.committeeTransferStatus || ''}`;
      if (silent) {
        setUsers((prev) => mergeRealtimeUserPreservingMosques(prev, user));
        return;
      }
      if (isDupSig(sig, 600)) return;
      setUsers((prev) => mergeRealtimeUserPreservingMosques(prev, user));
      flashSync(
        'تحديث بيانات الحسابات والطلاب...',
        user.name,
        'تم تحديث البيانات لحظياً',
        user.name
      );
    };

    const applyBusUpsert = (bus: TransportBusRecord, silent = false) => {
      if (!setBuses) return;
      const sig = `bus:${bus.id}:${bus.status}:${bus.boardingStage || ''}:${bus.tripDirection || ''}:${bus.isAccompanied ? '1' : '0'}:${bus.passengerIds.join(',')}:${bus.driverName}`;
      setBuses((prev) => upsertById(prev, bus));
      if (silent) return;
      if (isDupSig(sig, 900)) return;
      flashSync(
        'تحديث حالة الباصات والنقل...',
        `${bus.name} — ${bus.status}`,
        'تم تحديث النقل لحظياً',
        bus.name
      );
    };

    const applyBusDelete = (busId: string) => {
      if (!setBuses) return;
      setBuses((prev) => {
        if (!prev.some((b) => b.id === busId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`bus-del:${busId}`)) {
            flashSync(
              'تحديث قائمة الباصات...',
              'حذف سجل باص',
              'تم تحديث النقل لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((b) => b.id !== busId);
      });
    };

    const applyIncidentUpsert = (inc: AdminIncidentRecord) => {
      if (!setIncidents) return;
      const sig = `inc:${inc.id}:${inc.solved ? '1' : '0'}:${inc.title}:${inc.assignedAdminId || ''}`;
      if (isDupSig(sig)) return;
      setIncidents((prev) => upsertById(prev, inc, true));
      flashSync(
        inc.solved ? 'تحديث معالجة تعثر...' : 'تعثر ميداني جديد...',
        inc.title,
        'تم تحديث التعثرات لحظياً',
        inc.title
      );
    };

    const applyIncidentDelete = (incId: string) => {
      if (!setIncidents) return;
      setIncidents((prev) => {
        if (!prev.some((i) => i.id === incId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`inc-del:${incId}`)) {
            flashSync(
              'تحديث التعثرات الميدانية...',
              'إزالة تعثر',
              'تم تحديث التعثرات لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((i) => i.id !== incId);
      });
    };

    const applyMosqueUpsert = (mosque: MosqueRecord) => {
      if (!setMosques) return;
      const sig = `mosque:${mosque.id}:${mosque.name}:${mosque.attendanceFinalized ? '1' : '0'}:${mosque.latitude ?? ''},${mosque.longitude ?? ''}`;
      if (isDupSig(sig)) return;
      setMosques((prev) => upsertById(prev, mosque));
      flashSync(
        'تحديث بيانات المساجد...',
        mosque.name,
        'تم تحديث المساجد لحظياً',
        mosque.name
      );
    };

    const applyMosqueDelete = (mosqueId: string) => {
      if (!setMosques) return;
      setMosques((prev) => {
        if (!prev.some((m) => m.id === mosqueId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`mosque-del:${mosqueId}`)) {
            flashSync(
              'تحديث بيانات المساجد...',
              'حذف مسجد',
              'تم تحديث المساجد لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((m) => m.id !== mosqueId);
      });
    };

    const applyHalqaUpsert = (halqa: HalqaRecord) => {
      if (!setHalaqat) return;
      const sig = `halqa:${halqa.id}:${halqa.name}:${halqa.teacherId || ''}:${halqa.mosqueId}`;
      if (isDupSig(sig)) return;
      setHalaqat((prev) => upsertById(prev, halqa));
      flashSync(
        'تحديث الحلقات القرآنية...',
        halqa.name,
        'تم تحديث الحلقات لحظياً',
        halqa.name
      );
    };

    const applyHalqaDelete = (halqaId: string) => {
      if (!setHalaqat) return;
      setHalaqat((prev) => {
        if (!prev.some((h) => h.id === halqaId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`halqa-del:${halqaId}`)) {
            flashSync(
              'تحديث الحلقات القرآنية...',
              'حذف حلقة',
              'تم تحديث الحلقات لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((h) => h.id !== halqaId);
      });
    };

    const applyCommitteeUpsert = (comm: QuranCommitteeRecord) => {
      if (!setCommittees) return;
      const sig = `comm:${comm.id}:${comm.status}:${comm.currentlyRecitingStudentId || ''}:${comm.currentAskerName || ''}:${comm.currentQuestion || ''}:${comm.testedCount || 0}:${comm.supervisorDecision || ''}:${comm.memberIds?.join(',') || ''}:${comm.liveSession?.studentId || ''}:${comm.liveSession?.unitIndex ?? ''}:${comm.liveSession?.questionInUnit ?? ''}:${comm.liveSession?.finished ? '1' : '0'}:${comm.lastActivityAt || ''}`;
      if (isDupSig(sig, 450)) return;
      setCommittees((prev) => upsertById(prev, comm));
      flashSync(
        'تحديث اللجان القرآنية...',
        comm.name,
        'تم تحديث اللجان لحظياً',
        comm.name
      );
    };

    const applyCommitteeDelete = (commId: string) => {
      if (!setCommittees) return;
      setCommittees((prev) => {
        if (!prev.some((c) => c.id === commId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`comm-del:${commId}`)) {
            flashSync(
              'تحديث اللجان القرآنية...',
              'حذف لجنة',
              'تم تحديث اللجان لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((c) => c.id !== commId);
      });
    };

    const applyScheduleUpsert = (sched: QuranDayScheduleRecord) => {
      if (!setSchedule) return;
      const sig = `sched:${sched.id}:${sched.startsAt}:${sched.endsAt}:${sched.distributionConfirmed ? '1' : '0'}:${sched.distributionStatus || 'idle'}:${sched.passingPercentage ?? ''}:${sched.hostMosqueId || ''}`;
      if (isDupSig(sig)) return;
      try {
        localStorage.setItem(
          `qd_dist_confirmed_${cid}`,
          sched.distributionConfirmed ? '1' : '0'
        );
        if (sched.distributionStatus) {
          localStorage.setItem(`qd_dist_status_${cid}`, sched.distributionStatus);
        }
      } catch {
        // ignore storage errors
      }
      setSchedule(sched);
      flashSync(
        'تحديث جدول اليوم القرآني...',
        'مزامنة التوقيت والاعتمادات',
        'تم تحديث الجدولة لحظياً',
        'تمت المزامنة بدون تحديث الصفحة'
      );
    };

    const applyScheduleDelete = (schedId?: string) => {
      if (!setSchedule) return;
      try {
        localStorage.setItem(`qd_dist_confirmed_${cid}`, '0');
      } catch {
        // ignore storage errors
      }
      setSchedule((prev) => {
        if (!prev || (schedId && prev.id !== schedId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`sched-del:${cid}`)) {
            flashSync(
              'تحديث جدول اليوم القرآني...',
              'إلغاء الجدولة الحالية',
              'تم تحديث الجدولة لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return null;
      });
    };

    const applyComplexUpsert = (nextComplex: {
      id: string;
      name: string;
      managerId: string | null;
      createdAt: string;
    }) => {
      if (!setComplex || isDupSig(`complex:${nextComplex.id}:${nextComplex.name}:${nextComplex.managerId || ''}`)) {
        return;
      }
      setComplex((prev) =>
        prev
          ? {
              ...prev,
              name: nextComplex.name,
              managerId: nextComplex.managerId,
            }
          : null
      );
      flashSync(
        'تحديث بيانات المجمع...',
        nextComplex.name,
        'تم تحديث المجمع لحظياً',
        nextComplex.name
      );
    };

    const applyTransferUpsert = (tr: StudentTransferRecord) => {
      if (!setTransfers) return;
      const sig = `tr:${tr.id}:${tr.status}:${tr.completedAt || ''}:${tr.adminStaffId || ''}`;
      if (isDupSig(sig)) return;
      setTransfers((prev) => upsertById(prev, tr, true));
      flashSync(
        'تحديث حركة نقل طالب...',
        tr.status === 'completed' ? 'تم تسليم الطالب للحلقة' : 'عملية نقل جارية',
        'تم تحديث التنقلات لحظياً',
        'تمت المزامنة بدون تحديث الصفحة'
      );
    };

    const applyTransferDelete = (trId: string) => {
      if (!setTransfers) return;
      setTransfers((prev) => {
        if (!prev.some((t) => t.id === trId)) return prev;
        return prev.filter((t) => t.id !== trId);
      });
    };

    const applyCriterionUpsert = (crit: EvaluationCriterionRecord) => {
      if (!setCriteria) return;
      const sig = `crit:${crit.id}:${crit.name}:${crit.maxValue}:${crit.sortOrder}`;
      if (isDupSig(sig)) return;
      setCriteria((prev) => upsertById(prev, crit));
      flashSync(
        'تحديث معايير التقييم...',
        crit.name,
        'تم تحديث المعايير لحظياً',
        crit.name
      );
    };

    const applyCriterionDelete = (critId: string) => {
      if (!setCriteria) return;
      setCriteria((prev) => {
        if (!prev.some((c) => c.id === critId)) return prev;
        queueMicrotask(() => {
          if (!isDupSig(`crit-del:${critId}`)) {
            flashSync(
              'تحديث معايير التقييم...',
              'حذف معيار تقييم',
              'تم تحديث المعايير لحظياً',
              'تمت المزامنة بدون تحديث الصفحة'
            );
          }
        });
        return prev.filter((c) => c.id !== critId);
      });
    };

    const refreshTableByName = (table: SyncTableName) => {
      if (table === 'supervisor_tasks' && (setTasks || setTaskFailures)) {
        scheduleTableFetch('tasks', 'تحديث جدول المهام...', 'تم تحديث المهام لحظياً', async () => {
          if (setTaskFailures) {
            const res = await fetchComplexTasksAndFailuresOnly(cid);
            if (res.data) {
              setTasks?.(res.data.tasks);
              setTaskFailures(res.data.taskFailures);
            }
          } else if (setTasks) {
            const res = await fetchComplexTasksOnly(cid);
            if (res.data) setTasks(res.data);
          }
        });
      } else if (table === 'platform_users' && setUsers) {
        scheduleTableFetch(
          'users',
          'تحديث بيانات الحسابات والطلاب...',
          'تم تحديث البيانات لحظياً',
          async () => {
            const res = await fetchComplexUsersOnly(cid);
            if (res.data) setUsers(res.data);
          }
        );
      } else if (table === 'transport_buses' && setBuses) {
        scheduleTableFetch(
          'buses',
          'تحديث حالة الباصات والنقل...',
          'تم تحديث النقل لحظياً',
          async () => {
            const res = await fetchComplexBusesOnly(cid);
            if (res.data) setBuses(res.data);
          }
        );
      } else if (table === 'admin_incidents' && setIncidents) {
        scheduleTableFetch(
          'incidents',
          'تحديث التعثرات الميدانية...',
          'تم تحديث التعثرات لحظياً',
          async () => {
            const res = await fetchComplexIncidentsOnly(cid);
            if (res.data) setIncidents(res.data);
          }
        );
      } else if (table === 'mosques' && setMosques) {
        scheduleTableFetch(
          'mosques',
          'تحديث بيانات المساجد...',
          'تم تحديث المساجد لحظياً',
          async () => {
            const res = await fetchComplexMosquesOnly(cid);
            if (res.data) setMosques(res.data);
          }
        );
      } else if (table === 'halaqat' && setHalaqat) {
        scheduleTableFetch(
          'halaqat',
          'تحديث الحلقات...',
          'تم تحديث الحلقات لحظياً',
          async () => {
            const res = await fetchComplexHalaqatOnly(cid);
            if (res.data) setHalaqat(res.data);
          }
        );
      } else if (table === 'quran_committees' && setCommittees) {
        scheduleTableFetch(
          'committees',
          'تحديث اللجان القرآنية...',
          'تم تحديث اللجان لحظياً',
          async () => {
            const res = await fetchComplexCommitteesOnly(cid);
            if (res.data) setCommittees(res.data);
          }
        );
      } else if (table === 'quran_day_schedules' && setSchedule) {
        scheduleTableFetch(
          'schedule',
          'تحديث جدول اليوم القرآني...',
          'تم تحديث الجدولة لحظياً',
          async () => {
            const res = await fetchComplexScheduleOnly(cid);
            if (res.data !== undefined) setSchedule(res.data);
          }
        );
      } else if (table === 'student_transfers' && setTransfers) {
        scheduleTableFetch(
          'transfers',
          'تحديث تنقلات الطلاب...',
          'تم تحديث التنقلات لحظياً',
          async () => {
            const res = await fetchComplexTransfersOnly(cid);
            if (res.data) setTransfers(res.data);
          }
        );
      } else if (table === 'evaluation_criteria' && setCriteria) {
        scheduleTableFetch(
          'criteria',
          'تحديث معايير التقييم...',
          'تم تحديث المعايير لحظياً',
          async () => {
            const res = await fetchComplexCriteriaOnly(cid);
            if (res.data) setCriteria(res.data);
          }
        );
      } else if (table === 'quran_day_archives') {
        const archiveFn = onArchiveChangeRef.current || onRefreshAllRef.current;
        if (archiveFn) {
          scheduleTableFetch(
            'archives',
            'تحديث أرشيف الأيام القرآنية...',
            'تم تحديث الأرشيف لحظياً',
            async () => {
              await archiveFn();
            }
          );
        }
      }
    };

    const filter = `complex_id=eq.${cid}`;
    const dbChannel = sb
      .channel(`${mode}-live-${cid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'supervisor_tasks', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyTaskDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeTaskRow(payload.new);
            if (mapped) {
              applyTaskUpsert(
                mapped,
                payload.eventType === 'INSERT' ? 'مهمة جديدة من القاعدة...' : 'تحديث حالة مهمة...'
              );
              return;
            }
          }
          refreshTableByName('supervisor_tasks');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyUserDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeUserRow(payload.new);
            if (mapped) {
              if (!mapped.isActive || mapped.complexId !== cid) {
                applyUserDelete(mapped.id);
                return;
              }
              // Presence heartbeats only touch last_seen_at — update silently in 0ms without toast noise
              const isHeartbeatOnly =
                payload.eventType === 'UPDATE' &&
                !rowColumnsChanged(
                  (payload.old as Record<string, unknown> | null) || null,
                  (payload.new as Record<string, unknown> | null) || null,
                  SIGNIFICANT_USER_COLUMNS
                );
              applyUserUpsert(mapped, isHeartbeatOnly);
              return;
            }
          }
          refreshTableByName('platform_users');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transport_buses', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyBusDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeBusRow(payload.new);
            if (mapped) {
              const noMaterialChange =
                payload.eventType === 'UPDATE' &&
                !rowColumnsChanged(
                  (payload.old as Record<string, unknown> | null) || null,
                  (payload.new as Record<string, unknown> | null) || null,
                  SIGNIFICANT_BUS_COLUMNS
                );
              applyBusUpsert(mapped, noMaterialChange);
              return;
            }
          }
          refreshTableByName('transport_buses');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_incidents', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyIncidentDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeIncidentRow(payload.new);
            if (mapped) {
              applyIncidentUpsert(mapped);
              return;
            }
          }
          refreshTableByName('admin_incidents');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mosques', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyMosqueDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeMosqueRow(payload.new);
            if (mapped) {
              applyMosqueUpsert(mapped);
              return;
            }
          }
          refreshTableByName('mosques');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'halaqat', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyHalqaDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeHalqaRow(payload.new);
            if (mapped) {
              applyHalqaUpsert(mapped);
              return;
            }
          }
          refreshTableByName('halaqat');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_committees', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyCommitteeDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeCommitteeRow(payload.new);
            if (mapped) {
              applyCommitteeUpsert(mapped);
              return;
            }
          }
          refreshTableByName('quran_committees');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_day_schedules', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            applyScheduleDelete();
            return;
          }
          const mapped = mapRealtimeScheduleRow(payload.new);
          if (mapped) {
            applyScheduleUpsert(mapped);
            return;
          }
          refreshTableByName('quran_day_schedules');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'complexes', filter: `id=eq.${cid}` },
        (payload) => {
          if (payload.eventType !== 'DELETE') {
            const mapped = mapRealtimeComplexRow(payload.new);
            if (mapped) {
              applyComplexUpsert(mapped);
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'student_transfers', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyTransferDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeTransferRow(payload.new);
            if (mapped) {
              applyTransferUpsert(mapped);
              return;
            }
          }
          refreshTableByName('student_transfers');
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'evaluation_criteria', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyCriterionDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeCriterionRow(payload.new);
            if (mapped) {
              applyCriterionUpsert(mapped);
              return;
            }
          }
          refreshTableByName('evaluation_criteria');
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'supervisor_tasks' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyTaskDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'platform_users' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyUserDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'transport_buses' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyBusDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'admin_incidents' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyIncidentDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'mosques' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyMosqueDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'halaqat' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyHalqaDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'quran_committees' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyCommitteeDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'quran_day_schedules' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyScheduleDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'student_transfers' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyTransferDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'evaluation_criteria' },
        (payload) => {
          const oldId = (payload.old as { id?: string } | null)?.id;
          if (oldId) applyCriterionDelete(oldId);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_day_archives', filter },
        () => {
          refreshTableByName('quran_day_archives');
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.quran_day_active_archive:${cid}`,
        },
        () => {
          refreshTableByName('quran_day_archives');
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.quran_day_reset_epoch:${cid}`,
        },
        (payload) => {
          const nextEpoch = (payload.new as { value?: string } | null)?.value;
          clearComplexLocalOperationalCaches(cid, nextEpoch);
          setTaskFailures?.([]);
          if (onRefreshAllRef.current) {
            void onRefreshAllRef.current();
          } else {
            refreshTableByName('platform_users');
            refreshTableByName('quran_day_schedules');
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.complex_dist_confirmed:${cid}`,
        },
        () => {
          refreshTableByName('quran_day_schedules');
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.complex_dist_status:${cid}`,
        },
        () => {
          refreshTableByName('quran_day_schedules');
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.complex_honor_timings:${cid}`,
        },
        () => {
          refreshTableByName('platform_users');
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.supervisor_task_failures:${cid}`,
        },
        () => {
          refreshTableByName('supervisor_tasks');
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.supervisor_task_durations:${cid}`,
        },
        () => {
          refreshTableByName('supervisor_tasks');
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.user_mosque_ids:${cid}`,
        },
        () => {
          refreshTableByName('platform_users');
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          if (onRefreshAllRef.current) {
            void runSyncRefreshRef.current(
              'استعادة المزامنة اللحظية...',
              'جاري جلب أي تحديثات فائتة من قاعدة البيانات'
            );
          }
        }
      });

    const fastChannel = sb
      .channel(`complex-fast-sync-${cid}`)
      .on('broadcast', { event: 'task_sync' }, ({ payload }) => {
        const msg = payload as {
          action?: 'upsert' | 'delete';
          task?: SupervisorTaskRecord;
          taskId?: string;
        } | null;
        if (!msg) return;
        if (msg.action === 'delete' && msg.taskId) {
          applyTaskDelete(msg.taskId);
        } else if (msg.action === 'upsert' && msg.task) {
          applyTaskUpsert(msg.task, 'تحديث مهمتك لحظياً...');
        }
      })
      .on('broadcast', { event: 'table_sync' }, ({ payload }) => {
        const msg = payload as ComplexTableSyncPayload | null;
        if (!msg || !msg.table) return;

        if (msg.action === 'delete' && msg.id) {
          if (msg.table === 'supervisor_tasks') applyTaskDelete(msg.id);
          else if (msg.table === 'platform_users') applyUserDelete(msg.id);
          else if (msg.table === 'transport_buses') applyBusDelete(msg.id);
          else if (msg.table === 'admin_incidents') applyIncidentDelete(msg.id);
          else if (msg.table === 'mosques') applyMosqueDelete(msg.id);
          else if (msg.table === 'halaqat') applyHalqaDelete(msg.id);
          else if (msg.table === 'quran_committees') applyCommitteeDelete(msg.id);
          else if (msg.table === 'quran_day_schedules') applyScheduleDelete();
          else if (msg.table === 'student_transfers') applyTransferDelete(msg.id);
          else if (msg.table === 'evaluation_criteria') applyCriterionDelete(msg.id);
          else if (msg.table === 'quran_day_archives') refreshTableByName('quran_day_archives');
          return;
        }

        if (msg.action === 'upsert' && msg.record) {
          if (msg.table === 'supervisor_tasks') {
            applyTaskUpsert(msg.record as SupervisorTaskRecord, msg.label);
            return;
          }
          if (msg.table === 'platform_users') {
            applyUserUpsert(msg.record as UserProfile, false);
            return;
          }
          if (msg.table === 'transport_buses') {
            applyBusUpsert(msg.record as TransportBusRecord, false);
            return;
          }
          if (msg.table === 'admin_incidents') {
            applyIncidentUpsert(msg.record as AdminIncidentRecord);
            return;
          }
          if (msg.table === 'mosques') {
            applyMosqueUpsert(msg.record as MosqueRecord);
            return;
          }
          if (msg.table === 'halaqat') {
            applyHalqaUpsert(msg.record as HalqaRecord);
            return;
          }
          if (msg.table === 'quran_committees') {
            applyCommitteeUpsert(msg.record as QuranCommitteeRecord);
            return;
          }
          if (msg.table === 'quran_day_schedules') {
            applyScheduleUpsert(msg.record as QuranDayScheduleRecord);
            return;
          }
          if (msg.table === 'complexes') {
            applyComplexUpsert(
              msg.record as {
                id: string;
                name: string;
                managerId: string | null;
                createdAt: string;
              }
            );
            return;
          }
          if (msg.table === 'student_transfers') {
            applyTransferUpsert(msg.record as StudentTransferRecord);
            return;
          }
          if (msg.table === 'evaluation_criteria') {
            applyCriterionUpsert(msg.record as EvaluationCriterionRecord);
            return;
          }
        }

        if (msg.label === 'day_reset') {
          clearComplexLocalOperationalCaches(cid);
          setTaskFailures?.([]);
          if (onRefreshAllRef.current) {
            void onRefreshAllRef.current();
            return;
          }
        }

        // 'refresh' or record omitted
        refreshTableByName(msg.table);
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          if (onRefreshAllRef.current) {
            void runSyncRefreshRef.current(
              'استعادة المزامنة اللحظية...',
              'جاري جلب أي تحديثات فائتة من قاعدة البيانات'
            );
          }
        }
      });

    // Silent safety-net sync every 10s while visible: catches any dropped websocket event
    // across Coordinator / Supervisor / Admin / Display views without toast flicker or wasted renders.
    let safetyInFlight = false;
    const mergeIfChanged = <T extends { id: string }>(prev: T[], next: T[]): T[] => {
      if (prev.length === next.length) {
        const prevMap = new Map(prev.map((x) => [x.id, x]));
        let allSame = true;
        for (const item of next) {
          const oldItem = prevMap.get(item.id);
          if (!oldItem || JSON.stringify(oldItem) !== JSON.stringify(item)) {
            allSame = false;
            break;
          }
        }
        if (allSame) return prev;
      }
      return next;
    };

    const runSilentSafetySync = async () => {
      if (safetyInFlight || typeof document === 'undefined' || document.visibilityState !== 'visible') {
        return;
      }
      safetyInFlight = true;
      try {
        const jobs: Array<Promise<void>> = [];
        if (setUsers) {
          jobs.push(
            fetchComplexUsersOnly(cid).then((res) => {
              if (res.data) {
                const next = res.data;
                setUsers((prev) => mergeIfChanged(prev, next));
              }
            })
          );
        }
        if (setCommittees) {
          jobs.push(
            fetchComplexCommitteesOnly(cid).then((res) => {
              if (res.data) {
                const next = res.data;
                setCommittees((prev) => mergeIfChanged(prev, next));
              }
            })
          );
        }
        if (setTaskFailures) {
          jobs.push(
            fetchComplexTasksAndFailuresOnly(cid).then((res) => {
              if (res.data) {
                const { tasks: nextTasks, taskFailures: nextFailures } = res.data;
                setTasks?.((prev) => mergeIfChanged(prev, nextTasks));
                setTaskFailures(nextFailures);
              }
            })
          );
        } else if (setTasks) {
          jobs.push(
            fetchComplexTasksOnly(cid).then((res) => {
              if (res.data) {
                const next = res.data;
                setTasks((prev) => mergeIfChanged(prev, next));
              }
            })
          );
        }
        if (setTransfers) {
          jobs.push(
            fetchComplexTransfersOnly(cid).then((res) => {
              if (res.data) {
                const next = res.data;
                setTransfers((prev) => mergeIfChanged(prev, next));
              }
            })
          );
        }
        await Promise.all(jobs);
      } catch {
        // Silent fallback ignores transient network failures
      } finally {
        safetyInFlight = false;
      }
    };

    const safetyIntervalId = window.setInterval(() => {
      void runSilentSafetySync();
    }, 10000);

    return () => {
      window.clearInterval(safetyIntervalId);
      Object.values(timers).forEach((t) => {
        if (t !== undefined) window.clearTimeout(t);
      });
      void sb.removeChannel(dbChannel);
      void sb.removeChannel(fastChannel);
    };
  }, [
    complexId,
    currentUserId,
    mode,
    setComplex,
    setMosques,
    setHalaqat,
    setCommittees,
    setUsers,
    setSchedule,
    setBuses,
    setTasks,
    setTaskFailures,
    setIncidents,
    setTransfers,
    setCriteria,
    triggerSync,
    completeSync,
  ]);
}
