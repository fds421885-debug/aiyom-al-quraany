import React, { useEffect, useMemo, useState } from 'react';
import {
  allowedRegistrationRoles,
  fetchPersonActionUrl,
  fetchScopedRegistrationUrl,
  findMotherPersonId,
  getMotherSyncConfig,
  registrationScopeFields,
  scopedRegisterUrl,
  validateRegistrationScope,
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
 *    (رابط الطلاب/المعلمين/… — exactly eight roles) limited to the roles
 *    the logged-in user may add; each requests a fixed-role invite
 *    (fixed_role + complex/mosque/circle scope, capped server-side) and
 *    copies/opens it.
 *  - Create («تسجيل طالب»/«إضافة حساب»): same scoped invite, optionally
 *    fixed to one role; opens the register page (no role choice there
 *    when fixed).
 *  - NO silent generic fallback: if scoped invite creation fails, the
 *    REAL error is shown (inline alert + onError/onNotice) and nothing
 *    is copied or opened — never the generic register page.
 *  - Edit/disable: request a SIGNED token URL from القاعدة الأساسية
 *    (POST person-action) and open it directly — no mother login. If
 *    token creation fails the REAL error is shown and nothing opens
 *    (never the login page silently); a person who is not in
 *    القاعدة الأساسية gets a clear message saying so.
 * Creator identity comes from the session snapshot App stores after login
 * (name/mobile/nationalId/role/complex/mosque/circle — sent in full for
 * every account type); scope props only fill fields the creator lacks.
 * returnUrl is always the full current URL incl. ?tab=… state, and
 * registration links open the mother /register directly with no
 * creator-attribution text (never shown).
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
  /** Real invite-creation error (also shown inline); no generic fallback. */
  onError?: (message: string) => void;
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
  // The creator's OWN identity wins; the screen scope only fills gaps
  // (e.g. an admin whose snapshot has no mosque name / circle yet), so
  // القاعدة الأساسية can auto-link the creator for every account type.
  return {
    ...stored,
    mobile: stored.mobile ?? stored.phone ?? null,
    complexId: stored.complexId ?? scope.complexId ?? null,
    complexName: stored.complexName ?? scope.complexName ?? null,
    mosqueId: stored.mosqueId ?? scope.mosqueId ?? null,
    mosqueName: stored.mosqueName ?? scope.mosqueName ?? null,
    circleId: stored.circleId ?? scope.circleId ?? null,
    circleName: stored.circleName ?? scope.circleName ?? null,
  };
}

function inviteScopeOf(
  scope: MotherScopeProps,
  fixedRole?: RegistrationFixedRole | null,
): FixedRoleInviteScope {
  return {
    fixedRole: fixedRole ?? null,
    scopeComplexId:
      !fixedRole || registrationScopeFields(fixedRole).includes('complex')
        ? scope.complexId ?? null
        : null,
    scopeComplexName:
      !fixedRole || registrationScopeFields(fixedRole).includes('complex')
        ? scope.complexName ?? null
        : null,
    scopeMosqueId:
      !fixedRole || registrationScopeFields(fixedRole).includes('mosque')
        ? scope.mosqueId ?? null
        : null,
    scopeMosqueName:
      !fixedRole || registrationScopeFields(fixedRole).includes('mosque')
        ? scope.mosqueName ?? null
        : null,
    // Smart scope per target role (admin: no circle; parent: mosque only;
    // complex manager: complex only; platform manager: no scope…).
    scopeCircleId:
      !fixedRole || registrationScopeFields(fixedRole).includes('circle')
        ? scope.circleId ?? null
        : null,
    scopeCircleName:
      !fixedRole || registrationScopeFields(fixedRole).includes('circle')
        ? scope.circleName ?? null
        : null,
  };
}

// Scoped links are cached per creator+role+scope for the session (10 minutes).
const inviteCache = new Map<string, { url: string; at: number }>();

/** Throws the real error on failure — callers must show it, never fall back. */
export async function getScopedInviteUrl(
  scope: MotherScopeProps,
  fixedRole?: RegistrationFixedRole | null,
): Promise<string> {
  const creator = readCreator(scope);
  // Exact return screen + direct mother /register (no intermediate page,
  // no attribution): normalize whatever invite URL comes back.
  const returnUrl = typeof window !== 'undefined' ? window.location.href : '';
  const invite = { ...inviteScopeOf(scope, fixedRole), returnUrl };
  const key = JSON.stringify({ creator, invite });
  const cached = inviteCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.url;
  const raw = await fetchScopedRegistrationUrl(creator, { invite });
  const url = scopedRegisterUrl(raw, getMotherSyncConfig().baseUrl, returnUrl);
  inviteCache.set(key, { url, at: Date.now() });
  return url;
}

