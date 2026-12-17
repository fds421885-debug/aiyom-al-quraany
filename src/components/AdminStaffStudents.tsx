import React, { useEffect, useMemo, useState } from 'react';
import {
  createHalqaWithMembers,
  createMosqueStudent,
  getOrCreateMosqueStudentRegistrationLink,
  isValidPhoneInput,
  StudentRegistrationLinkRecord,
  toggleMosqueStudentRegistrationLink,
} from '../services/platformService';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { PhoneInput } from './PhoneInput';

interface AdminStaffStudentsProps {
  complexId: string;
  complexName: string;
  mosque: MosqueRecord;
  mosqueHalaqat: HalqaRecord[];
  mosqueStudents: UserProfile[];
  currentUserId?: string;
  addModalOpen: boolean;
  onCloseAddModal: () => void;
  onOpenAddModal: () => void;
  onJumpToTransportWithStudents: (studentIds: string[]) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const TRACK_OPTIONS = [
  { value: 'جزء عمّ', label: 'جزء عمّ (1 جزء)' },
  { value: 'جزءان', label: 'جزءان (2 جزء)' },
  { value: '3 أجزاء', label: '3 أجزاء' },
  { value: '5 أجزاء', label: '5 أجزاء' },
  { value: '10 أجزاء', label: '10 أجزاء' },
  { value: '15 جزءاً', label: '15 جزءاً' },
  { value: '20 جزءاً', label: '20 جزءاً' },
  { value: '25 جزءاً', label: '25 جزءاً' },
  { value: 'القرآن كاملاً (30 جزءاً)', label: 'القرآن كاملاً (30 جزءاً)' },
];

export const AdminStaffStudents: React.FC<AdminStaffStudentsProps> = ({
  complexId,
  complexName,
  mosque,
  mosqueHalaqat,
  mosqueStudents,
  currentUserId,
  addModalOpen,
  onCloseAddModal,
  onJumpToTransportWithStudents,
  onRefresh,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<'inside' | 'outside'>('inside');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Registration Link Modal states
  const [regModalOpen, setRegModalOpen] = useState(false);
  const [regBusy, setRegBusy] = useState(false);
  const [regRecord, setRegRecord] = useState<StudentRegistrationLinkRecord | null>(null);
  const [regUrl, setRegUrl] = useState('');
  const [regCopied, setRegCopied] = useState(false);

  // Create Student Modal fields (mosque locked to currentUser.mosqueId)
  const [newName, setNewName] = useState('');
  const [newNid, setNewNid] = useState('');
  const [newAge, setNewAge] = useState('');
  const [newParentPhone, setNewParentPhone] = useState('');
  const [newStudentPhone, setNewStudentPhone] = useState('');
  const [newHalqaId, setNewHalqaId] = useState('');
  const [createNewHalqa, setCreateNewHalqa] = useState(false);
  const [newHalqaName, setNewHalqaName] = useState('');
  const [newTrack, setNewTrack] = useState('5 أجزاء');
  const [saving, setSaving] = useState(false);

  const halqaById = useMemo(
    () => new Map(mosqueHalaqat.map((h) => [h.id, h])),
    [mosqueHalaqat]
  );

  const approvedStudents = useMemo(
    () => mosqueStudents.filter((s) => s.tripApproved !== false),
    [mosqueStudents]
  );

  useEffect(() => {
    const validIds = new Set(mosqueStudents.map((s) => s.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [mosqueStudents]);

  useEffect(() => {
    if (!addModalOpen) return;
    if (mosqueHalaqat.length === 0) {
      setCreateNewHalqa(true);
      setNewHalqaId('');
    } else if (!newHalqaId || !halqaById.has(newHalqaId)) {
      setNewHalqaId(mosqueHalaqat[0].id);
      setCreateNewHalqa(false);
    }
  }, [addModalOpen, mosqueHalaqat, halqaById, newHalqaId]);

  const displayedStudents = useMemo(() => {
    const base = subTab === 'inside' ? approvedStudents : mosqueStudents;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.nationalId.includes(q) ||
        (s.parentPhone && s.parentPhone.includes(q)) ||
        (s.phone && s.phone.includes(q))
    );
  }, [subTab, approvedStudents, mosqueStudents, searchQuery]);

  const halqaOptions = useMemo(
    () =>
      mosqueHalaqat.map((h) => ({
        value: h.id,
        label: h.name,
      })),
    [mosqueHalaqat]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllDisplayed = () => {
    const allIds = displayedStudents.map((s) => s.id);
    const allSelected =
      allIds.length > 0 && allIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !allIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...allIds])));
    }
  };

