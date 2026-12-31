import React, { useEffect, useState } from 'react';
import {
  fetchScopedRegistrationUrl,
  findMotherPersonId,
  getMotherSyncConfig,
  motherOpenRegisterUrl,
  motherPersonUrls,
  motherRegisterUrl,
  scopedRegisterUrl,
  type MotherInviteCreator,
} from '../lib/motherSync';
import { MOTHER_CREATOR_STORAGE_KEY } from '../hooks/useMotherSync';

/**
 * Mother-platform (قواعد عزم) person buttons — the ONLY way people are
 * registered / identity-edited / disabled from Yawm.
 *
 *  - Create («تسجيل طالب»/«إضافة حساب»): asks the mother for the logged-in
 *    user's SCOPED invite (registration-invites Edge Function) and opens
 *    {mother}/register?invite=TOKEN&platform=yawm&return=<current url>;
 *    on any failure it falls back to the generic open register link.
 *  - «رابط التسجيل»: copies that same scoped link (a mosque admin's link
 *    is student+teacher in his mosque only — enforced server-side);
 *    fallback copies the generic link and reports scoped=false so the
 *    caller can toast the notice.
 *  - Edit/disable: DIRECT link to that person's account only in the mother.
 * Creator identity comes from the session snapshot App stores after login
 * (name/phone/role/complex/mosque); scope props override complex/mosque.
 */

export interface MotherScopeProps {
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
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
  className?: string;
}

const baseBtn =
  'inline-flex min-h-[40px] max-w-full max-sm:flex-1 items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-sm font-label text-label-md leading-snug text-center transition-colors touch-manipulation';
const primaryBtn = `${baseBtn} bg-light-primary text-light-on-primary hover:bg-light-primary-container`;
const ghostBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low`;
const dangerBtn = `${baseBtn} border border-light-error/40 text-light-error hover:bg-light-error/10`;
const disabledBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface-variant cursor-not-allowed opacity-60`;

/** «بانتظار الاعتماد» for pending mother people; «من المنصة الأم» otherwise. */
export const MotherStatusBadge: React.FC<{
  motherStatus?: 'pending' | 'active' | 'disabled' | null;
  fromMother?: boolean;
  className?: string;
}> = ({ motherStatus, fromMother, className = '' }) => {
  if (motherStatus === 'pending') {
    return (
      <span className={`inline-flex shrink-0 items-center rounded-full bg-warning-container px-2 py-0.5 text-label-sm font-label text-on-warning-container ${className}`}>
        بانتظار الاعتماد
      </span>
    );
  }
  if (fromMother || motherStatus === 'active') {
    return (
      <span className={`inline-flex shrink-0 items-center rounded-full bg-info-container px-2 py-0.5 text-label-sm font-label text-on-info-container ${className}`}>
        من المنصة الأم
      </span>
    );
  }
  return null;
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

// Scoped links are cached per creator+scope for the session (10 minutes).
const inviteCache = new Map<string, { url: string; at: number }>();

export async function getScopedInviteUrl(scope: MotherScopeProps): Promise<string | null> {
  const creator = readCreator(scope);
  const key = JSON.stringify(creator);
  const cached = inviteCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.url;
  const url = await fetchScopedRegistrationUrl(creator);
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
  className = '',
  complexId,
  complexName,
  mosqueId,
  mosqueName,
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
    ? `تعديل بيانات ${who} في المنصة الأم`
    : `${who} غير مُزامَن في المنصة الأم بعد — سيفتح صفحة الأشخاص في المنصة الأم لتعديله هناك`;
  const disableTitle = resolvedId
    ? `تعطيل ${who} في المنصة الأم`
    : `${who} غير مُزامَن في المنصة الأم بعد — سيفتح صفحة الأشخاص في المنصة الأم لتعطيله هناك`;

  const openRegister = async () => {
    // Open synchronously so popup blockers allow it, then navigate.
    const win = window.open('', '_blank');
    let target = motherRegisterUrl(base, currentUrl);
    try {
      const invite = await getScopedInviteUrl({ complexId, complexName, mosqueId, mosqueName });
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
      <span className={disabledBtn} title="لم يُضبط رابط المنصة الأم (VITE_MOTHER_PLATFORM_URL) بعد">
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
 * «رابط التسجيل»: copies the logged-in user's SCOPED registration link
 * from the mother; falls back to the generic open link with
 * onCopied(false) so the caller can show a notice.
 */
export const MotherRegistrationLinkButton: React.FC<
  MotherScopeProps & {
    baseUrl?: string;
    label?: string;
    className?: string;
    onCopied?: (scoped: boolean) => void;
    onError?: () => void;
  }
> = ({ baseUrl, label = 'رابط التسجيل', className = '', onCopied, onError, complexId, complexName, mosqueId, mosqueName }) => {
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
      const invite = await getScopedInviteUrl({ complexId, complexName, mosqueId, mosqueName });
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
      title={base ? 'نسخ رابط التسجيل المقيّد بحسابك من المنصة الأم' : 'لم يُضبط رابط المنصة الأم (VITE_MOTHER_PLATFORM_URL) بعد'}
      className={`${ghostBtn} ${!base || busy ? 'opacity-60 cursor-not-allowed' : ''} ${className}`}
    >
      <span className="material-symbols-outlined text-[18px] shrink-0">{copied ? 'check' : 'link'}</span>
      <span className="min-w-0">{copied ? 'تم النسخ' : label}</span>
    </button>
  );
};

export default MotherLinkButtons;
