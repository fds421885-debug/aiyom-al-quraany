import React from 'react';

interface NoTeacherBadgeProps {
  compact?: boolean;
  className?: string;
}

export const NoTeacherBadge: React.FC<NoTeacherBadgeProps> = ({
  compact = false,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1 rounded-sm border border-light-error/35 bg-light-error-container/75 text-light-error font-label whitespace-nowrap shrink-0 ${
      compact ? 'px-1.5 py-0.5 text-[11px] leading-tight' : 'px-2 py-0.5 text-label-sm'
    } ${className}`}
  >
    <span className="material-symbols-outlined text-[13px] shrink-0" aria-hidden="true">
      person_off
    </span>
    <span>لا تحتوي على معلم</span>
  </span>
);

interface NotNeededCellProps {
  label?: string;
  className?: string;
}

export const NotNeededCell: React.FC<NotNeededCellProps> = ({
  label = 'لا يحتاجها',
  className = '',
}) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 rounded-sm bg-light-surface-container-low/85 border border-dashed border-light-outline-variant/70 text-[11px] font-label text-light-on-surface-variant/85 whitespace-nowrap select-none ${className}`}
  >
    {label}
  </span>
);
