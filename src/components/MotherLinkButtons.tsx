import React from 'react';
import { getMotherSyncConfig, motherPersonUrls } from '../lib/motherSync';

/**
 * Mother-platform link buttons: تسجيل طالب / تعديل بيانات طالب / تعطيل طالب.
 *
 * People are created, edited and disabled ONLY on the mother platform
 * (data-azm / قواعد عزم); this platform keeps a synced read-only copy
 * (see src/lib/motherSync.ts). These buttons therefore open the mother
 * platform in a new tab instead of offering any local create/edit form.
 *
 * Where to mount (see docs/mother-sync.md):
 *  - Students screens header (e.g. ComplexStudents / AdminStaffStudents):
 *      <MotherLinkButtons />                       // تسجيل طالب only
 *  - Per-student row actions, with the mother person_id:
 *      <MotherLinkButtons personId={student.mother_person_id} />
 *      // تعديل بيانات طالب + تعطيل طالب (+ تسجيل طالب unless hideCreate)
 *
 * Buttons link to the mother's single person page:
 *   {VITE_MOTHER_PLATFORM_URL}/?mother=person&return_to=<current url>
 *     &action=new | &person_id=<id>&action=edit|disable
 * Base URL comes from VITE_MOTHER_PLATFORM_URL (name only; value is set at
 * deployment). When it is unset the buttons render disabled with a hint,
 * so mounting this component is safe before the mother URL is configured.
 */

interface MotherLinkButtonsProps {
  /** Mother person_id; when present, edit/disable buttons are shown. */
  personId?: string | null;
  /** Override for tests/storybook; defaults to VITE_MOTHER_PLATFORM_URL. */
  baseUrl?: string;
  hideCreate?: boolean;
  className?: string;
}

const baseBtn =
  'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors';
const primaryBtn = `${baseBtn} bg-emerald-700 text-white hover:bg-emerald-800`;
const ghostBtn = `${baseBtn} border border-slate-300 text-slate-700 hover:bg-slate-50`;
const dangerBtn = `${baseBtn} border border-red-300 text-red-700 hover:bg-red-50`;
const disabledBtn = `${baseBtn} border border-slate-200 text-slate-400 cursor-not-allowed`;

export const MotherLinkButtons: React.FC<MotherLinkButtonsProps> = ({
  personId = null,
  baseUrl,
  hideCreate = false,
  className = '',
}) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const urls = motherPersonUrls(base, personId, window.location.href);
  const configured = Boolean(base);

  const link = (href: string | null, label: string, cls: string) =>
    configured && href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {label}
      </a>
    ) : (
      <span className={disabledBtn} title="لم يُضبط رابط المنصة الأم (VITE_MOTHER_PLATFORM_URL) بعد">
        {label}
      </span>
    );

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className}`} dir="rtl">
      {!hideCreate && link(urls.create, 'تسجيل طالب', primaryBtn)}
      {personId && link(urls.edit, 'تعديل بيانات طالب', ghostBtn)}
      {personId && link(urls.disable, 'تعطيل طالب', dangerBtn)}
    </span>
  );
};

export default MotherLinkButtons;
