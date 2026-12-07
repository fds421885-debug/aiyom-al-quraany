import React, { useMemo } from 'react';
import { MosqueRecord, UserProfile } from '../types';

interface ComplexStaffProps {
  mosques: MosqueRecord[];
  users: UserProfile[];
}

export const ComplexStaff: React.FC<ComplexStaffProps> = ({ mosques, users }) => {
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);

  const eduSupervisors = useMemo(
    () => users.filter((u) => u.role === 'edu_supervisor' || u.role === 'supervisor'),
    [users]
  );
  const adminSupervisors = useMemo(
    () => users.filter((u) => u.role === 'admin_supervisor'),
    [users]
  );
  const eduCoordinators = useMemo(
    () => users.filter((u) => u.role === 'edu_coordinator' || u.role === 'coordinator'),
    [users]
  );
  const adminStaff = useMemo(() => users.filter((u) => u.role === 'admin_staff'), [users]);

  const renderBadge = (status: UserProfile['attendanceStatus']) =>
    status === 'حاضر' ? (
      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md shrink-0">
        حاضر
      </span>
    ) : (
      <span className="px-2.5 py-0.5 rounded-full bg-light-error/10 text-light-error text-label-md shrink-0">
        غائب
      </span>
    );

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {/* Educational Supervisors (All Mosques) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            المشرفون التعليميون
          </h2>
          <span className="text-body-sm text-light-primary">جميع المساجد</span>
        </div>
        <div className="flex flex-col gap-2.5">
          {eduSupervisors.length === 0 ? (
            <p className="text-body-sm text-light-on-surface-variant py-3">
              لا يوجد مشرفون تعليميون مسجلون في المجمع بعد.
            </p>
          ) : (
            eduSupervisors.map((u) => (
              <div
                key={u.id}
                className="p-3 rounded bg-light-surface-container-low flex items-center justify-between gap-2"
              >
                <div>
                  <strong className="block font-medium">{u.name}</strong>
                  <span className="text-body-sm text-light-on-surface-variant">
                    نطاق: جميع مساجد المجمع
                  </span>
                </div>
                {renderBadge(u.attendanceStatus)}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Administrative Supervisors (All Mosques) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            المشرفون الإداريون
          </h2>
          <span className="text-body-sm text-light-primary">جميع المساجد</span>
        </div>
        <div className="flex flex-col gap-2.5">
          {adminSupervisors.length === 0 ? (
            <p className="text-body-sm text-light-on-surface-variant py-3">
              لا يوجد مشرفون إداريون مسجلون في المجمع بعد.
            </p>
          ) : (
            adminSupervisors.map((u) => (
              <div
                key={u.id}
                className="p-3 rounded bg-light-surface-container-low flex items-center justify-between gap-2"
              >
                <div>
                  <strong className="block font-medium">{u.name}</strong>
                  <span className="text-body-sm text-light-on-surface-variant">
                    نطاق: جميع مساجد المجمع
                  </span>
                </div>
                {renderBadge(u.attendanceStatus)}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Educational Coordinators (Per Mosque) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            المنسقون التعليميون
          </h2>
          <span className="text-body-sm text-light-on-surface-variant">مرتبطون بمسجد محدد</span>
        </div>
        <div className="flex flex-col gap-2.5">
          {eduCoordinators.length === 0 ? (
            <p className="text-body-sm text-light-on-surface-variant py-3">
              لا يوجد منسقون تعليميون مسجلون بعد.
            </p>
          ) : (
            eduCoordinators.map((u) => (
              <div
                key={u.id}
                className="p-3 rounded bg-light-surface-container-low flex items-center justify-between gap-2"
              >
                <div>
                  <strong className="block font-medium">{u.name}</strong>
                  <span className="text-body-sm text-light-primary">
                    {(u.mosqueId && mosqueById.get(u.mosqueId)) ||
                      u.halqaName ||
                      'مسجد غير محدد'}
                  </span>
                </div>
                {renderBadge(u.attendanceStatus)}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Operations Admins (Per Mosque) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">الإداريون</h2>
          <span className="text-body-sm text-light-on-surface-variant">مرتبطون بمسجد محدد</span>
        </div>
        <div className="flex flex-col gap-2.5">
          {adminStaff.length === 0 ? (
            <p className="text-body-sm text-light-on-surface-variant py-3">
              لا يوجد إداريون مسجلون بعد.
            </p>
          ) : (
            adminStaff.map((u) => (
              <div
                key={u.id}
                className="p-3 rounded bg-light-surface-container-low flex items-center justify-between gap-2"
              >
                <div>
                  <strong className="block font-medium">{u.name}</strong>
                  <span className="text-body-sm text-light-primary">
                    {(u.mosqueId && mosqueById.get(u.mosqueId)) ||
                      u.halqaName ||
                      'مسجد غير محدد'}
                  </span>
                </div>
                {renderBadge(u.attendanceStatus)}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
