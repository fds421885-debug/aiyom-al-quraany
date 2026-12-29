import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { MosqueRecord, ROLE_TO_LABEL, UserRole } from '../types';

const ROLE_META: Partial<Record<UserRole, { icon: string; shortLabel: string }>> = {
  complex_manager: { icon: 'apartment', shortLabel: 'مدير المجمع' },
  admin_supervisor: { icon: 'admin_panel_settings', shortLabel: 'مشرف إداري' },
  edu_supervisor: { icon: 'supervisor_account', shortLabel: 'مشرف تعليمي' },
  supervisor: { icon: 'supervisor_account', shortLabel: 'مشرف' },
  edu_coordinator: { icon: 'manage_accounts', shortLabel: 'منسق تعليمي' },
  coordinator: { icon: 'manage_accounts', shortLabel: 'منسق' },
  admin_staff: { icon: 'badge', shortLabel: 'إداري' },
  teacher: { icon: 'school', shortLabel: 'معلم' },
  display: { icon: 'tv', shortLabel: 'العارض' },
};

interface MultiRoleBarProps {
  roles: UserRole[];
  activeRole: UserRole;
  onSelectRole: (role: UserRole) => void;
  layoutId?: string;
  compact?: boolean;
}

export const MultiRoleSwitcherBar: React.FC<MultiRoleBarProps> = ({
  roles,
  activeRole,
  onSelectRole,
  layoutId = 'global-active-role-pill',
  compact = false,
}) => {
  const prefersReducedMotion = useReducedMotion();

  if (roles.length <= 1) return null;

  return (
    <div
      dir="rtl"
      className={`sticky top-0 z-40 w-full border-b border-light-outline-variant/80 bg-light-surface-container-lowest/95 backdrop-blur-md shadow-xs ${
        compact ? 'px-2.5 py-1.5' : 'px-3 py-2 sm:px-5'
      }`}
    >
      <div className="max-w-7xl mx-auto flex items-center gap-2 sm:gap-3">
        <div className="hidden sm:flex items-center gap-1.5 text-light-on-surface-variant shrink-0">
          <span className="material-symbols-outlined text-[18px] text-light-primary">
            swap_horiz
          </span>
          <span className="font-label text-label-sm whitespace-nowrap">أدوارك:</span>
        </div>

        <nav
          aria-label="التبديل بين الأدوار"
          className="flex-1 flex items-center gap-1.5 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-0.5 -mb-0.5"
        >
          {roles.map((role) => {
            const isActive = role === activeRole;
            const meta = ROLE_META[role] || {
              icon: 'person',
              shortLabel: ROLE_TO_LABEL[role] || role,
            };

            return (
              <button
                key={role}
                type="button"
                onClick={() => {
                  if (!isActive) onSelectRole(role);
                }}
                aria-pressed={isActive}
                className={`relative snap-start inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[40px] rounded-full font-label text-label-md whitespace-nowrap shrink-0 transition-colors select-none cursor-pointer ${
                  isActive
                    ? 'text-light-on-primary'
                    : 'text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId={layoutId}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 420, damping: 32 }
                    }
                    className="absolute inset-0 rounded-full bg-light-primary shadow-sm"
                  />
                )}
                <span className="relative z-10 material-symbols-outlined text-[18px]">
                  {meta.icon}
                </span>
                <span className="relative z-10">{meta.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};

interface MultiMosqueBarProps {
  mosques: MosqueRecord[];
  activeMosqueId: string;
  onSelectMosque: (mosqueId: string) => void;
  halqaNameByMosqueId?: Record<string, string>;
  roles?: UserRole[];
  activeRole?: UserRole;
  onSelectRole?: (role: UserRole) => void;
  layoutId?: string;
}

export const MultiMosqueSwitcherBar: React.FC<MultiMosqueBarProps> = ({
  mosques,
  activeMosqueId,
  onSelectMosque,
  halqaNameByMosqueId,
  roles,
  activeRole,
  onSelectRole,
  layoutId = 'teacher-active-mosque-pill',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const showMosques = mosques.length > 1;
  const showRoles = Boolean(roles && roles.length > 1 && activeRole && onSelectRole);

  if (!showMosques && !showRoles) return null;

  return (
    <motion.div
      dir="rtl"
      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-2 sm:p-2.5 shadow-xs flex flex-col gap-2"
    >
      {showMosques && (
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1 px-2 text-label-sm font-label text-light-on-surface-variant shrink-0">
            <span className="material-symbols-outlined text-[16px] text-light-primary">mosque</span>
            <span>مساجدك:</span>
          </span>
          <div
            role="tablist"
            aria-label="التبديل بين المساجد"
            className="flex-1 flex items-center gap-1.5 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {mosques.map((mosque) => {
              const isActive = mosque.id === activeMosqueId;
              const halqaLabel = halqaNameByMosqueId?.[mosque.id];

              return (
                <button
                  key={mosque.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    if (!isActive) onSelectMosque(mosque.id);
                  }}
                  className={`relative snap-start inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] rounded-lg whitespace-nowrap shrink-0 transition-colors select-none cursor-pointer ${
                    isActive
                      ? 'text-light-on-primary'
                      : 'bg-light-surface-container-low/70 text-light-on-surface hover:bg-light-surface-container border border-light-outline-variant/60'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId={layoutId}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 420, damping: 32 }
                      }
                      className="absolute inset-0 rounded-lg bg-light-primary shadow-sm"
                    />
                  )}
                  <span className="relative z-10 material-symbols-outlined text-[18px] shrink-0">
                    mosque
                  </span>
                  <span className="relative z-10 flex flex-col items-start text-right leading-tight">
                    <span className="font-label text-label-md">{mosque.name}</span>
                    {halqaLabel && (
                      <span
                        className={`text-[11px] ${
                          isActive ? 'text-light-on-primary/80' : 'text-light-on-surface-variant'
                        }`}
                      >
                        {halqaLabel}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showRoles && roles && activeRole && onSelectRole && (
        <div
          className={`flex items-center gap-2 ${
            showMosques ? 'pt-2 border-t border-light-outline-variant/50' : ''
          }`}
        >
          <span className="hidden sm:inline-flex items-center gap-1 px-2 text-label-sm font-label text-light-on-surface-variant shrink-0">
            <span className="material-symbols-outlined text-[16px] text-light-primary">
              swap_horiz
            </span>
            <span>الأدوار:</span>
          </span>
          <div className="flex-1 flex items-center gap-1.5 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {roles.map((role) => {
              const isActive = role === activeRole;
              const meta = ROLE_META[role] || {
                icon: 'person',
                shortLabel: ROLE_TO_LABEL[role] || role,
              };
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => {
                    if (!isActive) onSelectRole(role);
                  }}
                  aria-pressed={isActive}
                  className={`relative snap-start inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-full font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-on-info-container'
                      : 'text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId={`${layoutId}-role`}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 420, damping: 32 }
                      }
                      className="absolute inset-0 rounded-full bg-info-container border border-light-primary/30"
                    />
                  )}
                  <span className="relative z-10 material-symbols-outlined text-[16px]">
                    {meta.icon}
                  </span>
                  <span className="relative z-10">{meta.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </motion.div>
  );
};
