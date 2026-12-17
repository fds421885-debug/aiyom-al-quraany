import React, { useEffect, useMemo, useState } from 'react';
import {
  getOrCreateSelfRegistrationLink,
  SelfRegistrationLinkRecord,
  toggleSelfRegistrationLink,
} from '../services/platformService';
import {
  ComplexRecord,
  MosqueRecord,
  ROLE_TO_LABEL,
  UserRole,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { MultiMosqueSelector } from './MultiMosqueSelector';

interface RegistrationLinkModalProps {
  open: boolean;
  onClose: () => void;
  allowedRoles: UserRole[];
  complexId?: string;
  complexName?: string;
  mosques?: MosqueRecord[];
  complexes?: ComplexRecord[];
  complexDetailsMap?: Record<string, { mosques: MosqueRecord[] }>;
  onLoadComplexDetails?: (complexId: string) => void;
  lockedMosqueId?: string;
  currentUserId?: string;
  defaultRole?: UserRole;
  onShowToast: (toast: ToastMessage) => void;
}

const ROLE_LINK_META: Record<
  string,
  { title: string; inviteSubject: string; hint: string; isComplexWide?: boolean }
> = {
  student: {
    title: 'رابط تسجيل الطلاب',
    inviteSubject: 'طلاب',
    hint: 'يسجل الطالب بياناته ويختار حلقته ويُضاف مباشرة مع إنشاء حساب ولي الأمر تلقائياً.',
  },
  teacher: {
    title: 'رابط تسجيل المعلمين',
    inviteSubject: 'المعلمين',
    hint: 'عند فتح المعلم للرابط يجد الحلقات التي بها معلم بالفعل رمادية وغير متاحة ومكتوب تحتها اسم المعلم، ويختار فقط من الحلقات المتاحة.',
  },
  admin_staff: {
    title: 'رابط تسجيل الإداريين',
    inviteSubject: 'الإداريين',
    hint: 'يسجل الإداري الميداني بياناته ويُربط تلقائياً بالمسجد/المساجد المحددة لهذا الرابط.',
  },
  edu_coordinator: {
    title: 'رابط تسجيل المنسقين التعليميين',
    inviteSubject: 'المنسقين التعليميين',
    hint: 'يسجل المنسق التعليمي بياناته ويُربط تلقائياً بالمسجد/المساجد المحددة لهذا الرابط.',
  },
  edu_supervisor: {
    title: 'رابط تسجيل المشرفين التعليميين',
    inviteSubject: 'المشرفين التعليميين',
    hint: 'رابط عام على مستوى المجمع بالكامل لتسجيل مشرف تعليمي جديد.',
    isComplexWide: true,
  },
  admin_supervisor: {
    title: 'رابط تسجيل المشرفين الإداريين',
    inviteSubject: 'المشرفين الإداريين',
    hint: 'رابط عام على مستوى المجمع بالكامل لتسجيل مشرف إداري جديد.',
    isComplexWide: true,
  },
  complex_manager: {
    title: 'رابط تسجيل مدراء المجمعات',
    inviteSubject: 'مدراء المجمعات',
    hint: 'رابط عام على مستوى المجمع لتسجيل مدير مجمع جديد.',
    isComplexWide: true,
  },
  display: {
    title: 'رابط تسجيل حساب العارض',
    inviteSubject: 'شاشة العرض (العارض)',
    hint: 'يُنشئ حساب عارض لمتابعة الشاشة العامة في المسجد أو المجمع.',
  },
};

export const RegistrationLinkModal: React.FC<RegistrationLinkModalProps> = ({
  open,
  onClose,
  allowedRoles,
  complexId: fixedComplexId,
  complexName: fixedComplexName,
  mosques: fixedMosques,
  complexes,
  complexDetailsMap,
  onLoadComplexDetails,
  lockedMosqueId,
  currentUserId,
  defaultRole,
  onShowToast,
}) => {
  const selectableRoles = useMemo(
    () =>
      allowedRoles.filter(
        (r): r is Exclude<UserRole, 'system_admin' | 'parent'> =>
          r !== 'system_admin' && r !== 'parent'
      ),
    [allowedRoles]
  );

  const [selectedComplexId, setSelectedComplexId] = useState(
    fixedComplexId || complexes?.[0]?.id || ''
  );
  const [targetRole, setTargetRole] = useState<Exclude<UserRole, 'system_admin' | 'parent'>>(
    defaultRole && selectableRoles.includes(defaultRole as Exclude<UserRole, 'system_admin' | 'parent'>)
      ? (defaultRole as Exclude<UserRole, 'system_admin' | 'parent'>)
      : selectableRoles[0] || 'student'
  );
  const [selectedSingleMosqueId, setSelectedSingleMosqueId] = useState(lockedMosqueId || '');
  const [selectedMultiMosqueIds, setSelectedMultiMosqueIds] = useState<string[]>(
    lockedMosqueId ? [lockedMosqueId] : []
  );

  const [busy, setBusy] = useState(false);
  const [record, setRecord] = useState<SelfRegistrationLinkRecord | null>(null);
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const activeComplexId = fixedComplexId || selectedComplexId;
  const activeComplexName = useMemo(() => {
    if (fixedComplexName) return fixedComplexName;
    return complexes?.find((c) => c.id === activeComplexId)?.name || '';
  }, [fixedComplexName, complexes, activeComplexId]);

  const activeMosques = useMemo(() => {
    if (fixedMosques) return fixedMosques;
    if (activeComplexId && complexDetailsMap?.[activeComplexId]?.mosques) {
      return complexDetailsMap[activeComplexId].mosques;
    }
    return [];
  }, [fixedMosques, activeComplexId, complexDetailsMap]);

  const mosqueById = useMemo(
    () => new Map(activeMosques.map((m) => [m.id, m])),
    [activeMosques]
  );

  useEffect(() => {
    if (!open) return;
    if (!fixedComplexId && !selectedComplexId && complexes?.[0]?.id) {
      setSelectedComplexId(complexes[0].id);
    }
  }, [open, fixedComplexId, selectedComplexId, complexes]);

  useEffect(() => {
    if (!open || !activeComplexId || !onLoadComplexDetails) return;
    if (!complexDetailsMap?.[activeComplexId]) {
      onLoadComplexDetails(activeComplexId);
    }
  }, [open, activeComplexId, complexDetailsMap, onLoadComplexDetails]);

  useEffect(() => {
    if (!open) return;
    if (!selectableRoles.includes(targetRole)) {
      setTargetRole(
        defaultRole &&
          selectableRoles.includes(defaultRole as Exclude<UserRole, 'system_admin' | 'parent'>)
          ? (defaultRole as Exclude<UserRole, 'system_admin' | 'parent'>)
          : selectableRoles[0] || 'student'
      );
    }
  }, [open, selectableRoles, targetRole, defaultRole]);

  useEffect(() => {
    if (!open) return;
    if (lockedMosqueId) {
      setSelectedSingleMosqueId(lockedMosqueId);
      setSelectedMultiMosqueIds([lockedMosqueId]);
      return;
    }
    if (activeMosques.length === 0) {
      setSelectedSingleMosqueId('');
      setSelectedMultiMosqueIds([]);
      return;
    }
    if (!selectedSingleMosqueId || !mosqueById.has(selectedSingleMosqueId)) {
      setSelectedSingleMosqueId(activeMosques[0].id);
    }
    setSelectedMultiMosqueIds((prev) => {
      const valid = prev.filter((id) => mosqueById.has(id));
      return valid.length > 0 ? valid : [activeMosques[0].id];
    });
  }, [open, lockedMosqueId, activeMosques, mosqueById, selectedSingleMosqueId]);

  const isComplexWideRole =
    targetRole === 'complex_manager' ||
    targetRole === 'edu_supervisor' ||
    targetRole === 'admin_supervisor';

  const isSingleMosqueOnly = targetRole === 'student';

  const effectiveMosqueIds = useMemo(() => {
    if (isComplexWideRole) return [];
    if (lockedMosqueId) return [lockedMosqueId];
    if (isSingleMosqueOnly) {
      return selectedSingleMosqueId ? [selectedSingleMosqueId] : [];
    }
    if (targetRole === 'display') {
      return selectedSingleMosqueId ? [selectedSingleMosqueId] : [];
    }
    return selectedMultiMosqueIds;
  }, [
    isComplexWideRole,
    lockedMosqueId,
    isSingleMosqueOnly,
    selectedSingleMosqueId,
    targetRole,
    selectedMultiMosqueIds,
  ]);

  const effectiveMosqueLabel = useMemo(() => {
    if (isComplexWideRole) return 'جميع مساجد المجمع';
    if (effectiveMosqueIds.length === 0) {
      return targetRole === 'display' ? 'جميع مساجد المجمع' : 'لم يُحدد مسجد';
    }
    return effectiveMosqueIds
      .map((id) => mosqueById.get(id)?.name)
      .filter(Boolean)
      .join('، ');
  }, [isComplexWideRole, effectiveMosqueIds, targetRole, mosqueById]);

  const scopeSignature = `${activeComplexId}::${targetRole}::${effectiveMosqueIds.slice().sort().join(',')}`;

  useEffect(() => {
    if (!open || !activeComplexId) return;
    const needsMosque = !isComplexWideRole && targetRole !== 'display';
    if (needsMosque && effectiveMosqueIds.length === 0) {
      setRecord(null);
      setUrl('');
      setLoadErr('يرجى تحديد مسجد واحد على الأقل لتوليد الرابط.');
      return;
    }

    let cancelled = false;
    setBusy(true);
    setLoadErr(null);

    void getOrCreateSelfRegistrationLink({
      complexId: activeComplexId,
      complexName: activeComplexName,
      targetRole,
      mosqueId: effectiveMosqueIds[0] || '',
      mosqueIds: effectiveMosqueIds,
      mosqueName: effectiveMosqueLabel,
      createdById: currentUserId || null,
    }).then((res) => {
      if (cancelled) return;
      setBusy(false);
      if (res.error || !res.data) {
        setRecord(null);
        setUrl('');
        setLoadErr(res.error || 'تعذر تجهيز رابط التسجيل.');
        return;
      }
      setRecord(res.data.record);
      setUrl(res.data.url);
    });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    scopeSignature,
    activeComplexId,
    activeComplexName,
    targetRole,
    isComplexWideRole,
    effectiveMosqueIds,
    effectiveMosqueLabel,
    currentUserId,
  ]);

  const handleCopyLink = async () => {
    if (!url) return;
    try {
      await navigator.clipboard?.writeText(url);
      setCopied(true);
      onShowToast({ type: 'success', text: 'تم نسخ رابط التسجيل المباشر بنجاح.' });
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ التلقائي؛ انسخ الرابط يدوياً.' });
    }
  };

  const handleRegenerate = async () => {
    if (!activeComplexId) return;
    setBusy(true);
    const res = await getOrCreateSelfRegistrationLink({
      complexId: activeComplexId,
      complexName: activeComplexName,
      targetRole,
      mosqueId: effectiveMosqueIds[0] || '',
      mosqueIds: effectiveMosqueIds,
      mosqueName: effectiveMosqueLabel,
      createdById: currentUserId || null,
      forceRegenerate: true,
    });
    setBusy(false);
    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر تجديد الرابط.' });
      return;
    }
    setRecord(res.data.record);
    setUrl(res.data.url);
    onShowToast({ type: 'success', text: 'تم إنشاء رابط جديد وإلغاء الرابط السابق.' });
  };

  const handleToggleActive = async () => {
    if (!record || !activeComplexId) return;
    setBusy(true);
    const res = await toggleSelfRegistrationLink({
      complexId: activeComplexId,
      complexName: activeComplexName,
      targetRole,
      mosqueId: effectiveMosqueIds[0] || '',
      mosqueIds: effectiveMosqueIds,
      mosqueName: effectiveMosqueLabel,
      isActive: !record.isActive,
    });
    setBusy(false);
    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر تغيير حالة الرابط.' });
      return;
    }
    setRecord(res.data.record);
    setUrl(res.data.url);
    onShowToast({
      type: 'success',
      text: res.data.record.isActive
        ? 'تم تفعيل رابط التسجيل.'
        : 'تم إيقاف رابط التسجيل مؤقتاً.',
    });
  };

  const roleMeta = ROLE_LINK_META[targetRole] || {
    title: `رابط تسجيل ${ROLE_TO_LABEL[targetRole] || targetRole}`,
    inviteSubject: ROLE_TO_LABEL[targetRole] || targetRole,
    hint: 'يُفتح الرابط لمن يريد التسجيل في هذا الدور ضمن النطاق المحدد.',
  };

  const whatsAppInviteUrl = useMemo(() => {
    if (!url) return '';
    const scopeText =
      effectiveMosqueIds.length > 0 ? `«${effectiveMosqueLabel}»` : `مجمع «${activeComplexName}»`;
    const msg = `السلام عليكم ورحمة الله وبركاته\nندعو ${roleMeta.inviteSubject} في ${scopeText} للتسجيل المباشر عبر الرابط التالي:\n${url}`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [url, effectiveMosqueIds.length, effectiveMosqueLabel, activeComplexName, roleMeta.inviteSubject]);

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="روابط التسجيل المباشر حسب الصلاحية"
      subtitle="اختر الفئة المستهدفة ليتم توليد رابط تسجيل مخصص لها ضمن نطاق صلاحيتك"
      maxWidthClass="max-w-xl"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md hover:bg-light-surface-container-low"
        >
          إغلاق
        </button>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Step 1: Complex selector (for System Admin) */}
        {!fixedComplexId && complexes && complexes.length > 0 && (
          <div className="flex flex-col gap-1">
            <label className="font-label text-label-md text-light-on-surface">
              المجمع القرآني *
            </label>
            <AppSelect
              value={selectedComplexId}
              onChange={(val) => {
                setSelectedComplexId(val);
                setSelectedSingleMosqueId('');
                setSelectedMultiMosqueIds([]);
              }}
              options={complexes.map((c) => ({ value: c.id, label: c.name }))}
              placeholder="اختر المجمع..."
            />
          </div>
        )}

        {/* Step 2: Role selector strictly restricted to allowedRoles */}
        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-md text-light-on-surface">
            تريد إنشاء رابط التسجيل لمن؟ *
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {selectableRoles.map((r) => {
              const selected = targetRole === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => setTargetRole(r)}
                  className={`px-3 py-2.5 rounded-sm border text-right font-label text-label-md transition-colors flex items-center justify-between gap-2 ${
                    selected
                      ? 'bg-light-primary/10 border-light-primary text-light-primary font-bold'
                      : 'bg-light-surface-container-low/70 border-light-outline-variant text-light-on-surface hover:border-light-primary/60'
                  }`}
                >
                  <span className="truncate">{ROLE_TO_LABEL[r] || r}</span>
                  {selected && (
                    <span className="material-symbols-outlined text-[16px] shrink-0">
                      check_circle
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Scope (Locked Mosque, Complex-wide, or Mosque selector) */}
        {isComplexWideRole ? (
          <div className="px-3.5 py-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-body-sm text-light-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-light-primary">
              domain
            </span>
            <span>
              النطاق: <strong>عام على جميع مساجد {activeComplexName || 'المجمع'}</strong>
            </span>
          </div>
        ) : lockedMosqueId ? (
          <div className="px-3.5 py-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-body-sm text-light-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-light-primary">
              mosque
            </span>
            <span>
              المسجد المحدد لصلاحيتك: <strong>{effectiveMosqueLabel}</strong>
            </span>
          </div>
        ) : activeMosques.length === 0 ? (
          <div className="p-3 rounded-sm bg-warning-container text-on-warning-container text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">warning</span>
            <span>لا توجد مساجد مضافة في هذا المجمع حالياً.</span>
          </div>
        ) : isSingleMosqueOnly ? (
          <div className="flex flex-col gap-1">
            <label className="font-label text-label-md text-light-on-surface">
              المسجد المستهدف *
            </label>
            <AppSelect
              value={selectedSingleMosqueId}
              onChange={setSelectedSingleMosqueId}
              options={activeMosques.map((m) => ({ value: m.id, label: m.name }))}
              placeholder="اختر المسجد..."
            />
          </div>
        ) : targetRole === 'display' ? (
          <div className="flex flex-col gap-1">
            <label className="font-label text-label-md text-light-on-surface">
              نطاق شاشة العرض
            </label>
            <AppSelect
              value={selectedSingleMosqueId}
              onChange={setSelectedSingleMosqueId}
              options={[
                { value: '', label: 'عام — جميع مساجد المجمع' },
                ...activeMosques.map((m) => ({ value: m.id, label: m.name })),
              ]}
            />
          </div>
        ) : (
          <MultiMosqueSelector
            mosques={activeMosques}
            selectedMosqueIds={selectedMultiMosqueIds}
            onChangeMosqueIds={setSelectedMultiMosqueIds}
            isTeacher={false}
          />
        )}

        {/* Active link details */}
        {loadErr ? (
          <div className="p-3.5 rounded-sm bg-warning-container text-on-warning-container text-body-sm flex items-start gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">warning</span>
            <span>{loadErr}</span>
          </div>
        ) : busy && !url ? (
          <div className="py-5 text-center text-body-md text-light-on-surface-variant">
            جارٍ تجهيز {roleMeta.title}...
          </div>
        ) : url ? (
          <>
            <div className="flex items-center justify-between gap-2 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3.5 py-2.5">
              <div className="min-w-0">
                <span className="text-body-sm font-medium text-light-on-surface block truncate">
                  {roleMeta.title}
                </span>
                <span className="text-[12px] text-light-on-surface-variant block truncate">
                  النطاق: {effectiveMosqueLabel}
                </span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full font-label text-label-sm shrink-0 ${
                  record?.isActive !== false
                    ? 'bg-success-container text-on-success-container'
                    : 'bg-light-error-container text-light-on-error-container'
                }`}
              >
                {record?.isActive !== false ? 'مفعل' : 'متوقف مؤقتاً'}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="font-label text-label-md text-light-on-surface">
                الرابط المباشر للتسجيل:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={url}
                  dir="ltr"
                  onClick={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-sm"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className={`px-4 h-11 rounded-sm font-label text-label-md inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                    copied
                      ? 'bg-success text-white'
                      : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {copied ? 'check' : 'content_copy'}
                  </span>
                  <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {whatsAppInviteUrl && (
                <a
                  href={whatsAppInviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-w-[160px] min-h-[42px] px-4 py-2 rounded-sm bg-success-container text-on-success-container font-label text-label-md inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                >
                  <span className="material-symbols-outlined text-[18px]">share</span>
                  <span>إرسال عبر واتساب</span>
                </a>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleActive()}
                className="min-h-[42px] px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low font-label text-label-md disabled:opacity-60"
              >
                {record?.isActive !== false ? 'إيقاف مؤقت' : 'إعادة التفعيل'}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegenerate()}
                className="min-h-[42px] px-3.5 py-2 rounded-sm border border-light-error/35 text-light-error hover:bg-light-error-container/30 font-label text-label-md disabled:opacity-60"
              >
                تجديد الرابط
              </button>
            </div>

            <p className="text-[12px] text-light-on-surface-variant leading-relaxed">
              {roleMeta.hint}
            </p>
          </>
        ) : null}
      </div>
    </ModalShell>
  );
};
