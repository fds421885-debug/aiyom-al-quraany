import React, { useState } from 'react';
import {
  bulkImportMosques,
  createMosque,
  deleteMosque,
  updateMosque,
} from '../services/platformService';
import { MosqueRecord, MosqueType } from '../types';
import {
  downloadJsonFile,
  parseMosquesJson,
  SECTION_JSON_SCHEMAS,
} from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { MosqueLocationPickerMap } from './GoogleMapsWidgets';

interface ComplexMosquesTabProps {
  complexId: string;
  mosques: MosqueRecord[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const ComplexMosquesTab: React.FC<ComplexMosquesTabProps> = ({
  complexId,
  mosques,
  onRefresh,
  onShowToast,
}) => {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [mosqueType, setMosqueType] = useState<MosqueType | ''>('');
  const [branchName, setBranchName] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<MosqueRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editLoc, setEditLoc] = useState('');
  const [editType, setEditType] = useState<MosqueType | ''>('');
  const [editBranch, setEditBranch] = useState('');
  const [editLat, setEditLat] = useState<number | null>(null);
  const [editLng, setEditLng] = useState<number | null>(null);
  const [editAddress, setEditAddress] = useState('');

  const [deleting, setDeleting] = useState<MosqueRecord | null>(null);
  const [missingPopupFields, setMissingPopupFields] = useState<string[] | null>(null);

  const handleAdd = async () => {
    const missing: string[] = [];
    if (!name.trim()) missing.push('اسم المسجد');
    if (!location.trim()) missing.push('الموقع / الحي');
    if (!mosqueType) missing.push('تصنيف المسجد (رئيسي أم تابع للرئيسي)');
    if (latitude === null || longitude === null) {
      missing.push('تحديد موقع المسجد على خرائط Google (بالبحث أو النقر على الخريطة)');
    }

    if (missing.length > 0) {
      setMissingPopupFields(missing);
      return;
    }

    setBusy(true);
    const res = await createMosque({
      complexId,
      name,
      location,
      mosqueType: mosqueType as MosqueType,
      branchName,
      latitude,
      longitude,
      address: address || location,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setName('');
    setLocation('');
    setMosqueType('');
    setBranchName('');
    setLatitude(null);
    setLongitude(null);
    setAddress('');
    await onRefresh();
    onShowToast({ type: 'success', text: `تمت إضافة «${res.data?.name}» بنجاح.` });
  };

  const openEdit = (m: MosqueRecord) => {
    setEditing(m);
    setEditName(m.name);
    setEditLoc(m.location);
    setEditType(m.mosqueType);
    setEditBranch(m.branchName === '—' ? '' : m.branchName);
    setEditLat(m.latitude ?? null);
    setEditLng(m.longitude ?? null);
    setEditAddress(m.address || '');
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    const missing: string[] = [];
    if (!editName.trim()) missing.push('اسم المسجد');
    if (!editLoc.trim()) missing.push('الموقع / الحي');
    if (!editType) missing.push('تصنيف المسجد (رئيسي أم تابع للرئيسي)');
    if (editLat === null || editLng === null) {
      missing.push('تحديد موقع المسجد على خرائط Google قبل الحفظ');
    }

    if (missing.length > 0) {
      setMissingPopupFields(missing);
      return;
    }

    setBusy(true);
    const res = await updateMosque(editing.id, {
      name: editName,
      location: editLoc,
      mosqueType: editType as MosqueType,
      branchName: editBranch,
      latitude: editLat,
      longitude: editLng,
      address: editAddress || editLoc,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setEditing(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم تعديل بيانات المسجد بنجاح.' });
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    const res = await deleteMosque(deleting.id);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeleting(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف المسجد.' });
  };

  const handleUploadJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const items = parseMosquesJson(parsed);
      if (!items.length) {
        onShowToast({ type: 'error', text: 'الملف لا يحتوي على بيانات مساجد صالحة.' });
        return;
      }
      setBusy(true);
      const res = await bulkImportMosques(complexId, items);
      setBusy(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      await onRefresh();
      onShowToast({ type: 'success', text: `تم استيراد ${res.data} مسجد بنجاح.` });
    } catch {
      onShowToast({ type: 'error', text: 'صيغة ملف JSON غير صالحة.' });
    }
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard?.writeText(SECTION_JSON_SCHEMAS.mosques);
      onShowToast({ type: 'success', text: 'تم نسخ بنية JSON المطلوبة لقسم المساجد.' });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            إضافة مسجد جديد للمجمع
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                downloadJsonFile(
                  'mosques.json',
                  mosques.map((m) => ({
                    name: m.name,
                    location: m.location,
                    type: m.mosqueType,
                    branch: m.branchName,
                    latitude: m.latitude ?? null,
                    longitude: m.longitude ?? null,
                    address: m.address || '',
                  }))
                )
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container text-light-on-surface font-label text-label-md hover:bg-light-surface-container-high"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>تنزيل JSON</span>
            </button>
            <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container text-light-on-surface font-label text-label-md cursor-pointer hover:bg-light-surface-container-high">
              <span className="material-symbols-outlined text-[16px]">upload</span>
              <span>رفع JSON</span>
              <input type="file" accept=".json" onChange={handleUploadJson} className="hidden" />
            </label>
            <button
              type="button"
              onClick={handleCopySchema}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-info-container text-on-info-container font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]">content_copy</span>
              <span>نسخ بنية JSON</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">اسم المسجد</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: جامع أبي بكر"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">الموقع</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="مثال: الرياض — حي النرجس"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">التصنيف *</span>
            <AppSelect
              value={mosqueType}
              onChange={(val) => setMosqueType(val as MosqueType | '')}
              placeholder="— اختر نوع المسجد —"
              options={[
                { value: '', label: '— اختر نوع المسجد —' },
                { value: 'مسجد رئيسي', label: 'مسجد رئيسي' },
                { value: 'تابع للمسجد الرئيسي', label: 'مسجد تابع للمسجد الرئيسي (فرعي)' },
              ]}
            />
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">الفرع / الحي</span>
            <input
              type="text"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="مثال: فرع الشمال"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={handleAdd}
            className="px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
          >
            أضف المسجد
          </button>
        </div>

        <div className="pt-2 border-t border-light-outline-variant flex flex-col gap-1.5">
          <span className="font-label text-label-md text-light-primary">
            تحديد موقع المسجد على خرائط Google (إلزامي عند الإضافة اليدوية)
          </span>
          <MosqueLocationPickerMap
            lat={latitude}
            lng={longitude}
            address={address}
            onSelect={(loc) => {
              setLatitude(loc.lat);
              setLongitude(loc.lng);
              if (loc.address) {
                setAddress(loc.address);
                if (!location.trim()) setLocation(loc.address);
              }
            }}
          />
        </div>
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">اسم المسجد</th>
                <th className="px-4 py-3 font-medium">الموقع</th>
                <th className="px-4 py-3 font-medium">الخريطة</th>
                <th className="px-4 py-3 font-medium">التصنيف</th>
                <th className="px-4 py-3 font-medium">الفرع / الحي</th>
                <th className="px-4 py-3 font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {mosques.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-light-on-surface-variant">
                    لا توجد مساجد مسجلة في هذا المجمع بعد.
                  </td>
                </tr>
              ) : (
                mosques.map((m) => {
                  const hasCoords = m.latitude !== null && m.latitude !== undefined && m.longitude !== null && m.longitude !== undefined;
                  return (
                    <tr key={m.id}>
                      <td className="px-4 py-3 font-medium">{m.name}</td>
                      <td className="px-4 py-3 text-light-on-surface-variant">{m.location}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-label-md ${
                            hasCoords
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[14px]">
                            {hasCoords ? 'location_on' : 'location_off'}
                          </span>
                          <span>{hasCoords ? 'مضبوط' : 'غير محدد'}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-label-md ${
                            m.mosqueType === 'مسجد رئيسي'
                              ? 'bg-info-container text-on-info-container'
                              : 'bg-light-surface-container text-light-on-surface-variant'
                          }`}
                        >
                          {m.mosqueType}
                        </span>
                      </td>
                      <td className="px-4 py-3">{m.branchName}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            className="text-light-primary font-label text-label-md hover:underline"
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(m)}
                            className="text-light-error font-label text-label-md hover:underline"
                          >
                            حذف
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-2xl w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm">تعديل بيانات المسجد</h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">اسم المسجد</span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">الموقع</span>
                <input
                  type="text"
                  value={editLoc}
                  onChange={(e) => setEditLoc(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">التصنيف *</span>
                <AppSelect
                  value={editType}
                  onChange={(val) => setEditType(val as MosqueType | '')}
                  placeholder="— اختر نوع المسجد —"
                  options={[
                    { value: '', label: '— اختر نوع المسجد —' },
                    { value: 'مسجد رئيسي', label: 'مسجد رئيسي' },
                    { value: 'تابع للمسجد الرئيسي', label: 'مسجد تابع للمسجد الرئيسي (فرعي)' },
                  ]}
                />
              </div>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">الفرع / الحي</span>
                <input
                  type="text"
                  value={editBranch}
                  onChange={(e) => setEditBranch(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-primary">
                موقع المسجد على خرائط Google
              </span>
              <MosqueLocationPickerMap
                lat={editLat}
                lng={editLng}
                address={editAddress}
                onSelect={(loc) => {
                  setEditLat(loc.lat);
                  setEditLng(loc.lng);
                  if (loc.address) setEditAddress(loc.address);
                }}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveEdit}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
              >
                حفظ التعديل
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleting}
        description={`هل أنت متأكد من حذف «${deleting?.name || ''}»؟`}
        isBusy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />

      {missingPopupFields && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-light-on-surface/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-error/40 rounded-md max-w-md w-full p-4 sm:p-5 flex flex-col gap-4 shadow-xl max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-light-error-container text-light-on-error-container flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]">error_outline</span>
              </span>
              <div className="min-w-0">
                <h3 className="font-headline text-title-md text-light-on-surface">
                  يرجى إكمال البيانات الناقصة
                </h3>
                <p className="text-body-sm text-light-on-surface-variant mt-1">
                  لإتمام حفظ المسجد بنجاح، يرجى إكمال الحقول التالية:
                </p>
              </div>
            </div>

            <ul className="bg-light-error-container/35 border border-light-error/20 rounded-sm p-3.5 flex flex-col gap-1.5 text-body-sm text-light-on-error-container font-label">
              {missingPopupFields.map((field) => (
                <li key={field} className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] shrink-0">arrow_left</span>
                  <span>{field}</span>
                </li>
              ))}
            </ul>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setMissingPopupFields(null)}
                className="px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                حسناً، سأكمل البيانات
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
