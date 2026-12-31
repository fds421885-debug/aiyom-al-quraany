import React, { useEffect, useMemo, useState } from 'react';
import {
  allowedRegistrationRoles,
  fetchScopedRegistrationUrl,
  findMotherPersonId,
  getMotherSyncConfig,
  motherOpenRegisterUrl,
  motherPersonUrls,
  motherRegisterUrl,
  scopedRegisterUrl,
  type FixedRoleInviteScope,
  type MotherInviteCreator,
  type RegistrationFixedRole,
} from '../lib/motherSync';
import { MOTHER_CREATOR_STORAGE_KEY } from '../hooks/useMotherSync';

/**
 * «القاعدة الأساسية» person buttons — the ONLY way people are registered /
 * identity-edited / disabled from Yawm.
 *
 *  - RegistrationLinksPanel («روابط التسجيل»): direct per-role links
 *    (رابط الطلاب/المعلمين/…) limited to the roles the logged-in user may
 *    add; each requests a fixed-role invite (fixed_role + complex/mosque/
 *    circle scope, capped server-side) and copies/opens it. Fallback is
 *    the generic register link with a notice via onCopied(false)/onNotice.
 *  - Create («تسجيل طالب»/«إضافة حساب»): same scoped invite, optionally
 *    fixed to one role; opens the register page (no role choice there
 *    when fixed).
 *  - Edit/disable: DIRECT link to that person's account only.
 * Creator identity comes from the session snapshot App stores after login
 * (name/phone/role/complex/mosque); scope props override complex/mosque.
 */

export interface MotherScopeProps {
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  circleId?: string | null;
  circleName?: string | null;
}

interface MotherLinkButtonsProps extends MotherScopeProps {
  personId?: string | null;
  nationalId?: string | null;
  phone?: string | null;
  personName?: string | null;
  baseUrl?: string;
  hideCreate?: boolean;
  createLabel?: string;
  editLabel?: string;
  disableLabel?: string;
  showPersonActions?: boolean;
  /** Fix the create link to this single role (no choice on register). */
  fixedRole?: RegistrationFixedRole | null;
  className?: string;
}

const baseBtn =
  'inline-flex min-h-[40px] max-w-full max-sm:flex-1 items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-sm font-label text-label-md leading-snug text-center transition-colors touch-manipulation';
const primaryBtn = `${baseBtn} bg-light-primary text-light-on-primary hover:bg-light-primary-container`;
const ghostBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low`;
const dangerBtn = `${baseBtn} border border-light-error/40 text-light-error hover:bg-light-error/10`;
const disabledBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface-variant cursor-not-allowed opacity-60`;

