import React, { useState } from 'react';
import {
  getMotherSyncConfig,
  motherOpenRegisterUrl,
  motherPeopleUrl,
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
 *  - Edit/disable: mother secure people page
 *      {VITE_MOTHER_PLATFORM_URL}/?mother=person&return_to=<current url>
 *      [&person_id=<id>&action=edit|disable]
 *    Without a synced motherPersonId the buttons still route to that secure
 *    page (admin finds the person there); identity is never edited locally.
 *  - MotherRegistrationLinkButton («رابط التسجيل»): copies the mother's
 *    open link with return=https://aiyom-al-quraany.ai.studio.
 *
 * Base URL comes from VITE_MOTHER_PLATFORM_URL (set in AI Studio secrets).
 * When unset the buttons render disabled with a hint.
 */

interface MotherLinkButtonsProps {
  /** Mother person_id; when present, edit/disable deep-link to the person. */
  personId?: string | null;
  /** Override for tests/storybook; defaults to VITE_MOTHER_PLATFORM_URL. */
  baseUrl?: string;
  hideCreate?: boolean;
  /** Label for the single register button (تسجيل طالب / إضافة حساب …). */
  createLabel?: string;
  editLabel?: string;
  disableLabel?: string;
  /** Show edit/disable even without a motherPersonId (routes to people page). */
  showPersonActions?: boolean;
  className?: string;
}

const baseBtn =
  'inline-flex items-center gap-1.5 px-4 py-2 rounded-sm font-label text-label-md whitespace-nowrap transition-colors shrink-0';
// Yawm theme: identical to the former local «إضافة طالب» primary button.
const primaryBtn = `${baseBtn} bg-light-primary text-light-on-primary hover:bg-light-primary-container`;
const ghostBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low`;
const dangerBtn = `${baseBtn} border border-light-error/40 text-light-error hover:bg-light-error/10`;
const disabledBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface-variant cursor-not-allowed opacity-60`;

export const MotherLinkButtons: React.FC<MotherLinkButtonsProps> = ({
  personId = null,
  baseUrl,
  hideCreate = false,
  createLabel = 'تسجيل طالب',
  editLabel = 'تعديل بيانات طالب',
  disableLabel = 'تعطيل طالب',
  showPersonActions = false,
  className = '',
}) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const configured = Boolean(base);
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
  const urls = motherPersonUrls(base, personId, currentUrl);
  const peoplePage = motherPeopleUrl(base, currentUrl);
  const showActions = showPersonActions || Boolean(personId);

  const link = (href: string, label: string, cls: string, icon?: string) =>
    configured ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {icon && <span className="material-symbols-outlined text-[18px]">{icon}</span>}
        <span>{label}</span>
      </a>
    ) : (
      <span className={disabledBtn} title="لم يُضبط رابط المنصة الأم (VITE_MOTHER_PLATFORM_URL) بعد">
        {icon && <span className="material-symbols-outlined text-[18px]">{icon}</span>}
        <span>{label}</span>
      </span>
    );

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className}`} dir="rtl">
      {!hideCreate && link(motherRegisterUrl(base, currentUrl), createLabel, primaryBtn, 'person_add')}
      {showActions && link(urls.edit ?? peoplePage, editLabel, ghostBtn)}
      {showActions && link(urls.disable ?? peoplePage, disableLabel, dangerBtn)}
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
      <span className="material-symbols-outlined text-[18px]">{copied ? 'check' : 'link'}</span>
      <span>{copied ? 'تم النسخ' : label}</span>
    </button>
  );
};

export default MotherLinkButtons;