  const handleCreateStudent = async () => {
    const cleanName = newName.trim();
    const cleanNid = newNid.replace(/\D/g, '').trim();
    const parsedAge = Number(newAge);

    if (!cleanName) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم الطالب كاملاً.' });
      return;
    }
    if (!/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' });
      return;
    }
    if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
      onShowToast({
        type: 'error',
        text: 'يرجى إدخال عمر الطالب (إلزامي، بين 4 و 80 سنة) للتوزيع المتقارب في العمر.',
      });
      return;
    }
    if (!isValidPhoneInput(newParentPhone)) {
      onShowToast({
        type: 'error',
        text: 'يرجى إدخال رقم جوال ولي الأمر بشكل صحيح (مثال: 05XXXXXXXX).',
      });
      return;
    }
    if (newStudentPhone.trim() && !isValidPhoneInput(newStudentPhone)) {
      onShowToast({
        type: 'error',
        text: 'رقم جوال الطالب المدخل غير صحيح.',
      });
      return;
    }
    if (createNewHalqa) {
      if (!newHalqaName.trim()) {
        onShowToast({ type: 'error', text: 'يرجى إدخال اسم الحلقة الجديدة لهذا المسجد.' });
        return;
      }
    } else if (!newHalqaId || !halqaById.has(newHalqaId)) {
      onShowToast({ type: 'error', text: 'اختيار الحلقة في مسجدك شرط إلزامي لإضافة الطالب.' });
      return;
    }

    setSaving(true);
    let targetHalqaId = newHalqaId;
    let targetHalqaName = halqaById.get(newHalqaId)?.name || null;
    if (createNewHalqa) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId: mosque.id,
        name: newHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setSaving(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      targetHalqaName = hRes.data.name;
    }

    const res = await createMosqueStudent({
      complexId,
      assignedComplex: complexName,
      mosqueId: mosque.id,
      name: newName,
      nationalId: newNid,
      age: parsedAge,
      parentPhone: newParentPhone,
      studentPhone: newStudentPhone,
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
      track: newTrack,
    });
    setSaving(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    onShowToast({ type: 'success', text: 'تمت إضافة الطالب وربطه بمسجدك وحلقته بنجاح.' });
    setNewName('');
    setNewNid('');
    setNewAge('');
    setNewParentPhone('');
    setNewStudentPhone('');
    setNewHalqaId(mosqueHalaqat[0]?.id || '');
    setCreateNewHalqa(false);
    setNewHalqaName('');
    onCloseAddModal();
    await onRefresh();
  };

  const transportLabel = (stu: UserProfile) => {
    if (stu.transportAssignment === 'bus') return stu.arrivalMethod || 'باص المسجد';
    if (stu.transportAssignment === 'teacher')
      return stu.companionName ? `مع المعلم ${stu.companionName}` : 'مع معلم';
    if (stu.transportAssignment === 'parent') return 'مع ولي الأمر';
    return 'غير محدد';
  };

  const handleOpenRegistrationLinkModal = async () => {
    setRegModalOpen(true);
    setRegBusy(true);
    const res = await getOrCreateMosqueStudentRegistrationLink({
      complexId,
      complexName,
      mosqueId: mosque.id,
      mosqueName: mosque.name,
      createdById: currentUserId || null,
    });
    setRegBusy(false);
    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر تجهيز رابط التسجيل.' });
      return;
    }
    setRegRecord(res.data.record);
    setRegUrl(res.data.url);
  };

  const handleCopyRegLink = async () => {
    if (!regUrl) return;
    try {
      await navigator.clipboard?.writeText(regUrl);
      setRegCopied(true);
      onShowToast({ type: 'success', text: 'تم نسخ رابط تسجيل الطلاب بنجاح.' });
      window.setTimeout(() => setRegCopied(false), 2200);
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ التلقائي؛ انسخ الرابط يدوياً.' });
    }
  };

  const handleRegenerateRegLink = async () => {
    setRegBusy(true);
    const res = await getOrCreateMosqueStudentRegistrationLink({
      complexId,
      complexName,
      mosqueId: mosque.id,
      mosqueName: mosque.name,
      createdById: currentUserId || null,
      forceRegenerate: true,
    });
    setRegBusy(false);
    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر تجديد الرابط.' });
      return;
    }
    setRegRecord(res.data.record);
    setRegUrl(res.data.url);
    onShowToast({ type: 'success', text: 'تم إنشاء رابط جديد وإلغاء الرابط السابق.' });
  };

  const handleToggleRegLink = async () => {
    if (!regRecord) return;
    setRegBusy(true);
    const res = await toggleMosqueStudentRegistrationLink({
      complexId,
      complexName,
      mosqueId: mosque.id,
      mosqueName: mosque.name,
      isActive: !regRecord.isActive,
    });
    setRegBusy(false);
    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر تغيير حالة الرابط.' });
      return;
    }
    setRegRecord(res.data.record);
    setRegUrl(res.data.url);
    onShowToast({
      type: 'success',
      text: res.data.record.isActive
        ? 'تم تفعيل رابط تسجيل الطلاب.'
        : 'تم إيقاف رابط تسجيل الطلاب مؤقتاً.',
    });
  };

  const whatsAppInviteUrl = useMemo(() => {
    if (!regUrl) return '';
    const msg = `السلام عليكم ورحمة الله وبركاته\nندعو طلاب «${mosque.name}» للتسجيل في اليوم القرآني وتحديد الحلقة عبر الرابط التالي:\n${regUrl}`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [regUrl, mosque.name]);

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-tabs, Registration Link & Search */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('inside')}
            className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md transition-colors ${
              subTab === 'inside'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            داخل اليوم القرآني — المعتمدون ({approvedStudents.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('outside')}
            className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md transition-colors ${
              subTab === 'outside'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            خارج اليوم القرآني — جميع طلاب المسجد ({mosqueStudents.length})
          </button>
          <button
            type="button"
            onClick={() => void handleOpenRegistrationLinkModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-sm bg-info-container text-on-info-container border border-light-primary/25 font-label text-label-md hover:opacity-90 transition-opacity"
          >
            <span className="material-symbols-outlined text-[18px]">link</span>
            <span>رابط التسجيل للطلاب</span>
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث بالاسم أو الهوية أو الجوال..."
            className="w-full h-11 pr-9 pl-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
          />
        </div>
      </section>

      {/* Multi-select action bar */}
      {selectedIds.length > 0 && (
        <section className="bg-info-container text-on-info-container border border-light-primary/25 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="font-label text-label-md">
            تم تحديد <strong className="font-mono tabular-nums">{selectedIds.length}</strong>{' '}
            طالب/طلاب
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-3 py-2 min-h-[40px] rounded-sm border border-light-primary/30 text-light-primary font-label text-label-md"
            >
              إلغاء التحديد
            </button>
            <button
              type="button"
              onClick={() => onJumpToTransportWithStudents(selectedIds)}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
            >
              <span className="material-symbols-outlined text-[18px]">directions_bus</span>
              <span>تحديد وسيلة النقل للمحددين</span>
            </button>
          </div>
        </section>
      )}

      {/* Students Table */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-3 py-3 w-12 text-center">
                  <input
                    type="checkbox"
                    checked={
                      displayedStudents.length > 0 &&
                      displayedStudents.every((s) => selectedIds.includes(s.id))
                    }
                    onChange={toggleSelectAllDisplayed}
                    aria-label="تحديد الكل"
                    className="w-4 h-4 accent-light-primary cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3 font-medium">اسم الطالب</th>
                <th className="px-4 py-3 font-medium">رقم الهوية</th>
                <th className="px-4 py-3 font-medium">جوال الطالب</th>
                <th className="px-4 py-3 font-medium">جوال ولي الأمر</th>
                <th className="px-4 py-3 font-medium">الحلقة / المسار</th>
                <th className="px-4 py-3 font-medium">وسيلة النقل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {displayedStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-light-on-surface-variant">
                    لا يوجد طلاب مطابقون للبحث في هذا القسم.
                  </td>
                </tr>
              ) : (
                displayedStudents.map((stu) => {
                  const checked = selectedIds.includes(stu.id);
                  return (
                    <tr
                      key={stu.id}
                      onClick={() => toggleSelect(stu.id)}
                      className={`cursor-pointer transition-colors ${
                        checked
                          ? 'bg-light-primary/8'
                          : 'hover:bg-light-surface-container-low/60'
                      }`}
                    >
                      <td
                        className="px-3 py-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(stu.id)}
                          className="w-4 h-4 accent-light-primary cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3 font-medium text-light-on-surface">
                        {stu.name}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                        {stu.nationalId}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums" dir="ltr">
                        {stu.phone || '—'}
                      </td>
                      <td
                        className="px-4 py-3 font-mono tabular-nums font-medium text-light-primary"
                        dir="ltr"
                      >
                        {stu.parentPhone || '—'}
                      </td>
                      <td className="px-4 py-3 text-body-sm">
                        <span className="block text-light-on-surface">
                          {stu.halqaName || 'غير مرتبط بحلقة'}
                        </span>
                        <span className="text-light-on-surface-variant">
                          {stu.track || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-label-md whitespace-nowrap ${
                            stu.transportAssignment && stu.transportAssignment !== 'unassigned'
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-light-surface-container-high text-light-on-surface-variant'
                          }`}
                        >
                          {transportLabel(stu)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add Student Modal — Mosque locked to Admin's Mosque */}
      <ModalShell
        open={addModalOpen}
        onClose={onCloseAddModal}
        title="إضافة طالب جديد للمسجد"
        subtitle={`المسجد: ${mosque.name} (مقيد تلقائياً بمسجدك)`}
        footer={
          <>
            <button
              type="button"
              onClick={onCloseAddModal}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant text-light-on-surface font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleCreateStudent}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              {saving ? 'جارٍ الإضافة...' : 'حفظ وإضافة الطالب'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-label text-label-md mb-1">اسم الطالب الرباعي *</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="مثال: عبد الله محمد الأحمد"
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
              />
            </div>
            <div>
              <label className="block font-label text-label-md mb-1">العمر (إلزامي) *</label>
              <input
                type="number"
                min={4}
                max={80}
                required
                value={newAge}
                onChange={(e) => setNewAge(e.target.value)}
                placeholder="مثال: 13"
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-label text-label-md mb-1">رقم الهوية (10 أرقام) *</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={newNid}
                onChange={(e) => setNewNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10xxxxxxxx"
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
                dir="ltr"
              />
            </div>

            <div className="min-w-0">
              <span className="block font-label text-label-md mb-1">جوال ولي الأمر (إلزامي) *</span>
              <PhoneInput
                value={newParentPhone}
                onChange={setNewParentPhone}
                placeholder="05xxxxxxxx"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <span className="block font-label text-label-md mb-1">جوال الطالب (اختياري)</span>
              <PhoneInput
                value={newStudentPhone}
                onChange={setNewStudentPhone}
                placeholder="05xxxxxxxx (اختياري)"
              />
            </div>

            <div>
              <label className="block font-label text-label-md mb-1">المسار القرآني</label>
              <AppSelect
                value={newTrack}
                onChange={setNewTrack}
                options={TRACK_OPTIONS}
                searchable={false}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block font-label text-label-md">الحلقة (من حلقات مسجدك — إلزامي) *</label>
              <button
                type="button"
                onClick={() => setCreateNewHalqa((prev) => !prev)}
                className="text-label-sm font-label text-light-primary hover:underline"
              >
                {createNewHalqa ? 'اختيار من حلقات المسجد' : '+ إنشاء حلقة جديدة'}
              </button>
            </div>
            {createNewHalqa ? (
              <input
                type="text"
                value={newHalqaName}
                onChange={(e) => setNewHalqaName(e.target.value)}
                placeholder="اكتب اسم الحلقة الجديدة في مسجدك..."
                className="w-full h-11 px-3 rounded-sm border border-light-primary bg-light-surface-container-lowest text-body-md"
              />
            ) : (
              <AppSelect
                value={newHalqaId}
                onChange={setNewHalqaId}
                options={halqaOptions}
                placeholder="اختر الحلقة (إلزامي)..."
                searchable
              />
            )}
          </div>
        </div>
      </ModalShell>

      {/* Student Self-Registration Link Modal */}
      <ModalShell
        open={regModalOpen}
        onClose={() => setRegModalOpen(false)}
        title="رابط التسجيل المباشر للطلاب"
        subtitle={`${mosque.name} — أرسل الرابط للطلاب ليسجلوا بياناتهم ويختاروا حلقتهم ويُضافوا مباشرة`}
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setRegModalOpen(false)}
            className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
          >
            إغلاق
          </button>
        }
      >
        <div className="flex flex-col gap-4">
          {mosqueHalaqat.length === 0 && (
            <div className="p-3.5 rounded-sm bg-warning-container text-on-warning-container text-body-sm flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">warning</span>
              <span>
                لا توجد حلقات مسجلة في {mosque.name} حالياً؛ أضف الحلقات من تبويب «الحلقات» لكي يتمكن الطلاب من اختيار حلقتهم عند فتح الرابط.
              </span>
            </div>
          )}

          {regBusy && !regUrl ? (
            <div className="py-6 text-center text-body-md text-light-on-surface-variant">
              جارٍ تجهيز رابط التسجيل...
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3.5 py-2.5">
                <span className="text-body-sm text-light-on-surface-variant">حالة الرابط:</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                    regRecord?.isActive !== false
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-light-error-container text-light-on-error-container'
                  }`}
                >
                  {regRecord?.isActive !== false ? 'مفعل ويستقبل التسجيلات' : 'متوقف مؤقتاً'}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="font-label text-label-md text-light-on-surface">
                  رابط تسجيل الطلاب الخاص بالمسجد:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={regUrl}
                    dir="ltr"
                    onClick={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyRegLink()}
                    className={`px-4 h-11 rounded-sm font-label text-label-md inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                      regCopied
                        ? 'bg-success text-white'
                        : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {regCopied ? 'check' : 'content_copy'}
                    </span>
                    <span>{regCopied ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {whatsAppInviteUrl && (
                  <a
                    href={whatsAppInviteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[160px] min-h-[42px] px-4 py-2 rounded-sm bg-success-container text-on-success-container font-label text-label-md inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                  >
                    <span className="material-symbols-outlined text-[18px]">share</span>
                    <span>إرسال عبر واتساب</span>
                  </a>
                )}

                <button
                  type="button"
                  disabled={regBusy}
                  onClick={() => void handleToggleRegLink()}
                  className="min-h-[42px] px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-md disabled:opacity-60"
                >
                  {regRecord?.isActive !== false ? 'إيقاف مؤقت' : 'إعادة التفعيل'}
                </button>

                <button
                  type="button"
                  disabled={regBusy}
                  onClick={() => void handleRegenerateRegLink()}
                  className="min-h-[42px] px-3.5 py-2 rounded-sm border border-light-error/35 text-light-error hover:bg-light-error-container/30 font-label text-label-md disabled:opacity-60"
                >
                  تجديد الرابط
                </button>
              </div>

              <p className="text-[12px] text-light-on-surface-variant leading-relaxed">
                عند تسجيل أي طالب عبر هذا الرابط، يُضاف مباشرة لقائمة طلاب مسجدك وحلقته المختارة مع إنشاء حساب ولي الأمر تلقائياً، ويظهر لديك في الجدول لحظياً.
              </p>
            </>
          )}
        </div>
      </ModalShell>
    </div>
  );
};