/** «بانتظار الاعتماد» only — active people carry no source badge. */
export const MotherStatusBadge: React.FC<{
  motherStatus?: 'pending' | 'active' | 'disabled' | null;
  fromMother?: boolean;
  className?: string;
}> = ({ motherStatus, className = '' }) => {
  if (motherStatus !== 'pending') return null;
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full bg-warning-container px-2 py-0.5 text-label-sm font-label text-on-warning-container ${className}`}>
      بانتظار الاعتماد
    </span>
  );
};

function readCreator(scope: MotherScopeProps): MotherInviteCreator {
  let stored: MotherInviteCreator = {};
  try {
    const raw = window.sessionStorage.getItem(MOTHER_CREATOR_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw) as MotherInviteCreator;
  } catch {
    stored = {};
  }
  return {
    ...stored,
    complexId: scope.complexId ?? stored.complexId,
    complexName: scope.complexName ?? stored.complexName,
    mosqueId: scope.mosqueId ?? stored.mosqueId,
    mosqueName: scope.mosqueName ?? stored.mosqueName,
  };
}

function inviteScopeOf(
  scope: MotherScopeProps,
  fixedRole?: RegistrationFixedRole | null,
): FixedRoleInviteScope {
  return {
    fixedRole: fixedRole ?? null,
    scopeComplexId: scope.complexId ?? null,
    scopeComplexName: scope.complexName ?? null,
    scopeMosqueId: scope.mosqueId ?? null,
    scopeMosqueName: scope.mosqueName ?? null,
    // Circle scope applies to students/teachers.
    scopeCircleId:
      !fixedRole || fixedRole === 'student' || fixedRole === 'teacher'
        ? scope.circleId ?? null
        : null,
    scopeCircleName:
      !fixedRole || fixedRole === 'student' || fixedRole === 'teacher'
        ? scope.circleName ?? null
        : null,
  };
}

// Scoped links are cached per creator+role+scope for the session (10 minutes).
const inviteCache = new Map<string, { url: string; at: number }>();

export async function getScopedInviteUrl(
  scope: MotherScopeProps,
  fixedRole?: RegistrationFixedRole | null,
): Promise<string | null> {
  const creator = readCreator(scope);
  const invite = inviteScopeOf(scope, fixedRole);
  const key = JSON.stringify({ creator, invite });
  const cached = inviteCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.url;
  const url = await fetchScopedRegistrationUrl(creator, { invite });
  if (url) inviteCache.set(key, { url, at: Date.now() });
  return url;
}

export const MotherLinkButtons: React.FC<MotherLinkButtonsProps> = ({
  personId = null,
  nationalId = null,
  phone = null,
  personName = null,
  baseUrl,
  hideCreate = false,
  createLabel = 'تسجيل طالب',
  editLabel = 'تعديل',
  disableLabel = 'تعطيل',
  showPersonActions = false,
  fixedRole = null,
  className = '',
  complexId,
  complexName,
  mosqueId,
  mosqueName,
  circleId,
  circleName,
}) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const configured = Boolean(base);
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
  const [, setResolveTick] = useState(0);
  useEffect(() => {
    if (personId) return;
    const bump = () => setResolveTick((t) => t + 1);
    const timers = [setTimeout(bump, 2500), setTimeout(bump, 7000)];
    window.addEventListener('storage', bump);
    window.addEventListener('mother-sync-updated', bump);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('storage', bump);
      window.removeEventListener('mother-sync-updated', bump);
    };
  }, [personId, nationalId, phone, personName]);
  const resolvedId =
    personId || findMotherPersonId({ nationalId, phone, name: personName });
  const urls = motherPersonUrls(base, resolvedId, currentUrl);
  const showActions =
    showPersonActions || Boolean(resolvedId) || Boolean(nationalId || phone || personName);
  const who = personName ? `«${personName}»` : 'هذا الشخص';
  const editTitle = resolvedId
    ? `تعديل بيانات ${who} في القاعدة الأساسية`
    : `${who} غير مُزامَن بعد — سيفتح صفحة الأشخاص في القاعدة الأساسية`;
  const disableTitle = resolvedId
    ? `تعطيل ${who} في القاعدة الأساسية`
    : `${who} غير مُزامَن بعد — سيفتح صفحة الأشخاص في القاعدة الأساسية`;

  const openRegister = async () => {
    // Open synchronously so popup blockers allow it, then navigate.
    const win = window.open('', '_blank');
    let target = motherRegisterUrl(base, currentUrl);
    try {
      const invite = await getScopedInviteUrl(
        { complexId, complexName, mosqueId, mosqueName, circleId, circleName },
        fixedRole,
      );
      if (invite) target = scopedRegisterUrl(invite, base, currentUrl);
    } catch {
      // Scoped invite unavailable: generic open register link (fallback).
    }
    if (win) {
      win.opener = null;
      win.location.href = target;
    } else {
      window.open(target, '_blank', 'noopener,noreferrer');
    }
  };

  const link = (href: string, label: string, cls: string, icon?: string, title?: string) =>
    configured ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls} title={title}>
        {icon && <span className="material-symbols-outlined text-[18px] shrink-0">{icon}</span>}
        <span className="min-w-0">{label}</span>
      </a>
    ) : (
      <span className={disabledBtn} title="لم يُضبط رابط القاعدة الأساسية بعد">
        {icon && <span className="material-symbols-outlined text-[18px] shrink-0">{icon}</span>}
        <span className="min-w-0">{label}</span>
      </span>
    );

  return (
    <span
      className={`flex max-w-full min-w-0 flex-wrap items-center gap-2 max-sm:flex-1 ${className}`}
      dir="rtl"
    >
      {!hideCreate &&
        (configured ? (
          <button type="button" onClick={() => void openRegister()} className={primaryBtn}>
            <span className="material-symbols-outlined text-[18px] shrink-0">person_add</span>
            <span className="min-w-0">{createLabel}</span>
          </button>
        ) : (
          link('', createLabel, primaryBtn, 'person_add')
        ))}
      {showActions && link(urls.edit, editLabel, ghostBtn, undefined, editTitle)}
      {showActions && link(urls.disable, disableLabel, dangerBtn, undefined, disableTitle)}
    </span>
  );
};

/**
 * «رابط التسجيل»: copies the logged-in user's SCOPED registration link;
 * falls back to the generic open link with onCopied(false) so the caller
 * can show a notice.
 */
export const MotherRegistrationLinkButton: React.FC<
  MotherScopeProps & {
    baseUrl?: string;
    label?: string;
    className?: string;
    fixedRole?: RegistrationFixedRole | null;
    onCopied?: (scoped: boolean) => void;
    onError?: () => void;
  }
> = ({ baseUrl, label = 'رابط التسجيل', className = '', fixedRole = null, onCopied, onError, complexId, complexName, mosqueId, mosqueName, circleId, circleName }) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    if (!base || busy) {
      if (!base) onError?.();
      return;
    }
    setBusy(true);
    let scoped = false;
    let url = motherOpenRegisterUrl(base);
    try {
      const invite = await getScopedInviteUrl(
        { complexId, complexName, mosqueId, mosqueName, circleId, circleName },
        fixedRole,
      );
      if (invite) {
        url = invite;
        scoped = true;
      }
    } catch {
      scoped = false;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onCopied?.(scoped);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onError?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      disabled={!base || busy}
      title={base ? 'نسخ رابط التسجيل' : 'لم يُضبط رابط القاعدة الأساسية بعد'}
      className={`${ghostBtn} ${!base || busy ? 'opacity-60 cursor-not-allowed' : ''} ${className}`}
    >
      <span className="material-symbols-outlined text-[18px] shrink-0">{copied ? 'check' : 'link'}</span>
      <span className="min-w-0">{copied ? 'تم النسخ' : label}</span>
    </button>
  );
};

/* ------------------------------------------------------------------ */
/* «روابط التسجيل» — direct per-role links panel                       */
/* ------------------------------------------------------------------ */

export interface RegistrationScopeOption {
  id: string;
  name: string;
  complexId?: string | null;
  mosqueId?: string | null;
}

export interface RegistrationLinksPanelProps extends MotherScopeProps {
  baseUrl?: string;
  /** Local lists for scope picking (platform/complex manager). */
  complexes?: RegistrationScopeOption[];
  mosques?: RegistrationScopeOption[];
  circles?: RegistrationScopeOption[];
  /** Restrict to these roles (still intersected with the creator's caps). */
  roles?: RegistrationFixedRole[];
  /** Called with the picked complex (e.g. to lazy-load its mosques). */
  onComplexChange?: (complexId: string) => void;
  onCopied?: (scoped: boolean, linkLabel: string) => void;
  onNotice?: (text: string) => void;
  onError?: () => void;
  className?: string;
}

const selectCls =
  'min-h-[40px] w-full min-w-0 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-label text-label-md text-light-on-surface focus:border-light-primary focus:outline-none';

/**
 * Direct registration links, one per role the current user may add.
 * Scope selectors (complex/mosque/circle) appear only when a list is
 * given and the scope is not locked by props; the picked scope applies
 * to every link. Copy/open request a fixed-role invite from
 * القاعدة الأساسية; failure falls back to the generic link + notice.
 */
export const RegistrationLinksPanel: React.FC<RegistrationLinksPanelProps> = ({
  baseUrl,
  complexes,
  mosques,
  circles,
  roles,
  onComplexChange,
  onCopied,
  onNotice,
  onError,
  className = '',
  complexId: lockedComplexId,
  complexName: lockedComplexName,
  mosqueId: lockedMosqueId,
  mosqueName: lockedMosqueName,
  circleId: lockedCircleId,
  circleName: lockedCircleName,
}) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const creatorRole = useMemo(() => {
    try {
      const raw = window.sessionStorage.getItem(MOTHER_CREATOR_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as MotherInviteCreator).role ?? null : null;
    } catch {
      return null;
    }
  }, []);
  const options = useMemo(() => {
    const allowed = allowedRegistrationRoles(creatorRole);
    return roles ? allowed.filter((o) => roles.includes(o.fixedRole)) : allowed;
  }, [creatorRole, roles]);

  const [pickedComplexId, setPickedComplexId] = useState('');
  const [pickedMosqueId, setPickedMosqueId] = useState('');
  const [pickedCircleId, setPickedCircleId] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedRole, setCopiedRole] = useState<string | null>(null);

  const complexId = lockedComplexId ?? (pickedComplexId || null);
  const complexName =
    lockedComplexName ?? complexes?.find((c) => c.id === pickedComplexId)?.name ?? null;
  const mosqueOptions = useMemo(
    () =>
      (mosques ?? []).filter(
        (m) => !complexId || !m.complexId || m.complexId === complexId,
      ),
    [mosques, complexId],
  );
  const mosqueId = lockedMosqueId ?? (pickedMosqueId || null);
  const mosqueName =
    lockedMosqueName ?? mosqueOptions.find((m) => m.id === pickedMosqueId)?.name ?? null;
  const circleOptions = useMemo(
    () =>
      (circles ?? []).filter(
        (c) =>
          (!mosqueId || !c.mosqueId || c.mosqueId === mosqueId) &&
          (!complexId || !c.complexId || c.complexId === complexId),
      ),
    [circles, mosqueId, complexId],
  );
  const circleId = lockedCircleId ?? (pickedCircleId || null);
  const circleName =
    lockedCircleName ?? circleOptions.find((c) => c.id === pickedCircleId)?.name ?? null;
  const showCircle = options.some(
    (o) => o.fixedRole === 'student' || o.fixedRole === 'teacher',
  );

  if (!options.length) return null;

  const scope: MotherScopeProps = {
    complexId,
    complexName,
    mosqueId,
    mosqueName,
    circleId,
    circleName,
  };

  const resolveUrl = async (
    fixedRole: RegistrationFixedRole,
    linkLabel: string,
    notify = true,
  ): Promise<{ url: string; scoped: boolean }> => {
    try {
      const invite = await getScopedInviteUrl(scope, fixedRole);
      if (invite) return { url: invite, scoped: true };
    } catch {
      // fall through to the generic link + notice
    }
    if (notify) onNotice?.(`تعذر إنشاء «${linkLabel}» المباشر، استُخدم رابط التسجيل العام.`);
    return { url: motherOpenRegisterUrl(base), scoped: false };
  };

  const copyLink = async (fixedRole: RegistrationFixedRole, linkLabel: string) => {
    if (!base || busyKey) {
      if (!base) onError?.();
      return;
    }
    setBusyKey(`copy:${fixedRole}`);
    try {
      const { url, scoped } = await resolveUrl(fixedRole, linkLabel, false);
      await navigator.clipboard.writeText(url);
      setCopiedRole(fixedRole);
      onCopied?.(scoped, linkLabel);
      setTimeout(() => setCopiedRole(null), 2000);
    } catch {
      onError?.();
    } finally {
      setBusyKey(null);
    }
  };

  const openLink = async (fixedRole: RegistrationFixedRole, linkLabel: string) => {
    if (!base || busyKey) {
      if (!base) onError?.();
      return;
    }
    const win = window.open('', '_blank');
    setBusyKey(`open:${fixedRole}`);
    try {
      const { url } = await resolveUrl(fixedRole, linkLabel);
      const target = scopedRegisterUrl(url, base, window.location.href);
      if (win) {
        win.opener = null;
        win.location.href = target;
      } else {
        window.open(target, '_blank', 'noopener,noreferrer');
      }
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      dir="rtl"
      className={`flex flex-col gap-3 rounded-md border border-light-outline-variant bg-light-surface-container-lowest/95 p-4 sm:p-5 ${className}`}
    >
      <h2 className="font-headline text-headline-sm text-light-on-surface">روابط التسجيل</h2>

      {((complexes?.length && !lockedComplexId) ||
        (mosqueOptions.length && !lockedMosqueId) ||
        (showCircle && circleOptions.length && !lockedCircleId)) && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {complexes?.length && !lockedComplexId ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">المجمع</span>
              <select
                className={selectCls}
                value={pickedComplexId}
                onChange={(e) => {
                  setPickedComplexId(e.target.value);
                  setPickedMosqueId('');
                  setPickedCircleId('');
                  onComplexChange?.(e.target.value);
                }}
              >
                <option value="">بدون مجمع محدد</option>
                {complexes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          {mosqueOptions.length && !lockedMosqueId ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">المسجد</span>
              <select
                className={selectCls}
                value={pickedMosqueId}
                onChange={(e) => {
                  setPickedMosqueId(e.target.value);
                  setPickedCircleId('');
                }}
              >
                <option value="">بدون مسجد محدد</option>
                {mosqueOptions.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          {showCircle && circleOptions.length && !lockedCircleId ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">الحلقة (للطالب/المعلم)</span>
              <select
                className={selectCls}
                value={pickedCircleId}
                onChange={(e) => setPickedCircleId(e.target.value)}
              >
                <option value="">بدون حلقة محددة</option>
                {circleOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      )}

      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {options.map((option) => (
          <li
            key={option.fixedRole}
            className="flex min-w-0 flex-wrap items-center gap-2 rounded-sm border border-light-outline-variant/70 px-3 py-2"
          >
            <span className="min-w-0 flex-1 basis-[140px] font-label text-label-md text-light-on-surface">
              {option.linkLabel}
            </span>
            <button
              type="button"
              disabled={!base || Boolean(busyKey)}
              onClick={() => void copyLink(option.fixedRole, option.linkLabel)}
              className={`${ghostBtn} max-sm:flex-none ${!base || busyKey ? 'opacity-60 cursor-not-allowed' : ''}`}
              title={base ? `نسخ ${option.linkLabel}` : 'لم يُضبط رابط القاعدة الأساسية بعد'}
            >
              <span className="material-symbols-outlined text-[18px] shrink-0">
                {copiedRole === option.fixedRole ? 'check' : 'link'}
              </span>
              <span>{copiedRole === option.fixedRole ? 'تم النسخ' : 'نسخ'}</span>
            </button>
            <button
              type="button"
              disabled={!base || Boolean(busyKey)}
              onClick={() => void openLink(option.fixedRole, option.linkLabel)}
              className={`${primaryBtn} max-sm:flex-none ${!base || busyKey ? 'opacity-60 cursor-not-allowed' : ''}`}
              title={base ? `فتح ${option.linkLabel}` : 'لم يُضبط رابط القاعدة الأساسية بعد'}
            >
              <span className="material-symbols-outlined text-[18px] shrink-0">open_in_new</span>
              <span>فتح</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default MotherLinkButtons;
