import React from 'react';
import { UserRole } from '../types';
import {
  otherRolesNote,
  type PersonRoleCarrier,
} from '../utils/mosqueHelpers';
import type { HalqaRecord } from '../types';

/**
 * «وأيضًا: معلم، منسق تعليمي» under a multi-role person's name in a
 * role list/section/filter: his OTHER roles, the current list role
 * excluded. Renders nothing for a single-role person. Themed with
 * the platform tokens like the surrounding lists.
 */
export const AlsoRolesNote: React.FC<{
  user: PersonRoleCarrier;
  /** The role this list/section/filter is about. */
  currentRole?: UserRole | readonly UserRole[] | null;
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>;
  className?: string;
}> = ({ user, currentRole, halaqat, className = '' }) => {
  const note = otherRolesNote(user, currentRole, halaqat);
  if (!note) return null;
  return (
    <span
      className={`block text-body-sm font-label text-light-primary ${className}`.trim()}
    >
      {note}
    </span>
  );
};
