import React, { useEffect, useMemo, useRef } from 'react';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';
import { MotherStructureButton, openMotherStructure } from './MotherStructureButtons';
import { userBelongsToMosque } from '../utils/mosqueHelpers';

interface ComplexMosquesProps {
  complexId: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  addModalOpen: boolean;
  onOpenAddModal: () => void;
  onCloseAddModal: () => void;
  onEnterMosque: (mosque: MosqueRecord) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

/**
 * Mosques of the complex (operational list). Add/edit/disable happen
 * ONLY in القاعدة الأساسية (themed /structure page, exact-tab return);
 * there is no local mosque form any more. Changes arrive live through
 * structure.* sync events merged into this list.
 */
export const ComplexMosques: React.FC<ComplexMosquesProps> = ({
  complexId,
  mosques,
  halaqat,
  users,
  addModalOpen,
  onOpenAddModal,
  onCloseAddModal,
  onEnterMosque,
  onShowToast,
}) => {
  // The header/empty-state «إضافة مسجد» button flips addModalOpen:
  // open the mother structure page instead of a local modal.
  const addHandledRef = useRef(false);
  useEffect(() => {
    if (!addModalOpen) {
      addHandledRef.current = false;
      return;
    }
    if (addHandledRef.current) return;
    addHandledRef.current = true;
    onCloseAddModal();
    void openMotherStructure(
      { operation: 'add-mosque', complexId },
      (text) => onShowToast({ type: 'error', text }),
    );
  }, [addModalOpen, complexId, onCloseAddModal, onShowToast]);

  const mosqueMetrics = useMemo(() => {
    const map = new Map<
      string,
      { halaqat: number; teachers: number; students: number; attendancePct: number }
    >();

    for (const m of mosques) {
      const mHalaqat = halaqat.filter((h) => h.mosqueId === m.id);
      const halqaIds = new Set(mHalaqat.map((h) => h.id));
      const mTeachers = users.filter(
        (u) =>
          u.role === 'teacher' &&
          (userBelongsToMosque(u, m.id, halaqat) || (u.halqaId && halqaIds.has(u.halqaId)))
      );
      const mStudents = users.filter(
        (u) => u.role === 'student' && (u.mosqueId === m.id || (u.halqaId && halqaIds.has(u.halqaId)))
      );
      const present = mStudents.filter((s) => s.attendanceStatus === 'حاضر').length;
      const pct = mStudents.length > 0 ? Math.round((present / mStudents.length) * 100) : 0;

      map.set(m.id, {
        halaqat: mHalaqat.length,
        teachers: mTeachers.length,
        students: mStudents.length,
        attendancePct: pct,
      });
    }
    return map;
  }, [mosques, halaqat, users]);

  return (
    <div className="flex flex-col gap-6">
      {mosques.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-info-container text-on-info-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[26px]">mosque</span>
          </div>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد مساجد تابعة لهذا المجمع حتى الآن
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            أضف المسجد الرئيسي والمساجد التابعة له لإدارة حلقاتها ومعلميها وطلابها وإحصائياتها.
          </p>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="mt-2 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>إضافة مسجد للمجمع</span>
          </button>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {mosques.map((m) => {
            const stats = mosqueMetrics.get(m.id) || {
              halaqat: 0,
              teachers: 0,
              students: 0,
              attendancePct: 0,
            };
            return (
              <article
                key={m.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col justify-between gap-4 hover:border-light-primary transition-colors duration-state-change"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-headline text-title-md text-light-on-surface truncate">
                      {m.name}
                    </h2>
                    <span className="text-body-sm text-light-on-surface-variant block mt-0.5">
                      {m.location} • {m.mosqueType}
                    </span>
                  </div>
                  <LiveUpdatePulse as="span" watch={stats.attendancePct} className="inline-block rounded-full shrink-0">
                    <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums inline-flex items-center gap-1">
                      <span>حضور</span>
                      <LiveAnimatedNumber value={stats.attendancePct} suffix="%" />
                    </span>
                  </LiveUpdatePulse>
                </div>

                <div className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded bg-light-surface-container-low text-center">
                  <div>
                    <strong className="block font-headline text-title-md tabular-nums">
                      <LiveAnimatedNumber value={stats.halaqat} />
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">حلقات</span>
                  </div>
                  <div>
                    <strong className="block font-headline text-title-md tabular-nums">
                      <LiveAnimatedNumber value={stats.teachers} />
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">معلمين</span>
                  </div>
                  <div>
                    <strong className="block font-headline text-title-md tabular-nums text-light-primary">
                      <LiveAnimatedNumber value={stats.students} />
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">طالباً</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onEnterMosque(m)}
                    className="px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors duration-state-change"
                  >
                    دخول للمسجد
                  </button>
                  <div className="flex flex-wrap gap-3">
                    <MotherStructureButton
                      operation="edit-mosque"
                      complexId={complexId}
                      mosqueId={m.motherMosqueId || m.id}
                      mosqueName={m.name}
                      onError={(text) => onShowToast({ type: 'error', text })}
                    />
                    <MotherStructureButton
                      operation="disable-mosque"
                      complexId={complexId}
                      mosqueId={m.motherMosqueId || m.id}
                      mosqueName={m.name}
                      onError={(text) => onShowToast({ type: 'error', text })}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

    </div>
  );
};
