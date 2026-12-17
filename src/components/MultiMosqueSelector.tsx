import React from 'react';
import { HalqaRecord, MosqueRecord } from '../types';
import { AppSelect } from './AppSelect';

export const NEW_HALQA_SENTINEL = '__new_halqa__';

interface MultiMosqueSelectorProps {
  mosques: MosqueRecord[];
  selectedMosqueIds: string[];
  onChangeMosqueIds: (nextIds: string[]) => void;
  isTeacher?: boolean;
  halaqat?: HalqaRecord[];
  teacherHalqaByMosque?: Record<string, string>;
  onChangeTeacherHalqa?: (mosqueId: string, halqaId: string) => void;
  newHalqaNamesByMosque?: Record<string, string>;
  onChangeNewHalqaName?: (mosqueId: string, name: string) => void;
  allowCreateHalqa?: boolean;
  editingTeacherId?: string | null;
  disabled?: boolean;
  label?: string;
  hint?: string;
}

export const MultiMosqueSelector: React.FC<MultiMosqueSelectorProps> = ({
  mosques,
  selectedMosqueIds,
  onChangeMosqueIds,
  isTeacher = false,
  halaqat = [],
  teacherHalqaByMosque = {},
  onChangeTeacherHalqa,
  newHalqaNamesByMosque = {},
  onChangeNewHalqaName,
  allowCreateHalqa = false,
  editingTeacherId,
  disabled = false,
  label = 'المساجد المربوطة *',
  hint = 'يمكنك ربط الحساب بمسجد واحد أو مسجدين أو أكثر — كل مسجد يعمل ببياناته المنفصلة.',
}) => {
  const toggleMosque = (mosqueId: string) => {
    if (disabled) return;
    const exists = selectedMosqueIds.includes(mosqueId);
    if (exists) {
      onChangeMosqueIds(selectedMosqueIds.filter((id) => id !== mosqueId));
    } else {
      onChangeMosqueIds([...selectedMosqueIds, mosqueId]);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <label className="font-label text-label-md text-light-on-surface">{label}</label>
        <span className="text-label-sm text-light-on-surface-variant tabular-nums whitespace-nowrap shrink-0">
          {selectedMosqueIds.length === 0
            ? 'لم يُحدد مسجد بعد'
            : selectedMosqueIds.length === 1
              ? 'مسجد واحد محدد'
              : `${selectedMosqueIds.length} مساجد محددة`}
        </span>
      </div>

      {hint && <p className="text-label-sm text-light-on-surface-variant">{hint}</p>}

      {mosques.length === 0 ? (
        <div className="rounded-sm border border-light-outline-variant bg-light-surface-container-low px-3 py-2.5 text-body-sm text-light-on-surface-variant">
          لا توجد مساجد مسجلة في هذا المجمع بعد.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto p-1 border border-light-outline-variant rounded-sm bg-light-surface-container-low/50">
          {mosques.map((mosque) => {
            const checked = selectedMosqueIds.includes(mosque.id);
            return (
              <button
                key={mosque.id}
                type="button"
                disabled={disabled}
                aria-pressed={checked}
                onClick={() => toggleMosque(mosque.id)}
                className={`w-full text-right px-2.5 py-2 rounded-sm border transition-colors flex items-center gap-2 ${
                  checked
                    ? 'border-light-primary bg-light-primary/10 text-light-on-surface'
                    : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary/50'
                } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
              >
                <span
                  className={`w-4 h-4 rounded-xs border flex items-center justify-center shrink-0 transition-colors ${
                    checked
                      ? 'bg-light-primary border-light-primary text-light-on-primary'
                      : 'border-light-outline bg-light-surface-container-lowest'
                  }`}
                >
                  {checked && <span className="material-symbols-outlined text-[13px]">check</span>}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-body-sm font-label truncate">{mosque.name}</span>
                  {(mosque.location || mosque.mosqueType) && (
                    <span className="block text-label-sm text-light-on-surface-variant truncate">
                      {mosque.mosqueType}
                      {mosque.location ? ` • ${mosque.location}` : ''}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {isTeacher && selectedMosqueIds.length > 0 && (
        <div className="mt-1 flex flex-col gap-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-label-sm text-light-on-surface">
              حلقة المعلم في كل مسجد محدد *
            </span>
            <span className="text-label-sm text-light-on-surface-variant">
              حلقة واحدة لكل مسجد
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {selectedMosqueIds.map((mid) => {
              const mosque = mosques.find((m) => m.id === mid);
              if (!mosque) return null;
              const mosqueHalaqat = halaqat.filter((h) => h.mosqueId === mid);
              const selectedHalqaVal = teacherHalqaByMosque[mid] || '';

              const options = [
                ...mosqueHalaqat.map((h) => {
                  const taken = Boolean(h.teacherId && h.teacherId !== editingTeacherId);
                  return {
                    value: h.id,
                    label: taken ? `${h.name} (مرتبطة بمعلم آخر)` : h.name,
                    badge: !h.teacherId
                      ? { text: 'لا تحتوي على معلم', tone: 'error' as const }
                      : undefined,
                    disabled: taken,
                  };
                }),
                ...(allowCreateHalqa
                  ? [
                      {
                        value: NEW_HALQA_SENTINEL,
                        label: '+ إنشاء حلقة جديدة في هذا المسجد',
                      },
                    ]
                  : []),
              ];

              return (
                <div
                  key={mid}
                  className="p-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low/40 flex flex-col gap-1.5"
                >
                  <div className="flex items-center gap-1.5 text-label-sm font-label text-light-primary">
                    <span className="material-symbols-outlined text-[15px]">mosque</span>
                    <span className="truncate">{mosque.name}</span>
                  </div>
                  <AppSelect
                    value={selectedHalqaVal}
                    onChange={(val) => onChangeTeacherHalqa?.(mid, val)}
                    disabled={disabled}
                    placeholder={
                      mosqueHalaqat.length === 0 && !allowCreateHalqa
                        ? 'لا توجد حلقات في هذا المسجد'
                        : 'اختر حلقة المعلم في هذا المسجد...'
                    }
                    options={options}
                  />
                  {allowCreateHalqa && selectedHalqaVal === NEW_HALQA_SENTINEL && (
                    <input
                      type="text"
                      value={newHalqaNamesByMosque[mid] || ''}
                      onChange={(e) => onChangeNewHalqaName?.(mid, e.target.value)}
                      placeholder={`اسم الحلقة الجديدة في ${mosque.name}...`}
                      disabled={disabled}
                      className="h-9 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 text-body-sm"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
