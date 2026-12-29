import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ExistingAccountMatch } from '../services/platformService';
import { HalqaRecord, MosqueRecord, ROLE_TO_LABEL, UserProfile, UserRole } from '../types';
import {
  getUserEffectiveRoles,
  getUserRoleAssignments,
  isComplexWideRole,
} from '../utils/mosqueHelpers';

interface ExistingAccountLinkModalProps {
  open: boolean;
  match: ExistingAccountMatch | null;
  targetRole: UserRole;
  targetMosqueNames: string[];
  pendingName?: string;
  pendingPhone?: string;
  isBusy?: boolean;
  onCancel: () => void;
  onConfirm: (options: { syncSharedProfile: boolean }) => void;
}

const ROLE_ICON_MAP: Partial<Record<UserRole, string>> = {
  complex_manager: 'apartment',
  admin_supervisor: 'admin_panel_settings',
  edu_supervisor: 'supervisor_account',
  supervisor: 'supervisor_account',
  edu_coordinator: 'manage_accounts',
  coordinator: 'manage_accounts',
  admin_staff: 'badge',
  teacher: 'school',
  display: 'tv',
  student: 'person',
  parent: 'family_restroom',
};

export const ExistingAccountLinkModal: React.FC<ExistingAccountLinkModalProps> = ({
  open,
  match,
  targetRole,
  targetMosqueNames,
  pendingName = '',
  pendingPhone = '',
  isBusy = false,
  onCancel,
  onConfirm,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [syncSharedProfile, setSyncSharedProfile] = useState(false);

  useEffect(() => {
    if (open) {
      setSyncSharedProfile(false);
    }
  }, [open, match?.user.id]);

  const summary = useMemo(() => {
    if (!match) return null;
    const mosqueById = new Map<string, MosqueRecord>(match.mosques.map((m) => [m.id, m]));
    const halqaById = new Map<string, HalqaRecord>(match.halaqat.map((h) => [h.id, h]));
    const assignments = getUserRoleAssignments(match.user, match.halaqat);

    const chips: Array<{ key: string; role: UserRole; label: string; scope: string }> = [];
    const seen = new Set<string>();
    const currentMosqueNamesSet = new Set<string>();

    for (const a of assignments) {
      const mName = a.mosqueId ? mosqueById.get(a.mosqueId)?.name || '' : '';
      const hName = a.halqaId ? halqaById.get(a.halqaId)?.name || '' : '';
      if (mName) currentMosqueNamesSet.add(mName);

      const scope = isComplexWideRole(a.role)
        ? 'جميع مساجد المجمع'
        : [mName, hName].filter(Boolean).join(' • ') || 'المجمع';
      const key = `${a.role}|${scope}`;
      if (seen.has(key)) continue;
      seen.add(key);
      chips.push({
        key,
        role: a.role,
        label: ROLE_TO_LABEL[a.role] || a.role,
        scope,
      });
    }

    const currentMosqueNames = Array.from(currentMosqueNamesSet);
    const trimmedPendingName = pendingName.trim();
    const trimmedPendingPhone = pendingPhone.trim();
    const nameDiffers =
      Boolean(trimmedPendingName) && trimmedPendingName !== (match.user.name || '').trim();
    const phoneDiffers =
      Boolean(trimmedPendingPhone) &&
      trimmedPendingPhone.replace(/\D/g, '') !== (match.user.phone || '').replace(/\D/g, '');

    return {
      chips,
      currentMosqueNames,
      nameDiffers,
      phoneDiffers,
      hasProfileDiff: nameDiffers || phoneDiffers,
    };
  }, [match, pendingName, pendingPhone]);

  const targetRoleLabel = ROLE_TO_LABEL[targetRole] || targetRole;
  const targetMosqueText =
    isComplexWideRole(targetRole) || targetRole === 'display'
      ? 'جميع مساجد المجمع'
      : targetMosqueNames.length > 0
      ? targetMosqueNames.join('، ')
      : 'هذا المسجد';

  return (
    <AnimatePresence>
      {open && match && summary && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="existing-account-link-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
          onClick={onCancel}
          className="fixed inset-0 z-[70] bg-light-on-surface/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
        >
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-light-surface-container-lowest border border-light-outline-variant rounded-t-2xl sm:rounded-lg shadow-xl p-5 sm:p-6 flex flex-col gap-4 max-h-[92dvh] overflow-y-auto"
          >
            {/* Mobile grab indicator */}
            <div className="sm:hidden w-10 h-1 rounded-full bg-light-outline-variant/80 mx-auto -mt-1" />

            {/* Header */}
            <div className="flex items-start gap-3">
              <div
                className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                  match.sameComplex
                    ? 'bg-info-container text-on-info-container'
                    : 'bg-light-error-container text-light-on-error-container'
                }`}
              >
                <span className="material-symbols-outlined text-[24px]">
                  {match.sameComplex ? 'how_to_reg' : 'error_outline'}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="existing-account-link-title"
                  className="font-headline text-headline-sm text-light-on-surface"
                >
                  {match.sameComplex
                    ? 'هذا الحساب مسجل بالفعل'
                    : 'رقم الهوية مسجل في مجمع آخر'}
                </h2>
                <p className="text-body-sm text-light-on-surface-variant mt-1 leading-relaxed">
                  {match.sameComplex ? (
                    summary.currentMosqueNames.length > 0 ? (
                      <>
                        المسجل برقم الهوية هذا موجود بالفعل في{' '}
                        <strong className="text-light-on-surface">
                          {summary.currentMosqueNames.join('، ')}
                        </strong>
                        . هل ترغب كذلك بإضافته إلى{' '}
                        <strong className="text-light-primary">{targetMosqueText}</strong> بدور{' '}
                        <strong className="text-light-primary">{targetRoleLabel}</strong>؟
                      </>
                    ) : (
                      <>
                        هذا الحساب مسجل بالفعل في هذا المجمع. هل ترغب كذلك بإضافته بدور{' '}
                        <strong className="text-light-primary">{targetRoleLabel}</strong> في{' '}
                        <strong className="text-light-primary">{targetMosqueText}</strong>؟
                      </>
                    )
                  ) : (
                    <>
                      رقم الهوية هذا مرتبط بحساب في{' '}
                      <strong className="text-light-on-surface">
                        {match.complexName || 'مجمع قرآني آخر'}
                      </strong>
                      . لا يمكن ربط نفس الحساب بين مجمعين مختلفين.
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={isBusy}
                aria-label="إغلاق"
                className="p-1.5 rounded-full text-light-on-surface-variant hover:bg-light-surface-container transition-colors shrink-0"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Existing single account summary card */}
            <div className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-headline text-title-md text-light-on-surface truncate">
                    {match.user.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-light-on-surface-variant font-mono mt-0.5 tabular-nums">
                    <span dir="ltr">{match.user.nationalId}</span>
                    {match.user.phone && (
                      <span dir="ltr" className="text-light-on-surface">
                        {match.user.phone}
                      </span>
                    )}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-light-primary/10 text-light-primary font-label text-label-sm shrink-0">
                  حساب واحد موحد
                </span>
              </div>

              {summary.chips.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-light-outline-variant/60">
                  {summary.chips.map((chip) => (
                    <span
                      key={chip.key}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface"
                    >
                      <span className="material-symbols-outlined text-[14px] text-light-primary">
                        {ROLE_ICON_MAP[chip.role] || 'person'}
                      </span>
                      <span className="font-label">{chip.label}</span>
                      <span className="text-light-on-surface-variant">• {chip.scope}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {match.sameComplex && (
              <>
                <div className="flex items-start gap-2.5 p-3 rounded-md bg-success-container/60 border border-success/20 text-on-success-container text-body-sm">
                  <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
                    sync
                  </span>
                  <span>
                    لن يتم إنشاء حساب جديد؛ سيُربط بنفس الحساب الموحد، وأي تعديل في الاسم أو الجوال
                    أو الهوية سيظهر تلقائياً في جميع المساجد والأدوار.
                  </span>
                </div>

                {summary.hasProfileDiff && (
                  <div className="flex flex-col gap-2">
                    <span className="font-label text-label-md text-light-on-surface">
                      البيانات المدخلة تختلف عن المسجلة حالياً:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSyncSharedProfile(false)}
                        className={`text-right p-3 rounded-md border transition-all min-h-[56px] ${
                          !syncSharedProfile
                            ? 'border-light-primary bg-light-primary/8 text-light-on-surface ring-1 ring-light-primary/30'
                            : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low'
                        }`}
                      >
                        <div className="font-label text-label-md flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[16px] text-light-primary">
                            {!syncSharedProfile ? 'radio_button_checked' : 'radio_button_unchecked'}
                          </span>
                          <span>إبقاء البيانات الحالية</span>
                        </div>
                        <div className="text-body-sm text-light-on-surface-variant mt-1 truncate">
                          {match.user.name}
                          {match.user.phone ? ` • ${match.user.phone}` : ''}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSyncSharedProfile(true)}
                        className={`text-right p-3 rounded-md border transition-all min-h-[56px] ${
                          syncSharedProfile
                            ? 'border-light-primary bg-light-primary/8 text-light-on-surface ring-1 ring-light-primary/30'
                            : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:bg-light-surface-container-low'
                        }`}
                      >
                        <div className="font-label text-label-md flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[16px] text-light-primary">
                            {syncSharedProfile ? 'radio_button_checked' : 'radio_button_unchecked'}
                          </span>
                          <span>تحديث بياناته بكل المساجد</span>
                        </div>
                        <div className="text-body-sm text-light-on-surface-variant mt-1 truncate">
                          {pendingName.trim() || match.user.name}
                          {pendingPhone.trim() ? ` • ${pendingPhone.trim()}` : ''}
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Actions */}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button
                type="button"
                onClick={onCancel}
                disabled={isBusy}
                className="w-full sm:w-auto px-4 py-2.5 min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low transition-colors"
              >
                {match.sameComplex ? 'لا، إلغاء' : 'حسناً'}
              </button>

              {match.sameComplex && (
                <button
                  type="button"
                  onClick={() => onConfirm({ syncSharedProfile })}
                  disabled={isBusy}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {isBusy ? 'progress_activity' : 'add_link'}
                  </span>
                  <span>{isBusy ? 'جارٍ الربط...' : 'نعم، أضفه بنفس الحساب'}</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface RoleContextBadgesProps {
  user: UserProfile;
  excludeRole?: UserRole | UserRole[];
  halaqat?: HalqaRecord[];
  className?: string;
}

export const RoleContextBadges: React.FC<RoleContextBadgesProps> = ({
  user,
  excludeRole,
  halaqat,
  className = '',
}) => {
  const excluded = new Set(
    Array.isArray(excludeRole) ? excludeRole : excludeRole ? [excludeRole] : []
  );
  const extraRoles = getUserEffectiveRoles(user, halaqat).filter((r) => !excluded.has(r));

  if (extraRoles.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      {extraRoles.map((r) => (
        <span
          key={r}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-info-container/80 text-on-info-container border border-light-primary/20 text-[11px] font-label"
        >
          <span className="material-symbols-outlined text-[12px]">
            {ROLE_ICON_MAP[r] || 'person'}
          </span>
          <span>أيضاً: {ROLE_TO_LABEL[r] || r}</span>
        </span>
      ))}
    </div>
  );
};
