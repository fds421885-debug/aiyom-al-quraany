import React, { useEffect, useMemo, useState } from 'react';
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
  TripDirection,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { LiveBusRouteMapModal, MosqueLocationPickerMap } from './GoogleMapsWidgets';
import { ModalShell } from './ModalShell';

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

const BUS_STATUSES: BusStatus[] = ['توّه يعبّي', 'في الطريق', 'وصل للمقر', 'معطل'];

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

  // Add Bus Form (parity with Admin Staff bus setup + mosque assignment + live coordinates)
  const [newMosqueId, setNewMosqueId] = useState('');
  const [newName, setNewName] = useState('');
  const [newDriver, setNewDriver] = useState('');
  const [newDriverNid, setNewDriverNid] = useState('');
  const [newDriverPhone, setNewDriverPhone] = useState('');
  const [newTripDir, setNewTripDir] = useState<TripDirection>('go');
  const [newIsAccompanied, setNewIsAccompanied] = useState(true);
  const [newStatus, setNewStatus] = useState<BusStatus>('توّه يعبّي');
  const [newLat, setNewLat] = useState<number | null>(null);
  const [newLng, setNewLng] = useState<number | null>(null);
  const [newLocationAddress, setNewLocationAddress] = useState('');

  // Detail / Edit Bus Modal
  const [activeBusId, setActiveBusId] = useState<string | null>(null);
  const [editMosqueId, setEditMosqueId] = useState('');
  const [editDriver, setEditDriver] = useState('');
  const [editDriverNid, setEditDriverNid] = useState('');
  const [editDriverPhone, setEditDriverPhone] = useState('');
  const [editTripDir, setEditTripDir] = useState<TripDirection>('go');
  const [editIsAccompanied, setEditIsAccompanied] = useState(true);
  const [editStatus, setEditStatus] = useState<BusStatus>('في الطريق');
  const [addStudentId, setAddStudentId] = useState('');
  const [movingPassengerId, setMovingPassengerId] = useState<string | null>(null);
  const [targetBusId, setTargetBusId] = useState('');

  // Live Google Maps Route Modal
  const [trackingBusId, setTrackingBusId] = useState<string | null>(null);

  // Delete Confirm
  const [deletingBus, setDeletingBus] = useState<TransportBusRecord | null>(null);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const hostMosque = useMemo(
    () =>
      (schedule?.hostMosqueId && mosqueById.get(schedule.hostMosqueId)) ||
      mosques.find((m) => m.mosqueType === 'مسجد رئيسي') ||
      mosques[0] ||
      null,
    [schedule, mosqueById, mosques]
  );

  // Initialize defaults whenever Add Bus modal opens
  useEffect(() => {
    if (!addModalOpen) return;
    const defaultMosque = mosques[0] || null;
    setNewMosqueId(defaultMosque?.id || '');
    setNewName(defaultMosque ? `باص ${defaultMosque.name}` : '');
    setNewDriver('');
    setNewDriverNid('');
    setNewDriverPhone('');
    setNewTripDir('go');
    setNewIsAccompanied(true);
    setNewStatus('توّه يعبّي');
    setNewLat(defaultMosque?.latitude ?? hostMosque?.latitude ?? null);
    setNewLng(defaultMosque?.longitude ?? hostMosque?.longitude ?? null);
    setNewLocationAddress(defaultMosque?.address || defaultMosque?.location || '');
  }, [addModalOpen, mosques, hostMosque]);

  const handleSelectNewMosque = (mosqueId: string) => {
    const prevMosque = newMosqueId ? mosqueById.get(newMosqueId) : null;
    const nextMosque = mosqueId ? mosqueById.get(mosqueId) : null;
    const prevAutoName = prevMosque ? `باص ${prevMosque.name}` : '';
    setNewMosqueId(mosqueId);

    if (!newName.trim() || newName.trim() === prevAutoName) {
      setNewName(nextMosque ? `باص ${nextMosque.name}` : '');
    }
    if (nextMosque) {
      setNewLat(nextMosque.latitude ?? hostMosque?.latitude ?? null);
      setNewLng(nextMosque.longitude ?? hostMosque?.longitude ?? null);
      setNewLocationAddress(nextMosque.address || nextMosque.location || '');
    } else {
      setNewLat(hostMosque?.latitude ?? null);
      setNewLng(hostMosque?.longitude ?? null);
      setNewLocationAddress(hostMosque?.address || hostMosque?.location || '');
    }
  };

  const activeBus = useMemo(
    () => (activeBusId ? buses.find((b) => b.id === activeBusId) || null : null),
    [buses, activeBusId]
  );

  const trackingBus = useMemo(
    () => (trackingBusId ? buses.find((b) => b.id === trackingBusId) || null : null),
    [buses, trackingBusId]
  );

  const openBusDetail = (b: TransportBusRecord) => {
    setActiveBusId(b.id);
    setEditMosqueId(b.mosqueId || '');
    setEditDriver(b.driverName);
    setEditDriverNid(b.driverNationalId || '');
    setEditDriverPhone(b.driverPhone || '');
    setEditTripDir(b.tripDirection || 'go');
    setEditIsAccompanied(b.isAccompanied !== false);
    setEditStatus(b.status);
    setAddStudentId('');
    setMovingPassengerId(null);
    const other = buses.find((x) => x.id !== b.id);
    setTargetBusId(other?.id || '');
  };

  const handleCreateBus = async () => {
    const selectedMosque = newMosqueId ? mosqueById.get(newMosqueId) || null : null;
    const effectiveName =
      newName.trim() || (selectedMosque ? `باص ${selectedMosque.name}` : '');

    if (!effectiveName || !newDriver.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم الباص واسم السائق.' });
      return;
    }
    if (newDriverNid.trim() && !/^\d{10}$/.test(newDriverNid.trim())) {
      onShowToast({ type: 'error', text: 'رقم هوية السائق يجب أن يتكون من 10 أرقام.' });
      return;
    }
    if (!newDriverPhone.trim()) {
      onShowToast({ type: 'error', text: 'يرجى إدخال رقم تواصل السائق.' });
      return;
    }

    const effectiveLat = newLat ?? selectedMosque?.latitude ?? hostMosque?.latitude ?? null;
    const effectiveLng = newLng ?? selectedMosque?.longitude ?? hostMosque?.longitude ?? null;

    setSubmitting(true);
    const res = await createTransportBus({
      complexId,
      mosqueId: newMosqueId || null,
      name: effectiveName,
      driverName: newDriver,
      driverNationalId: newDriverNid,
      driverPhone: newDriverPhone,
      tripDirection: newTripDir,
      isAccompanied: newIsAccompanied,
      boardingStage: 'idle',
      status: newStatus,
      currentLat: effectiveLat,
      currentLng: effectiveLng,
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onCloseAddModal();
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تم حفظ ${res.data?.name || effectiveName} مع كامل بيانات السائق والموقع.`,
    });
  };

  const handleSaveDriverAndStatus = async () => {
    if (!activeBus) return;
    if (!editDriver.trim()) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم السائق.' });
      return;
    }
    if (editDriverNid.trim() && !/^\d{10}$/.test(editDriverNid.trim())) {
      onShowToast({ type: 'error', text: 'رقم هوية السائق يجب أن يتكون من 10 أرقام.' });
      return;
    }

    const pickedMosque = editMosqueId ? mosqueById.get(editMosqueId) || null : null;

    setSubmitting(true);
    const res = await updateTransportBus(activeBus.id, {
      mosqueId: editMosqueId || null,
      driverName: editDriver,
      driverNationalId: editDriverNid,
      driverPhone: editDriverPhone,
      tripDirection: editTripDir,
      isAccompanied: editIsAccompanied,
      status: editStatus,
      ...(activeBus.currentLat == null && pickedMosque?.latitude != null
        ? { currentLat: pickedMosque.latitude, currentLng: pickedMosque.longitude ?? null }
        : {}),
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
    if (trackingBusId === deletingBus.id) setTrackingBusId(null);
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
            أضف الباصات الخاصة بكل مسجد مع تحديد السائق ورقم تواصله والموقع على الخريطة لإدارة الركاب وتتبع الرحلة.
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
            const mosqueObj = b.mosqueId ? mosqueById.get(b.mosqueId) : undefined;
            const mosqueName = mosqueObj?.name || 'مقر المجمع الرئيسي';
            const hasCoords =
              (b.currentLat != null && b.currentLng != null) ||
              (mosqueObj?.latitude != null && mosqueObj?.longitude != null);
            return (
              <article
                key={b.id}
                onClick={() => openBusDetail(b)}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-headline text-title-md text-light-on-surface truncate">
                      {b.name}
                    </h2>
                    <span className="text-body-sm text-light-on-surface-variant block">
                      {complexName} • {mosqueName}
                    </span>
                    <span className="text-body-sm text-light-on-surface-variant block mt-0.5">
                      السائق: <strong className="font-medium text-light-on-surface">{b.driverName}</strong>
                      {b.driverPhone ? ` • ${b.driverPhone}` : ''}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className="px-2 py-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-[11px] font-label">
                        {b.tripDirection === 'return' ? 'رحلة العودة' : 'رحلة الذهاب'}
                      </span>
                      <span className="px-2 py-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-[11px] font-label">
                        {b.isAccompanied === false ? 'غير مرافق' : 'مرافق'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-sm text-[11px] font-label ${
                          hasCoords
                            ? 'bg-success-container/70 text-on-success-container'
                            : 'bg-warning-container/70 text-on-warning-container'
                        }`}
                      >
                        {hasCoords ? 'الموقع مثبت' : 'بانتظار تحديد الموقع'}
                      </span>
                    </div>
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
                        setTrackingBusId(b.id);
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

      {/* Add Bus Modal — matches Admin Staff's bus fields + mosque selection + map coordinates */}
      <ModalShell
        open={addModalOpen}
        onClose={onCloseAddModal}
        title={
          newMosqueId && mosqueById.get(newMosqueId)
            ? `بيانات سائق باص ${mosqueById.get(newMosqueId)!.name}`
            : 'إعداد باص جديد في المجمع'
        }
        subtitle="تصل بيانات السائق ورقم تواصله والموقع مباشرة لإداري المسجد في قسم النقل"
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={onCloseAddModal}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleCreateBus}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {submitting ? 'جارٍ الحفظ...' : 'حفظ بيانات الباص'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-label text-label-md mb-1">المسجد التابع له *</label>
              <AppSelect
                value={newMosqueId}
                onChange={handleSelectNewMosque}
                options={[
                  ...mosques.map((m) => ({ value: m.id, label: m.name })),
                  { value: '', label: 'مقر المجمع الرئيسي' },
                ]}
                placeholder="اختر المسجد..."
              />
            </div>
            <div>
              <label className="block font-label text-label-md mb-1">اسم الباص</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="يُسمى تلقائياً باسم المسجد"
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-label text-label-md mb-1">اسم السائق *</label>
              <input
                type="text"
                value={newDriver}
                onChange={(e) => setNewDriver(e.target.value)}
                placeholder="الاسم الكامل للسائق"
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
              />
            </div>
            <div>
              <label className="block font-label text-label-md mb-1">
                رقم الهوية / الإقامة (10 أرقام)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={newDriverNid}
                onChange={(e) => setNewDriverNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10xxxxxxxx / 20xxxxxxxx"
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
                dir="ltr"
              />
            </div>
            <div>
              <label className="block font-label text-label-md mb-1">رقم تواصل السائق *</label>
              <input
                type="tel"
                value={newDriverPhone}
                onChange={(e) => setNewDriverPhone(e.target.value)}
                placeholder="05xxxxxxxx"
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
                dir="ltr"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-label text-label-md mb-1">اتجاه الرحلة</label>
              <AppSelect
                value={newTripDir}
                onChange={(val) => setNewTripDir(val as TripDirection)}
                searchable={false}
                options={[
                  { value: 'go', label: 'رحلة الذهاب' },
                  { value: 'return', label: 'رحلة العودة' },
                ]}
              />
            </div>
            <div>
              <label className="block font-label text-label-md mb-1">المرافقة والملاحة</label>
              <AppSelect
                value={newIsAccompanied ? 'accompanied' : 'unaccompanied'}
                onChange={(val) => setNewIsAccompanied(val === 'accompanied')}
                searchable={false}
                options={[
                  { value: 'accompanied', label: 'مرافق (إشراف إداري مباشر)' },
                  { value: 'unaccompanied', label: 'غير مرافق (رابط السائق)' },
                ]}
              />
            </div>
            <div>
              <label className="block font-label text-label-md mb-1">الحالة الحالية</label>
              <AppSelect
                value={newStatus}
                onChange={(val) => setNewStatus(val as BusStatus)}
                searchable={false}
                options={BUS_STATUSES.map((st) => ({ value: st, label: st }))}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5 pt-1">
            <label className="font-label text-label-md text-light-on-surface">
              نقطة انطلاق الباص والموقع على الخريطة
            </label>
            <MosqueLocationPickerMap
              lat={newLat}
              lng={newLng}
              address={newLocationAddress}
              onSelect={(loc) => {
                setNewLat(loc.lat);
                setNewLng(loc.lng);
                if (loc.address) setNewLocationAddress(loc.address);
              }}
            />
          </div>
        </div>
      </ModalShell>

      {/* Bus Passengers & Driver Modal */}
      {activeBus && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-2xl w-full p-6 flex flex-col gap-4 shadow-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {activeBus.name}
                </h2>
                <span className="text-body-sm text-light-on-surface-variant">
                  {(activeBus.mosqueId && mosqueById.get(activeBus.mosqueId)?.name) || 'مقر المجمع الرئيسي'} •{' '}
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

            {/* Edit Driver, Contact, Mosque & Status */}
            <div className="flex flex-col gap-3 p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">اسم السائق</span>
                  <input
                    type="text"
                    value={editDriver}
                    onChange={(e) => setEditDriver(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">رقم الهوية (10 أرقام)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={editDriverNid}
                    onChange={(e) => setEditDriverNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-mono text-body-md"
                    dir="ltr"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">جوال السائق</span>
                  <input
                    type="tel"
                    value={editDriverPhone}
                    onChange={(e) => setEditDriverPhone(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-mono text-body-md"
                    dir="ltr"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-md">المسجد</span>
                  <AppSelect
                    value={editMosqueId}
                    onChange={setEditMosqueId}
                    options={[
                      { value: '', label: 'مقر المجمع الرئيسي' },
                      ...mosques.map((m) => ({ value: m.id, label: m.name })),
                    ]}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-md">الاتجاه</span>
                  <AppSelect
                    value={editTripDir}
                    onChange={(val) => setEditTripDir(val as TripDirection)}
                    searchable={false}
                    options={[
                      { value: 'go', label: 'ذهاب' },
                      { value: 'return', label: 'عودة' },
                    ]}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-md">المرافقة</span>
                  <AppSelect
                    value={editIsAccompanied ? 'accompanied' : 'unaccompanied'}
                    onChange={(val) => setEditIsAccompanied(val === 'accompanied')}
                    searchable={false}
                    options={[
                      { value: 'accompanied', label: 'مرافق' },
                      { value: 'unaccompanied', label: 'غير مرافق' },
                    ]}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-md">حالة الباص</span>
                  <AppSelect
                    value={editStatus}
                    onChange={(val) => setEditStatus(val as BusStatus)}
                    searchable={false}
                    options={BUS_STATUSES.map((st) => ({ value: st, label: st }))}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSaveDriverAndStatus}
                  className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
                >
                  حفظ التعديلات
                </button>
              </div>
            </div>

            {/* Add Passenger */}
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[200px] flex flex-col gap-1">
                <span className="font-label text-label-md">إضافة راكب (طالب) للباص</span>
                <AppSelect
                  value={addStudentId}
                  onChange={setAddStudentId}
                  searchable
                  placeholder="— اختر طالباً —"
                  options={[
                    { value: '', label: '— اختر طالباً —' },
                    ...availableStudentsToAdd.map((st) => ({ value: st.id, label: st.name })),
                  ]}
                />
              </div>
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
                          <div className="flex-1 min-w-[160px]">
                            <AppSelect
                              value={targetBusId}
                              onChange={setTargetBusId}
                              options={buses
                                .filter((b) => b.id !== activeBus.id)
                                .map((b) => ({
                                  value: b.id,
                                  label: b.name,
                                  subLabel: b.driverName,
                                }))}
                              placeholder="اختر الباص المنقول إليه"
                            />
                          </div>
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
        onClose={() => setTrackingBusId(null)}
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
