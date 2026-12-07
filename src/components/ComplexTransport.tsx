import React, { useMemo, useState } from 'react';
import {
  createTransportBus,
  deleteTransportBus,
  updateTransportBus,
} from '../services/platformService';
import {
  BusStatus,
  MosqueRecord,
  QuranDayScheduleRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { LiveBusRouteMapModal } from './GoogleMapsWidgets';

interface ComplexTransportProps {
  complexId: string;
  complexName: string;
  mosques: MosqueRecord[];
  buses: TransportBusRecord[];
  users: UserProfile[];
  schedule?: QuranDayScheduleRecord | null;
  allowCreate?: boolean;
  addModalOpen: boolean;
  onCloseAddModal: () => void;
  onOpenAddModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const BUS_STATUSES: BusStatus[] = ['وصل للمقر', 'في الطريق', 'توّه يعبّي', 'معطل'];

const STATUS_BADGE_MAP: Record<BusStatus, string> = {
  'وصل للمقر': 'bg-success-container text-on-success-container',
  'في الطريق': 'bg-info-container text-on-info-container',
  'توّه يعبّي': 'bg-warning-container text-on-warning-container',
  'معطل': 'bg-light-error/10 text-light-error',
};

export const ComplexTransport: React.FC<ComplexTransportProps> = ({
  complexId,
  complexName,
  mosques,
  buses,
  users,
  schedule = null,
  allowCreate = true,
  addModalOpen,
  onCloseAddModal,
  onOpenAddModal,
  onRefresh,
  onShowToast,
}) => {
  const [submitting, setSubmitting] = useState(false);

  // Add Bus Form
  const [newName, setNewName] = useState('');
  const [newDriver, setNewDriver] = useState('');
  const [newMosqueId, setNewMosqueId] = useState('');
  const [newStatus, setNewStatus] = useState<BusStatus>('في الطريق');

  // Detail / Edit Bus Modal
  const [activeBusId, setActiveBusId] = useState<string | null>(null);
  const [editDriver, setEditDriver] = useState('');
  const [editStatus, setEditStatus] = useState<BusStatus>('في الطريق');
  const [addStudentId, setAddStudentId] = useState('');
  const [movingPassengerId, setMovingPassengerId] = useState<string | null>(null);
  const [targetBusId, setTargetBusId] = useState('');

  // Live Google Maps Route Modal
  const [trackingBus, setTrackingBus] = useState<TransportBusRecord | null>(null);

  // Delete Confirm
  const [deletingBus, setDeletingBus] = useState<TransportBusRecord | null>(null);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const activeBus = useMemo(
    () => (activeBusId ? buses.find((b) => b.id === activeBusId) || null : null),
    [buses, activeBusId]
  );

  const openBusDetail = (b: TransportBusRecord) => {
    setActiveBusId(b.id);
    setEditDriver(b.driverName);
    setEditStatus(b.status);
    setAddStudentId('');
    setMovingPassengerId(null);
    const other = buses.find((x) => x.id !== b.id);
    setTargetBusId(other?.id || '');
  };

  const handleCreateBus = async () => {
    if (!newName.trim() || !newDriver.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم الباص واسم السائق.' });
      return;
    }
    setSubmitting(true);
    const res = await createTransportBus({
      complexId,
      mosqueId: newMosqueId || null,
      name: newName,
      driverName: newDriver,
      status: newStatus,
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setNewName('');
    setNewDriver('');
    setNewMosqueId('');
    setNewStatus('في الطريق');
    onCloseAddModal();
    await onRefresh();
    onShowToast({ type: 'success', text: 'تمت إضافة الباص بنجاح.' });
  };

  const handleSaveDriverAndStatus = async () => {
    if (!activeBus) return;
    if (!editDriver.trim()) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم السائق.' });
      return;
    }
    setSubmitting(true);
    const res = await updateTransportBus(activeBus.id, {
      driverName: editDriver,
      status: editStatus,
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم تحديث بيانات السائق وحالة الباص.' });
  };

  const handleAddPassenger = async () => {
    if (!activeBus || !addStudentId) return;
    if (activeBus.passengerIds.includes(addStudentId)) {
      onShowToast({ type: 'error', text: 'الطالب موجود بالفعل في هذا الباص.' });
      return;
    }
    setSubmitting(true);
    // Remove student from any other bus first so each student is in one bus
    const prevBus = buses.find((b) => b.id !== activeBus.id && b.passengerIds.includes(addStudentId));
    if (prevBus) {
      await updateTransportBus(prevBus.id, {
        passengerIds: prevBus.passengerIds.filter((id) => id !== addStudentId),
      });
    }
    const res = await updateTransportBus(activeBus.id, {
      passengerIds: [...activeBus.passengerIds, addStudentId],
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setAddStudentId('');
    await onRefresh();
    onShowToast({ type: 'success', text: 'تمت إضافة الراكب إلى الباص.' });
  };

  const handleRemovePassenger = async (studentId: string) => {
    if (!activeBus) return;
    setSubmitting(true);
    const res = await updateTransportBus(activeBus.id, {
      passengerIds: activeBus.passengerIds.filter((id) => id !== studentId),
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({ type: 'success', text: 'تمت إزالة الراكب من الباص.' });
  };

  const handleConfirmMovePassenger = async (studentId: string) => {
    if (!activeBus || !targetBusId) return;
    const destBus = buses.find((b) => b.id === targetBusId);
    if (!destBus) return;
    setSubmitting(true);
    const r1 = await updateTransportBus(activeBus.id, {
      passengerIds: activeBus.passengerIds.filter((id) => id !== studentId),
    });
    const destList = destBus.passengerIds.includes(studentId)
      ? destBus.passengerIds
      : [...destBus.passengerIds, studentId];
    const r2 = await updateTransportBus(destBus.id, { passengerIds: destList });
    setSubmitting(false);
    if (r1.error || r2.error) {
      onShowToast({ type: 'error', text: r1.error || r2.error || 'تعذر نقل الراكب.' });
      return;
    }
    setMovingPassengerId(null);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم نقل الراكب إلى «${destBus.name}».` });
  };

  const handleConfirmDeleteBus = async () => {
    if (!deletingBus) return;
    setSubmitting(true);
    const res = await deleteTransportBus(deletingBus.id);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    if (activeBusId === deletingBus.id) setActiveBusId(null);
    setDeletingBus(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف الباص بنجاح.' });
  };

  const availableStudentsToAdd = useMemo(() => {
    if (!activeBus) return [];
    const currentSet = new Set(activeBus.passengerIds);
    return students.filter((s) => !currentSet.has(s.id));
  }, [activeBus, students]);

  return (
    <div className="flex flex-col gap-5">
      {buses.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[34px] text-light-primary">
            directions_bus
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد باصات مسجلة في المجمع بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            أضف الباصات الخاصة بكل مسجد مع تحديد السائق وحالة الرحلة لإدارة الركاب وتوزيعهم.
          </p>
          {allowCreate && (
            <button
              type="button"
              onClick={onOpenAddModal}
              className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              <span>إضافة باص</span>
            </button>
          )}
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {buses.map((b) => {
            const mosqueName = (b.mosqueId && mosqueById.get(b.mosqueId)) || 'مقر المجمع الرئيسي';
            return (
              <article
                key={b.id}
                onClick={() => openBusDetail(b)}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-headline text-title-md text-light-on-surface">{b.name}</h2>
                    <span className="text-body-sm text-light-on-surface-variant block">
                      {complexName} • {mosqueName}
                    </span>
                    <span className="text-body-sm text-light-on-surface-variant block mt-0.5">
                      السائق: <strong className="font-medium text-light-on-surface">{b.driverName}</strong>
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-label-md shrink-0 ${
                      STATUS_BADGE_MAP[b.status]
                    }`}
                  >
                    {b.status}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant text-body-md">
                  <span className="text-light-primary font-label text-label-md tabular-nums">
                    عدد الركاب: {b.passengerIds.length}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTrackingBus(b);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90"
                    >
                      <span className="material-symbols-outlined text-[16px]">map</span>
                      <span>تابع الرحلة</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingBus(b);
                      }}
                      className="text-light-error font-label text-label-md hover:underline"
                    >
                      حذف الباص
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Add Bus Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4 shadow-md">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                إضافة باص جديد
              </h2>
              <button
                type="button"
                onClick={onCloseAddModal}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">اسم الباص</span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="مثال: باص النور (1)"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">السائق</span>
                <input
                  type="text"
                  value={newDriver}
                  onChange={(e) => setNewDriver(e.target.value)}
                  placeholder="اسم السائق الكامل"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسجد التابع له</span>
                <select
                  value={newMosqueId}
                  onChange={(e) => setNewMosqueId(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-2 pr-3 pl-8 text-body-md"
                >
                  <option value="">مقر المجمع الرئيسي</option>
                  {mosques.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">الحالة الحالية</span>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as BusStatus)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-2 pr-3 pl-8 text-body-md"
                >
                  {BUS_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={onCloseAddModal}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreateBus}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                حفظ الباص
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bus Passengers & Driver Modal */}
      {activeBus && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-xl w-full p-6 flex flex-col gap-4 shadow-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {activeBus.name}
                </h2>
                <span className="text-body-sm text-light-on-surface-variant">
                  {(activeBus.mosqueId && mosqueById.get(activeBus.mosqueId)) || 'مقر المجمع الرئيسي'} •{' '}
                  {activeBus.status}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveBusId(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Edit Driver & Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant items-end">
              <label className="flex flex-col gap-1 sm:col-span-1">
                <span className="font-label text-label-md">تعديل السائق</span>
                <input
                  type="text"
                  value={editDriver}
                  onChange={(e) => setEditDriver(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1 sm:col-span-1">
                <span className="font-label text-label-md">حالة الباص</span>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as BusStatus)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-md"
                >
                  {BUS_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSaveDriverAndStatus}
                className="px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                حفظ التعديلات
              </button>
            </div>

            {/* Add Passenger */}
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex-1 min-w-[200px] flex flex-col gap-1">
                <span className="font-label text-label-md">إضافة راكب (طالب) للباص</span>
                <select
                  value={addStudentId}
                  onChange={(e) => setAddStudentId(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-md"
                >
                  <option value="">— اختر طالباً —</option>
                  {availableStudentsToAdd.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!addStudentId || submitting}
                onClick={handleAddPassenger}
                className="px-3.5 py-2 rounded-sm border border-light-primary text-light-primary font-label text-label-md hover:bg-info-container/40 disabled:opacity-50"
              >
                إضافة للباص
              </button>
            </div>

            {/* Passengers List */}
            <div className="flex flex-col gap-2">
              <h3 className="font-headline text-title-md text-light-on-surface">
                الركاب في الباص ({activeBus.passengerIds.length})
              </h3>
              {activeBus.passengerIds.length === 0 ? (
                <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant text-body-md">
                  لا يوجد ركاب مسجلون في هذا الباص حالياً.
                </div>
              ) : (
                activeBus.passengerIds.map((pid) => {
                  const st = userById.get(pid);
                  const passengerName = st?.name || 'طالب غير متوفر';
                  const isMoving = movingPassengerId === pid;
                  return (
                    <div
                      key={pid}
                      className="p-2.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-light-on-surface">{passengerName}</span>
                        <div className="flex gap-3">
                          {buses.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setMovingPassengerId(isMoving ? null : pid)}
                              className="text-light-primary font-label text-label-md hover:underline"
                            >
                              نقل لباص آخر
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleRemovePassenger(pid)}
                            className="text-light-error font-label text-label-md hover:underline"
                          >
                            حذف
                          </button>
                        </div>
                      </div>
                      {isMoving && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-light-outline-variant">
                          <select
                            value={targetBusId}
                            onChange={(e) => setTargetBusId(e.target.value)}
                            className="flex-1 min-w-[160px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1 pr-3 pl-8 text-body-sm"
                          >
                            {buses
                              .filter((b) => b.id !== activeBus.id)
                              .map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name} ({b.driverName})
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            disabled={submitting || !targetBusId}
                            onClick={() => handleConfirmMovePassenger(pid)}
                            className="px-3 py-1 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
                          >
                            تأكيد النقل
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <LiveBusRouteMapModal
        bus={trackingBus}
        mosques={mosques}
        schedule={schedule}
        onClose={() => setTrackingBus(null)}
      />

      <ConfirmModal
        open={!!deletingBus}
        title="تأكيد حذف الباص"
        description={`هل أنت متأكد من حذف «${deletingBus?.name || ''}»؟`}
        isBusy={submitting}
        onCancel={() => setDeletingBus(null)}
        onConfirm={handleConfirmDeleteBus}
      />
    </div>
  );
};
