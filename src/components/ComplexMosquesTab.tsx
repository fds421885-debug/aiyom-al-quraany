import React from 'react';
import { MosqueRecord } from '../types';
import { downloadJsonFile } from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { MotherStructureButton } from './MotherStructureButtons';

interface ComplexMosquesTabProps {
  complexId: string;
  complexName?: string;
  mosques: MosqueRecord[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

/**
 * Mosques tab (operational list). Add/edit/disable happen ONLY in
 * القاعدة الأساسية (themed /structure page, exact-tab return); there
 * is no local mosque form or JSON mosque import any more. Changes
 * arrive live through structure.* sync events merged into this list.
 */
export const ComplexMosquesTab: React.FC<ComplexMosquesTabProps> = ({
  complexId,
  complexName = 'المجمع',
  mosques,
  onShowToast,
}) => {
  return (
    <div className="flex flex-col gap-6">
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            مساجد المجمع
          </h2>
          <div className="flex flex-wrap gap-2">
            <MotherStructureButton
              operation="add-mosque"
              complexId={complexId}
              complexName={complexName}
              label="إضافة مسجد جديد للمجمع"
              onError={(text) => onShowToast({ type: 'error', text })}
            />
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
              className="inline-flex min-h-[40px] items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container text-light-on-surface font-label text-label-md hover:bg-light-surface-container-high"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>تنزيل JSON</span>
            </button>
          </div>
        </div>
        <p className="text-body-sm text-light-on-surface-variant">
          إضافة المساجد وتعديلها وتعطيلها تتم في القاعدة الأساسية، وتظهر هنا مباشرة بعد الحفظ هناك.
        </p>
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">اسم المسجد</th>
                <th className="px-4 py-3 font-medium">الموقع</th>
                <th className="px-4 py-3 font-medium">التصنيف</th>
                <th className="px-4 py-3 font-medium">الفرع / الحي</th>
                <th className="px-4 py-3 font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {mosques.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-light-on-surface-variant">
                    لا توجد مساجد مسجلة في هذا المجمع بعد.
                  </td>
                </tr>
              ) : (
                mosques.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3 font-medium">{m.name}</td>
                      <td className="px-4 py-3 text-light-on-surface-variant">
                        <span className="block">{m.location}</span>
                        {typeof m.latitude === 'number' && typeof m.longitude === 'number' ? (
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${m.latitude},${m.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-label text-light-primary hover:underline mt-0.5"
                          >
                            <span className="material-symbols-outlined text-[13px]">location_on</span>
                            <span>عرض الموقع على الخريطة</span>
                          </a>
                        ) : (
                          <span className="text-[11px] text-light-on-surface-variant/70 block mt-0.5">
                            غير محدد على الخريطة
                          </span>
                        )}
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
                        <div className="flex flex-wrap items-center gap-3">
                          <MotherStructureButton
                            operation="edit-mosque"
                            complexId={complexId}
                            complexName={complexName}
                            mosqueId={m.motherMosqueId || m.id}
                            mosqueName={m.name}
                            onError={(text) => onShowToast({ type: 'error', text })}
                          />
                          <MotherStructureButton
                            operation="disable-mosque"
                            complexId={complexId}
                            complexName={complexName}
                            mosqueId={m.motherMosqueId || m.id}
                            mosqueName={m.name}
                            onError={(text) => onShowToast({ type: 'error', text })}
                          />
                        </div>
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