const errorText = (e: unknown): string =>
  e instanceof Error && e.message
    ? e.message
    : 'تعذّر إنشاء رابط التسجيل من القاعدة الأساسية.';

const ErrorAlert: React.FC<{ text: string | null }> = ({ text }) =>
  text ? (
    <span
      role="alert"
      className="block w-full rounded-sm border border-light-error/40 bg-light-error/10 px-3 py-2 text-body-sm text-light-error"
    >
      {text}
    </span>
  ) : null;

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
  onError,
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
  const showActions =
    showPersonActions || Boolean(resolvedId) || Boolean(nationalId || phone || personName);
  const who = personName ? `«${personName}»` : 'هذا الشخص';
  const editTitle = `تعديل بيانات ${who} في القاعدة الأساسية`;
  const disableTitle = `تعطيل ${who} في القاعدة الأساسية`;
  const [actionBusy, setActionBusy] = useState<'edit' | 'disable' | null>(null);

  const [inviteError, setInviteError] = useState<string | null>(null);
  const openRegister = async () => {
    // Open synchronously so popup blockers allow it, then navigate ONLY
    // to the scoped invite. On failure: close the blank tab and show
    // the real error — the generic register page is never opened.
    const win = window.open('', '_blank');
    setInviteError(null);
    try {
      const invite = await getScopedInviteUrl(
        { complexId, complexName, mosqueId, mosqueName, circleId, circleName },
        fixedRole,
      );
      const target = scopedRegisterUrl(invite, base, currentUrl);
      if (win) {
        win.opener = null;
        win.location.href = target;
      } else {
        window.open(target, '_blank', 'noopener,noreferrer');
      }
    } catch (e) {
      win?.close();
      const message = errorText(e);
      setInviteError(message);
      onError?.(message);
    }
  };

  const openPersonAction = async (forAction: 'edit' | 'disable') => {
    if (actionBusy) return;
    // Open synchronously so popup blockers allow it, then navigate ONLY
    // to the signed URL. On failure: close the blank tab and show the
    // real error — the mother login page is never opened silently.
    const win = window.open('', '_blank');
    setActionBusy(forAction);
    setInviteError(null);
    try {
      const url = await fetchPersonActionUrl({
        personId: resolvedId,
        nationalId,
        mobile: phone,
        name: personName,
        forAction,
        returnUrl: window.location.href,
      });
      if (win) {
        win.opener = null;
        win.location.href = url;
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (e) {
      win?.close();
      const message = errorText(e);
      setInviteError(message);
      onError?.(message);
    } finally {
      setActionBusy(null);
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
      {showActions && (
        <button
          type="button"
          disabled={Boolean(actionBusy)}
          onClick={() => void openPersonAction('edit')}
          className={`${ghostBtn} ${actionBusy ? 'opacity-60 cursor-not-allowed' : ''}`}
          title={editTitle}
        >
          <span className="min-w-0">{actionBusy === 'edit' ? 'جارٍ الفتح…' : editLabel}</span>
        </button>
      )}
      {showActions && (
        <button
          type="button"
          disabled={Boolean(actionBusy)}
          onClick={() => void openPersonAction('disable')}
          className={`${dangerBtn} ${actionBusy ? 'opacity-60 cursor-not-allowed' : ''}`}
          title={disableTitle}
        >
          <span className="min-w-0">{actionBusy === 'disable' ? 'جارٍ الفتح…' : disableLabel}</span>
        </button>
      )}
      <ErrorAlert text={inviteError} />
    </span>
  );
};

/**
 * «رابط التسجيل»: copies the logged-in user's SCOPED registration link.
 * On failure nothing is copied and the real error is shown/reported —
 * never the generic open link.
 */
export const MotherRegistrationLinkButton: React.FC<
  MotherScopeProps & {
    baseUrl?: string;
    label?: string;
    className?: string;
    fixedRole?: RegistrationFixedRole | null;
    onCopied?: (scoped: boolean) => void;
    onError?: (message: string) => void;
  }
> = ({ baseUrl, label = 'رابط التسجيل', className = '', fixedRole = null, onCopied, onError, complexId, complexName, mosqueId, mosqueName, circleId, circleName }) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const copy = async () => {
    if (busy) return;
    if (!base) {
      const message = 'لم يُضبط رابط القاعدة الأساسية بعد، فلا يمكن إنشاء رابط التسجيل.';
      setInviteError(message);
      onError?.(message);
      return;
    }
    setBusy(true);
    setInviteError(null);
    try {
      const url = await getScopedInviteUrl(
        { complexId, complexName, mosqueId, mosqueName, circleId, circleName },
        fixedRole,
      );
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onCopied?.(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      const message = errorText(e);
      setInviteError(message);
      onError?.(message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2">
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
      <ErrorAlert text={inviteError} />
    </span>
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
  onError?: (message: string) => void;
  className?: string;
}

const selectCls =
  'min-h-[40px] w-full min-w-0 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-label text-label-md text-light-on-surface focus:border-light-primary focus:outline-none';

/**
 * Direct registration links, one per role the current user may add.
 * Scope selectors (complex/mosque/circle) appear only when a list is
 * given and the scope is not locked by props; the picked scope applies
 * to every link. Copy/open request a fixed-role invite from
 * القاعدة الأساسية; failure shows the REAL error in the panel (and via
 * onNotice/onError) and copies/opens nothing — no generic fallback.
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
      if (!raw) return null;
      const creator = JSON.parse(raw) as MotherInviteCreator;
      return creator.role ?? creator.primaryRole ?? null;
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
  const [inviteError, setInviteError] = useState<string | null>(null);
  // Target role whose smart scope fields are shown; defaults to first link.
  const [targetRole, setTargetRole] = useState<RegistrationFixedRole | ''>('');
  const target =
    options.find((o) => o.fixedRole === targetRole) ?? options[0] ?? null;
  const targetFields = target ? registrationScopeFields(target.fixedRole) : [];

  const complexId = lockedComplexId ?? (pickedComplexId || null);
  const complexName =
    lockedComplexName ?? complexes?.find((c) => c.id === pickedComplexId)?.name ?? null;
  const mosqueOptions = useMemo(
    () =>
      (mosques ?? []).filter(
        (m) =>
          // Never filter mosques by a complex the target role does not carry.
          !targetFields.includes('complex') ||
          !complexId ||
          !m.complexId ||
          m.complexId === complexId,
      ),
    // targetFields is derived from target each render; its join is the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mosques, complexId, targetFields.join(',')],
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

  if (!options.length || !target) return null;

  const scope: MotherScopeProps = {
    complexId,
    complexName,
    mosqueId,
    mosqueName,
    circleId,
    circleName,
  };

  const reportError = (linkLabel: string, e: unknown) => {
    const message = `تعذّر إنشاء «${linkLabel}»: ${errorText(e)}`;
    setInviteError(message);
    // One external report only (callers wire both to the same toast).
    if (onNotice) onNotice(message);
    else onError?.(message);
  };

  const copyLink = async (fixedRole: RegistrationFixedRole, linkLabel: string) => {
    if (busyKey) return;
    // منسق تعليمي / إداري: المجمع والمسجد إلزاميان معًا — لا توليد بدونهما.
    const scopeError = validateRegistrationScope(fixedRole, scope);
    if (scopeError) { setTargetRole(fixedRole); reportError(linkLabel, new Error(scopeError)); return; }
    if (!base) {
      reportError(linkLabel, new Error('لم يُضبط رابط القاعدة الأساسية بعد.'));
      return;
    }
    setBusyKey(`copy:${fixedRole}`);
    setInviteError(null);
    try {
      const url = await getScopedInviteUrl(scope, fixedRole);
      await navigator.clipboard.writeText(url);
      setCopiedRole(fixedRole);
      onCopied?.(true, linkLabel);
      setTimeout(() => setCopiedRole(null), 2000);
    } catch (e) {
      reportError(linkLabel, e);
    } finally {
      setBusyKey(null);
    }
  };

  const openLink = async (fixedRole: RegistrationFixedRole, linkLabel: string) => {
    if (busyKey) return;
    const scopeError = validateRegistrationScope(fixedRole, scope);
    if (scopeError) { setTargetRole(fixedRole); reportError(linkLabel, new Error(scopeError)); return; }
    if (!base) {
      reportError(linkLabel, new Error('لم يُضبط رابط القاعدة الأساسية بعد.'));
      return;
    }
    const win = window.open('', '_blank');
    setBusyKey(`open:${fixedRole}`);
    setInviteError(null);
    try {
      const url = await getScopedInviteUrl(scope, fixedRole);
      const targetUrl = scopedRegisterUrl(url, base, window.location.href);
      if (win) {
        win.opener = null;
        win.location.href = targetUrl;
      } else {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (e) {
      win?.close();
      reportError(linkLabel, e);
    } finally {
      setBusyKey(null);
    }
  };

  const mandatoryComplexMosque =
    target.fixedRole === 'edu_coordinator' || target.fixedRole === 'admin_staff';
  const fieldLabel = (field: 'complex' | 'mosque' | 'circle') => {
    const baseLabel = field === 'complex' ? 'المجمع' : field === 'mosque' ? 'المسجد' : 'الحلقة';
    if (mandatoryComplexMosque && field !== 'circle') return `${baseLabel} (إلزامي)`;
    return target.optionalScopeFields?.includes(field) ? `${baseLabel} (اختياري)` : baseLabel;
  };
  const scopeSummary = (fixedRole: RegistrationFixedRole) => {
    const fields = registrationScopeFields(fixedRole);
    const parts: string[] = [];
    if (fields.includes('complex')) parts.push(complexName ? `المجمع: ${complexName}` : 'المجمع');
    if (fields.includes('mosque')) parts.push(mosqueName ? `المسجد: ${mosqueName}` : 'المسجد');
    if (fields.includes('circle')) parts.push(circleName ? `الحلقة: ${circleName}` : 'الحلقة');
    return parts.length ? parts.join(' — ') : 'بدون نطاق (عام)';
  };
  const lockedValue = (field: 'complex' | 'mosque' | 'circle') =>
    field === 'complex'
      ? lockedComplexId
        ? complexName || 'مجمعك'
        : null
      : field === 'mosque'
        ? lockedMosqueId
          ? mosqueName || 'مسجدك'
          : null
        : lockedCircleId
          ? circleName || 'حلقتك'
          : null;

  return (
    <section
      dir="rtl"
      className={`flex flex-col gap-3 rounded-md border border-light-outline-variant bg-light-surface-container-lowest/95 p-4 sm:p-5 ${className}`}
    >
      <h2 className="font-headline text-headline-sm text-light-on-surface">روابط التسجيل</h2>
      <ErrorAlert text={inviteError} />

      {/* Smart scope: fields adapt to the target role. */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface-variant">الدور المستهدف</span>
          <select
            className={selectCls}
            value={target.fixedRole}
            onChange={(e) => setTargetRole(e.target.value as RegistrationFixedRole)}
          >
            {options.map((o) => (
              <option key={o.fixedRole} value={o.fixedRole}>{o.label}</option>
            ))}
          </select>
        </label>
        {targetFields.includes('complex') &&
          (complexes?.length && !lockedComplexId ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">{fieldLabel('complex')}</span>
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
                <option value="">{mandatoryComplexMosque ? 'اختر المجمع (إلزامي)' : 'بدون مجمع محدد'}</option>
                {complexes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          ) : lockedValue('complex') ? (
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">{fieldLabel('complex')}</span>
              <span className={`${selectCls} flex items-center`}>{lockedValue('complex')}</span>
            </div>
          ) : null)}
        {targetFields.includes('mosque') &&
          (mosqueOptions.length && !lockedMosqueId ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">{fieldLabel('mosque')}</span>
              <select
                className={selectCls}
                value={pickedMosqueId}
                onChange={(e) => {
                  setPickedMosqueId(e.target.value);
                  setPickedCircleId('');
                }}
              >
                <option value="">{mandatoryComplexMosque ? 'اختر المسجد (إلزامي)' : 'بدون مسجد محدد'}</option>
                {mosqueOptions.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>
          ) : lockedValue('mosque') ? (
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">{fieldLabel('mosque')}</span>
              <span className={`${selectCls} flex items-center`}>{lockedValue('mosque')}</span>
            </div>
          ) : null)}
        {targetFields.includes('circle') &&
          (circleOptions.length && !lockedCircleId ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">{fieldLabel('circle')}</span>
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
          ) : lockedValue('circle') ? (
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">{fieldLabel('circle')}</span>
              <span className={`${selectCls} flex items-center`}>{lockedValue('circle')}</span>
            </div>
          ) : null)}
      </div>
      <p className="text-body-sm text-light-on-surface-variant">
        نطاق «{target.linkLabel}»: {scopeSummary(target.fixedRole)}
        {mandatoryComplexMosque && ' — اختيار المجمع والمسجد معًا إلزامي قبل توليد الرابط.'}
      </p>

      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {options.map((option) => (
          <li
            key={option.fixedRole}
            className="flex min-w-0 flex-wrap items-center gap-2 rounded-sm border border-light-outline-variant/70 px-3 py-2"
          >
            <span className="min-w-0 flex-1 basis-[160px]">
              <span className="block font-label text-label-md text-light-on-surface">{option.linkLabel}</span>
              <span className="block text-body-sm text-light-on-surface-variant">{scopeSummary(option.fixedRole)}</span>
            </span>
            <button
              type="button"
              disabled={!base || Boolean(busyKey)}
              onClick={() => {
                setTargetRole(option.fixedRole);
                void copyLink(option.fixedRole, option.linkLabel);
              }}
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
              onClick={() => {
                setTargetRole(option.fixedRole);
                void openLink(option.fixedRole, option.linkLabel);
              }}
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
