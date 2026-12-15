import React from 'react';
import { buildTelLink, buildWhatsAppLink, normalizePhoneInput } from '../services/platformService';
import { ModalShell } from './ModalShell';

export interface TeacherContactTarget {
  halqaLabel: string;
  teacherName: string;
  phone?: string | null;
  mosqueName?: string;
}

interface TeacherContactModalProps {
  target: TeacherContactTarget | null;
  onClose: () => void;
}

export const TeacherContactModal: React.FC<TeacherContactModalProps> = ({
  target,
  onClose,
}) => {
  const normalizedPhone = normalizePhoneInput(target?.phone);
  const whatsappHref = buildWhatsAppLink(target?.phone);
  const telHref = buildTelLink(target?.phone);
  const hasPhone = Boolean(normalizedPhone);

  return (
    <ModalShell
      open={Boolean(target)}
      onClose={onClose}
      title="تواصل مع المعلم"
      subtitle={target ? `${target.halqaLabel}${target.mosqueName ? ` • ${target.mosqueName}` : ''}` : undefined}
      maxWidthClass="max-w-sm"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low"
        >
          إغلاق
        </button>
      }
    >
      {target && (
        <div className="flex flex-col gap-4">
          <div className="p-3.5 rounded-md bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-body-sm text-light-on-surface-variant block">المعلم / الشيخ</span>
              <strong className="font-headline text-title-sm text-light-on-surface block truncate">
                {target.teacherName || 'غير محدد'}
              </strong>
            </div>
            {hasPhone && (
              <span
                dir="ltr"
                className="px-2.5 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-mono text-label-sm text-light-primary tabular-nums shrink-0"
              >
                {target.phone}
              </span>
            )}
          </div>

          {hasPhone ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-sm bg-success text-white font-label text-label-md hover:opacity-95 transition-opacity"
                >
                  <span className="material-symbols-outlined text-[20px]">chat</span>
                  <span>واتساب</span>
                </a>
              )}
              {telHref && (
                <a
                  href={telHref}
                  onClick={onClose}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]">call</span>
                  <span>اتصال مباشر</span>
                </a>
              )}
            </div>
          ) : (
            <div className="p-3.5 rounded-sm bg-warning-container/65 border border-warning/30 text-on-warning-container text-body-sm flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">info</span>
              <span>
                لا يوجد رقم جوال مسجل لهذا المعلم حالياً. يمكنك إضافة رقم الجوال من تبويب «الحسابات».
              </span>
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
