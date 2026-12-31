import React, { useEffect, useState } from 'react';
import {
  findMotherPersonId,
  getMotherSyncConfig,
  motherOpenRegisterUrl,
  motherPersonUrls,
  motherRegisterUrl,
} from '../lib/motherSync';

/**
 * Mother-platform (قواعد عزم) person buttons — the ONLY way people are
 * registered / identity-edited / disabled from Yawm. There is no local
 * add/create/register person form anywhere in this platform.
 *
 *  - Create: ONE themed button (same teal/dark-green as the old local
 *    «إضافة طالب» button: bg-light-primary) opening the mother's public
 *    registration page, no login needed:
 *      {VITE_MOTHER_PLATFORM_URL}/register?platform=yawm&return=<current url>
 *  - Edit/disable: DIRECT link to that person's account only in the mother
 *    (name shown there, its own edit/disable button, return to origin):
 *      {VITE_MOTHER_PLATFORM_URL}/person?id=<motherId>&action=edit|disable
 *        &platform=yawm&return=<current url>
 *    Local rows carry no motherPersonId, so the id is resolved from the
 *    light sync copy (localStorage mother_sync_state_v1) by national id,
 *    then phone+name — pass nationalId/phone/personName from the row.
 *    An explicit personId prop wins over resolution. If the person is not
 *    in the mother yet (unresolved), the buttons still open the mother
 *    person page with action/platform/return (no id) and a title hint
 *    saying so; identity is never edited/disabled locally.
 *  - MotherRegistrationLinkButton («رابط التسجيل»): copies the mother's
 *    open link with return=https://aiyom-al-quraany.ai.studio.
 *
 * Base URL comes from VITE_MOTHER_PLATFORM_URL (set in AI Studio secrets).
 * When unset the buttons render disabled with a hint.
 */

interface MotherLinkButtonsProps {
  /** Mother person_id; when present it wins over sync-copy resolution. */
  personId?: string | null;
  /** Row identity used to resolve the mother id from the sync copy. */
  nationalId?: string | null;
  phone?: string | null;
  personName?: string | null;
  /** Override for tests/storybook; defaults to VITE_MOTHER_PLATFORM_URL. */
  baseUrl?: string;
  hideCreate?: boolean;
  /** Label for the single register button (تسجيل طالب / إضافة حساب …). */
  createLabel?: string;
  editLabel?: string;
  disableLabel?: string;
  /** Show edit/disable even when unresolved (mother person page, no id). */
  showPersonActions?: boolean;
  className?: string;
}

// Responsive: >=40px touch target (label-md is 12/16, so py-2 alone was 32px),
// never wider than its container, label may wrap instead of clipping/overflowing,
// and on phones buttons share the row equally (flex-1) instead of shrink-0 crowding
// search/filters/table cells. Desktop (>=sm) keeps the natural inline size.
const baseBtn =
  'inline-flex min-h-[40px] max-w-full max-sm:flex-1 items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-sm font-label text-label-md leading-snug text-center transition-colors touch-manipulation';
// Yawm theme: identical to the former local «إضافة طالب» primary button.
const primaryBtn = `${baseBtn} bg-light-primary text-light-on-primary hover:bg-light-primary-container`;
const ghostBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low`;
const dangerBtn = `${baseBtn} border border-light-error/40 text-light-error hover:bg-light-error/10`;
const disabledBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface-variant cursor-not-allowed opacity-60`;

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
}) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const configured = Boolean(base);
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
  // Re-resolve shortly after mount: the sync catch-up may land in
  // localStorage after first render, turning generic links into direct ones.
  const [, setResolveTick] = useState(0);
  useEffect(() => {
    if (personId) return;
    const bump = () => setResolveTick((t) => t + 1);
    const timers = [setTimeout(bump, 2500), setTimeout(bump, 7000)];
    window.addEventListener('storage', bump);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('storage', bump);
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
      {!hideCreate && link(motherRegisterUrl(base, currentUrl), createLabel, primaryBtn, 'person_add')}
      {showActions && link(urls.edit, editLabel, ghostBtn, undefined, editTitle)}
      {showActions && link(urls.disable, disableLabel, dangerBtn, undefined, disableTitle)}
    </span>
  );
};

/**
 * «رابط التسجيل»: copies the mother's OPEN registration link
 * {VITE_MOTHER_PLATFORM_URL}/register?platform=yawm&return=https://aiyom-al-quraany.ai.studio
 * (public, no login needed) instead of creating a local registration link.
 */
export const MotherRegistrationLinkButton: React.FC<{
  baseUrl?: string;
  label?: string;
  className?: string;
  onCopied?: () => void;
  onError?: () => void;
}> = ({ baseUrl, label = 'رابط التسجيل', className = '', onCopied, onError }) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!base) {
      onError?.();
      return;
    }
    try {
      await navigator.clipboard.writeText(motherOpenRegisterUrl(base));
      setCopied(true);
      onCopied?.();
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onError?.();
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      disabled={!base}
      title={base ? 'نسخ رابط التسجيل المفتوح في المنصة الأم' : 'لم يُضبط رابط المنصة الأم (VITE_MOTHER_PLATFORM_URL) بعد'}
      className={`${ghostBtn} ${!base ? 'opacity-60 cursor-not-allowed' : ''} ${className}`}
    >
      <span className="material-symbols-outlined text-[18px] shrink-0">{copied ? 'check' : 'link'}</span>
      <span className="min-w-0">{copied ? 'تم النسخ' : label}</span>
    </button>
  );
};

export default MotherLinkButtons;
