import React, { useMemo, useState } from 'react';
import {
  createAccount,
  createHalqaWithMembers,
  deleteAccount,
  isUserOnlineAt,
  isValidPhoneInput,
  updateAccount,
} from '../services/platformService';
import { HalqaRecord, MosqueRecord, ROLE_TO_LABEL, UserProfile, UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';
import { MultiMosqueSelector, NEW_HALQA_SENTINEL } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import { RegistrationLinkModal } from './RegistrationLinkModal';
import {
  formatUserMosquesLabel,
  getUserMosqueIds,
  isMultiMosqueRole,
  userBelongsToMosque,
} from '../utils/mosqueHelpers';

interface ScopedAccountsManagerProps {
  complexId: string;
  complexName: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  currentUserId: string;
  allowedRoles: UserRole[];
  /** When set (e.g. admin_staff or edu_coordinator), restricts all CRUD to this mosque only. */
  lockedMosqueId?: string | null;
  nowMs?: number;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const ROLE_META: Record<
  string,
  { label: string; plural: string; icon: string; badgeClass: string }
> = {
  student: {
    label: 'طالب',
    plural: 'الطلاب',
    icon: 'school',
    badgeClass: 'bg-info-container text-on-info-container',
  },
  teacher: {
    label: 'معلم',
    plural: 'المعلمون',
    icon: 'menu_book',
    badgeClass: 'bg-success-container text-on-success-container',
  },
  admin_staff: {
    label: 'إداري',
    plural: 'الإداريون',
    icon: 'badge',
    badgeClass: 'bg-warning-container text-on-warning-container',
  },
  edu_coordinator: {
    label: 'منسق تعليمي',
    plural: 'المنسقون التعليميون',
    icon: 'co_present',
    badgeClass: 'bg-light-primary/15 text-light-primary',
  },
  display: {
    label: 'العارض',
    plural: 'شاشات العرض',
    icon: 'cast',
    badgeClass: 'bg-info-container text-on-info-container',
  },
};

export const ScopedAccountsManager: React.FC<ScopedAccountsManagerProps> = ({
  complexId,
  complexName,
  mosques,
  halaqat,
  users,
  currentUserId,
  allowedRoles,
  lockedMosqueId,
  nowMs,
  onRefresh,
  onShowToast,
}) => {
  const allowedSet = useMemo(() => new Set<UserRole>(allowedRoles), [allowedRoles]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [mosqueFilter, setMosqueFilter] = useState(lockedMosqueId || '');
  const [busy, setBusy] = useState(false);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [regLinkModalOpen, setRegLinkModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [formRole, setFormRole] = useState<UserRole>(allowedRoles[0] || 'student');
  const [formName, setFormName] = useState('');
  const [formNationalId, setFormNationalId] = useState('');
  const [formAge, setFormAge] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formParentPhone, setFormParentPhone] = useState('');
  const [formParentNid, setFormParentNid] = useState('');
  const [formMosqueId, setFormMosqueId] = useState(lockedMosqueId || mosques[0]?.id || '');
  const [formHalqaId, setFormHalqaId] = useState('');
  const [formCreateHalqa, setFormCreateHalqa] = useState(false);
  const [formNewHalqaName, setFormNewHalqaName] = useState('');
  const [formMosqueIds, setFormMosqueIds] = useState<string[]>(
    lockedMosqueId ? [lockedMosqueId] : mosques[0]?.id ? [mosques[0].id] : []
  );
  const [formTeacherHalqaByMosque, setFormTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [formNewHalqaNamesByMosque, setFormNewHalqaNamesByMosque] = useState<Record<string, string>>({});
  const [formTrack, setFormTrack] = useState('');

  // Delete modal
  const [deletingUser, setDeletingUser] = useState<UserProfile | null>(null);

  const normalizeRole = (r: UserRole): UserRole =>
    r === 'coordinator' ? 'edu_coordinator' : r;

  const isRoleAllowed = (r: UserRole): boolean => allowedSet.has(normalizeRole(r));

  const scopedUsers = useMemo(() => {
    return users.filter((u) => {
      if (!isRoleAllowed(u.role)) return false;
      if (lockedMosqueId) {
        if (!userBelongsToMosque(u, lockedMosqueId, halaqat)) return false;
      }
      return true;
    });
  }, [users, allowedSet, lockedMosqueId, halaqat]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedUsers.filter((u) => {
      const nr = normalizeRole(u.role);
      if (roleFilter !== 'all' && nr !== roleFilter) return false;
      if (!lockedMosqueId && mosqueFilter) {
        if (!userBelongsToMosque(u, mosqueFilter, halaqat)) return false;
      }
      if (!q) return true;
      const mName = formatUserMosquesLabel(u, mosqueById, halaqat, '');
      const tHalaqatNames =
        nr === 'teacher'
          ? halaqat
              .filter((h) => h.teacherId === u.id || h.id === u.halqaId)
              .map((h) => h.name)
              .join(' ')
          : '';
      const hName =
        tHalaqatNames || (u.halqaId ? halqaById.get(u.halqaId)?.name : u.halqaName) || '';
      return (
        u.name.toLowerCase().includes(q) ||
        u.nationalId.includes(q) ||
        (u.phone || '').includes(q) ||
        (u.parentPhone || '').includes(q) ||
        mName.toLowerCase().includes(q) ||
        hName.toLowerCase().includes(q)
      );
    });
  }, [scopedUsers, search, roleFilter, mosqueFilter, lockedMosqueId, mosqueById, halqaById, halaqat]);

  const roleCounts = useMemo(() => {
    const map = new Map<UserRole, { total: number; online: number }>();
    for (const r of allowedRoles) {
      map.set(r, { total: 0, online: 0 });
    }
    for (const u of scopedUsers) {
      const nr = normalizeRole(u.role);
      const entry = map.get(nr);
      if (entry) {
        entry.total += 1;
        if (isUserOnlineAt(u, nowMs)) entry.online += 1;
      }
    }
    return map;
  }, [scopedUsers, allowedRoles, nowMs]);

  const availableHalaqatForForm = useMemo(() => {
    const targetM = lockedMosqueId || formMosqueId;
    if (!targetM) return halaqat;
    return halaqat.filter((h) => h.mosqueId === targetM);
  }, [halaqat, formMosqueId, lockedMosqueId]);

  const openCreateModal = (defaultRole?: UserRole) => {
    const r = defaultRole && isRoleAllowed(defaultRole) ? defaultRole : allowedRoles[0];
    const defaultMosque = lockedMosqueId || mosques[0]?.id || '';
    const firstHalqa =
      r === 'teacher'
        ? halaqat.find((h) => h.mosqueId === defaultMosque && !h.teacherId)
        : halaqat.find((h) => h.mosqueId === defaultMosque);
    setEditingUser(null);
    setFormRole(r);
    setFormName('');
    setFormNationalId('');
    setFormAge('');
    setFormPhone('');
    setFormParentPhone('');
    setFormParentNid('');
    setFormMosqueId(defaultMosque);
    setFormMosqueIds(defaultMosque ? [defaultMosque] : []);
    setFormHalqaId(r === 'student' || r === 'teacher' ? firstHalqa?.id || '' : '');
    setFormTeacherHalqaByMosque(
      r === 'teacher' && defaultMosque
        ? { [defaultMosque]: firstHalqa?.id || NEW_HALQA_SENTINEL }
        : {}
    );
    setFormNewHalqaNamesByMosque({});
    setFormCreateHalqa((r === 'student' || r === 'teacher') && Boolean(defaultMosque && !firstHalqa));
    setFormNewHalqaName('');
    setFormTrack('');
    setModalOpen(true);
  };

  const openEditModal = (u: UserProfile) => {
    if (!isRoleAllowed(u.role)) {
      onShowToast({ type: 'error', text: 'لا تملك صلاحية تعديل هذا النوع من الحسابات.' });
      return;
    }
    const nr = normalizeRole(u.role);
    const resolvedMosque =
      lockedMosqueId ||
      u.mosqueId ||
      (u.halqaId ? halqaById.get(u.halqaId)?.mosqueId : '') ||
      mosques[0]?.id ||
      '';
    const linkedHalqa =
      (nr === 'teacher'
        ? halaqat.find(
            (h) =>
              h.mosqueId === resolvedMosque &&
              (h.teacherId === u.id || (u.halqaId && h.id === u.halqaId))
          )
        : u.halqaId
        ? halqaById.get(u.halqaId)
        : undefined) || undefined;
    const hasAvailHalqa =
      nr === 'teacher'
        ? halaqat.some((h) => h.mosqueId === resolvedMosque && (!h.teacherId || h.teacherId === u.id))
        : halaqat.some((h) => h.mosqueId === resolvedMosque);

    const existingMosqueIds = getUserMosqueIds(u, halaqat);
    const initialMosqueIds =
      existingMosqueIds.length > 0
        ? existingMosqueIds
        : resolvedMosque
        ? [resolvedMosque]
        : [];
    const halqaMap: Record<string, string> = {};
    if (nr === 'teacher') {
      for (const mid of initialMosqueIds) {
        const own =
          halaqat.find(
            (h) => h.mosqueId === mid && (h.teacherId === u.id || h.id === u.halqaId)
          ) || halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
        halqaMap[mid] = own?.id || NEW_HALQA_SENTINEL;
      }
    }

    setEditingUser(u);
    setFormRole(nr);
    setFormName(u.name);
    setFormNationalId(
      nr === 'parent' &&
        (u.nationalId.startsWith('05') || u.nationalId.startsWith('99'))
        ? ''
        : u.nationalId
    );
    setFormAge(typeof u.age === 'number' ? String(u.age) : '');
    setFormPhone(u.phone || '');
    setFormParentPhone(u.parentPhone || '');
    setFormParentNid(u.parentNationalId || '');
    setFormMosqueId(resolvedMosque);
    setFormMosqueIds(initialMosqueIds);
    setFormHalqaId(linkedHalqa?.id || (lockedMosqueId ? '' : u.halqaId || ''));
    setFormTeacherHalqaByMosque(halqaMap);
    setFormNewHalqaNamesByMosque({});
    setFormCreateHalqa((nr === 'student' || nr === 'teacher') && !linkedHalqa && !hasAvailHalqa);
    setFormNewHalqaName('');
    setFormTrack(u.track || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRoleAllowed(formRole)) {
      onShowToast({ type: 'error', text: 'لا تملك صلاحية إنشاء أو تعديل هذا الدور.' });
      return;
    }

    const cleanName = formName.trim();
    const cleanNid = formNationalId.replace(/\D/g, '').trim();
    if (!cleanName) {
      onShowToast({ type: 'error', text: 'يرجى كتابة الاسم الكامل.' });
      return;
    }
    if (formRole === 'parent') {
      if (!isValidPhoneInput(formPhone)) {
        onShowToast({
          type: 'error',
          text: 'رقم الجوال إلزامي لولي الأمر (لتسجيل الدخول به).',
        });
        return;
      }
      if (cleanNid && !/^\d{10}$/.test(cleanNid)) {
        onShowToast({
          type: 'error',
          text: 'في حال إدخال رقم الهوية يجب أن يتكون من 10 أرقام.',
        });
        return;
      }
    } else if (!/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' });
      return;
    }

    if (formRole !== 'parent' && formPhone.trim() && !isValidPhoneInput(formPhone)) {
      onShowToast({
        type: 'error',
        text: 'رقم الجوال المدخل غير صحيح. يرجى كتابته بشكل صحيح (مثال: 05XXXXXXXX).',
      });
      return;
    }

    if (cleanNid) {
      const dupNid = users.find((u) => u.id !== editingUser?.id && u.nationalId === cleanNid);
      if (dupNid) {
        onShowToast({
          type: 'error',
          text: `رقم الهوية (${cleanNid}) مسجل مسبقاً لحساب آخر (${dupNid.name}).`,
        });
        return;
      }
    }

    let parsedAge: number | null = null;
    if (formRole === 'student') {
      const n = Number(formAge);
      if (!Number.isFinite(n) || n < 4 || n > 80) {
        onShowToast({
          type: 'error',
          text: 'عمر الطالب إلزامي ويجب أن يكون بين 4 و 80 سنة.',
        });
        return;
      }
      parsedAge = Math.round(n);

      if (formParentPhone.trim() && !isValidPhoneInput(formParentPhone)) {
        onShowToast({
          type: 'error',
          text: 'رقم جوال ولي الأمر غير صحيح. يرجى كتابته بشكل صحيح (مثال: 05XXXXXXXX).',
        });
        return;
      }
      const cleanParentNid = formParentNid.replace(/\D/g, '').trim();
      if (cleanParentNid && !/^\d{10}$/.test(cleanParentNid)) {
        onShowToast({
          type: 'error',
          text: 'في حال إدخال رقم هوية ولي الأمر يجب أن يتكون من 10 أرقام صحيحة.',
        });
        return;
      }
    }

    const isMulti = isMultiMosqueRole(formRole);
    const needsMosque = isMulti || formRole === 'student';
    const isHalqaRole = formRole === 'student' || formRole === 'teacher';

    // Unlocked multi-mosque save path (supervisors)
    if (!lockedMosqueId && isMulti) {
      if (formMosqueIds.length === 0) {
        onShowToast({ type: 'error', text: 'اختيار مسجد واحد على الأقل شرط إلزامي لهذا الدور.' });
        return;
      }
      if (formRole === 'teacher') {
        for (const mid of formMosqueIds) {
          const val = formTeacherHalqaByMosque[mid] || '';
          const mName = mosqueById.get(mid)?.name || 'المسجد';
          if (!val) {
            onShowToast({ type: 'error', text: `يرجى تحديد حلقة للمعلم في «${mName}».` });
            return;
          }
          if (val === NEW_HALQA_SENTINEL && !(formNewHalqaNamesByMosque[mid] || '').trim()) {
            onShowToast({ type: 'error', text: `يرجى كتابة اسم الحلقة الجديدة في «${mName}».` });
            return;
          }
        }
      }

      setBusy(true);
      const finalHalqaIds: string[] = [];
      const finalHalqaNames: string[] = [];
      if (formRole === 'teacher') {
        for (const mid of formMosqueIds) {
          const val = formTeacherHalqaByMosque[mid];
          if (val === NEW_HALQA_SENTINEL) {
            const hRes = await createHalqaWithMembers({
              complexId,
              mosqueId: mid,
              name: (formNewHalqaNamesByMosque[mid] || '').trim(),
              teacherId: null,
              studentIds: [],
            });
            if (hRes.error || !hRes.data) {
              setBusy(false);
              onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
              return;
            }
            finalHalqaIds.push(hRes.data.id);
            finalHalqaNames.push(hRes.data.name);
          } else {
            finalHalqaIds.push(val);
            const hObj = halqaById.get(val);
            if (hObj?.name) finalHalqaNames.push(hObj.name);
          }
        }
      } else {
        for (const mid of formMosqueIds) {
          const mObj = mosqueById.get(mid);
          if (mObj?.name) finalHalqaNames.push(mObj.name);
        }
      }

      if (editingUser) {
        const res = await updateAccount(editingUser.id, {
          name: cleanName,
          nationalId: cleanNid,
          role: formRole,
          roleTitle: ROLE_TO_LABEL[formRole] || formRole,
          phone: formPhone.trim(),
          mosqueId: formMosqueIds[0] || null,
          mosqueIds: formMosqueIds,
          halqaId: formRole === 'teacher' ? finalHalqaIds[0] || null : null,
          halqaIds: formRole === 'teacher' ? finalHalqaIds : null,
          halqaName: finalHalqaNames.length > 0 ? finalHalqaNames.join('، ') : null,
        });
        setBusy(false);
        if (res.error) {
          onShowToast({ type: 'error', text: res.error });
          return;
        }
        setModalOpen(false);
        await onRefresh();
        onShowToast({ type: 'success', text: `تم تحديث حساب «${cleanName}» بنجاح.` });
      } else {
        const res = await createAccount({
          name: cleanName,
          nationalId: cleanNid,
          role: formRole,
          roleTitle: ROLE_TO_LABEL[formRole] || formRole,
          phone: formPhone.trim(),
          complexId,
          assignedComplex: complexName,
          mosqueId: formMosqueIds[0] || null,
          mosqueIds: formMosqueIds,
          halqaId: formRole === 'teacher' ? finalHalqaIds[0] || null : null,
          halqaIds: formRole === 'teacher' ? finalHalqaIds : null,
          halqaName: finalHalqaNames.length > 0 ? finalHalqaNames.join('، ') : null,
        });
        setBusy(false);
        if (res.error) {
          onShowToast({ type: 'error', text: res.error });
          return;
        }
        setModalOpen(false);
        await onRefresh();
        onShowToast({ type: 'success', text: `تم إضافة حساب «${cleanName}» بنجاح.` });
      }
      return;
    }

    const effectiveMosqueId = lockedMosqueId || formMosqueId || null;

    if (needsMosque && !effectiveMosqueId) {
      onShowToast({ type: 'error', text: 'اختيار المسجد شرط إلزامي لهذا الدور.' });
      return;
    }
    if (isHalqaRole) {
      if (formCreateHalqa) {
        if (!formNewHalqaName.trim()) {
          onShowToast({ type: 'error', text: 'يرجى كتابة اسم الحلقة الجديدة.' });
          return;
        }
      } else if (!formHalqaId) {
        onShowToast({
          type: 'error',
          text:
            formRole === 'teacher'
              ? 'إلحاق المعلم بمسجد وحلقة شرط إلزامي.'
              : 'إلحاق الطالب بمسجد وحلقة شرط إلزامي.',
        });
        return;
      }
    }

    setBusy(true);
    let targetHalqaId: string | null = isHalqaRole ? formHalqaId || null : null;
    let targetHalqaName: string | null =
      isHalqaRole && targetHalqaId
        ? halqaById.get(targetHalqaId)?.name || null
        : needsMosque && effectiveMosqueId
        ? mosqueById.get(effectiveMosqueId)?.name || null
        : null;

    if (isHalqaRole && formCreateHalqa && effectiveMosqueId) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId: effectiveMosqueId,
        name: formNewHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setBusy(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      targetHalqaName = hRes.data.name;
    }

    if (editingUser) {
      // Preserve other mosques & halaqat if editing a multi-mosque user from a locked-mosque workspace
      const preservedOtherMosques =
        lockedMosqueId && isMultiMosqueRole(formRole)
          ? getUserMosqueIds(editingUser, halaqat).filter((id) => id !== lockedMosqueId)
          : [];
      const mergedMosqueIds = effectiveMosqueId
        ? [effectiveMosqueId, ...preservedOtherMosques]
        : preservedOtherMosques;
      const preservedOtherHalqaIds =
        lockedMosqueId && formRole === 'teacher'
          ? halaqat
              .filter(
                (h) =>
                  h.teacherId === editingUser.id && h.mosqueId && h.mosqueId !== lockedMosqueId
              )
              .map((h) => h.id)
          : [];
      const mergedHalqaIds = targetHalqaId
        ? [targetHalqaId, ...preservedOtherHalqaIds]
        : preservedOtherHalqaIds;
      const mergedHalqaName =
        formRole === 'teacher' && mergedHalqaIds.length > 1
          ? mergedHalqaIds
              .map((hid) =>
                hid === targetHalqaId ? targetHalqaName : halqaById.get(hid)?.name
              )
              .filter(Boolean)
              .join('، ')
          : targetHalqaName;

      const res = await updateAccount(editingUser.id, {
        name: cleanName,
        nationalId: cleanNid,
        role: formRole,
        roleTitle: ROLE_TO_LABEL[formRole] || formRole,
        phone: formPhone.trim(),
        age: formRole === 'student' ? parsedAge : null,
        parentPhone: formRole === 'student' ? formParentPhone.trim() : undefined,
        parentNationalId:
          formRole === 'student' ? formParentNid.replace(/\D/g, '').trim() || null : null,
        mosqueId: effectiveMosqueId,
        mosqueIds: mergedMosqueIds,
        halqaId: targetHalqaId,
        halqaIds: formRole === 'teacher' ? mergedHalqaIds : undefined,
        halqaName: mergedHalqaName,
        track: formRole === 'student' ? formTrack.trim() || null : null,
      });
      setBusy(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      setModalOpen(false);
      await onRefresh();
      onShowToast({ type: 'success', text: `تم تحديث حساب «${cleanName}» بنجاح.` });
    } else {
      const res = await createAccount({
        name: cleanName,
        nationalId: cleanNid,
        role: formRole,
        roleTitle: ROLE_TO_LABEL[formRole] || formRole,
        phone: formPhone.trim(),
        age: formRole === 'student' ? parsedAge : null,
        parentPhone: formRole === 'student' ? formParentPhone.trim() : undefined,
        parentNationalId:
          formRole === 'student' ? formParentNid.replace(/\D/g, '').trim() || null : null,
        complexId,
        assignedComplex: complexName,
        mosqueId: effectiveMosqueId,
        mosqueIds: effectiveMosqueId ? [effectiveMosqueId] : [],
        halqaId: targetHalqaId,
        halqaIds: formRole === 'teacher' && targetHalqaId ? [targetHalqaId] : undefined,
        halqaName: targetHalqaName,
        track: formRole === 'student' ? formTrack.trim() || null : null,
      });
      setBusy(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      setModalOpen(false);
      await onRefresh();
      onShowToast({ type: 'success', text: `تم إضافة حساب «${cleanName}» بنجاح.` });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    if (!isRoleAllowed(deletingUser.role)) {
      onShowToast({ type: 'error', text: 'لا تملك صلاحية حذف هذا الحساب.' });
      setDeletingUser(null);
      return;
    }
    if (deletingUser.id === currentUserId) {
      onShowToast({ type: 'error', text: 'لا يمكنك حذف حسابك الشخصي.' });
      setDeletingUser(null);
      return;
    }
    setBusy(true);
    const res = await deleteAccount(deletingUser.id);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    const deletedName = deletingUser.name;
    setDeletingUser(null);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم حذف حساب «${deletedName}» بنجاح.` });
  };

  const lockedMosqueName = lockedMosqueId ? mosqueById.get(lockedMosqueId)?.name : null;

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Summary Cards for Allowed Roles */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {allowedRoles.map((r) => {
          const meta = ROLE_META[r] || {
            label: ROLE_TO_LABEL[r] || r,
            plural: ROLE_TO_LABEL[r] || r,
            icon: 'person',
            badgeClass: 'bg-light-surface-container-high text-light-on-surface',
          };
          const stat = roleCounts.get(r) || { total: 0, online: 0 };
          const isSelected = roleFilter === r;
          return (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(isSelected ? 'all' : r)}
              className={`text-right p-4 rounded-md border transition-colors flex flex-col gap-1.5 ${
                isSelected
                  ? 'bg-light-primary/8 border-light-primary'
                  : 'bg-light-surface-container-lowest/95 border-light-outline-variant hover:border-light-primary/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-md text-light-on-surface-variant">
                  {meta.plural}
                </span>
                <span className="material-symbols-outlined text-[20px] text-light-primary">
                  {meta.icon}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
                  {stat.total}
                </strong>
                <span className="inline-flex items-center gap-1 text-[12px] font-label text-success">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      stat.online > 0 ? 'bg-success animate-pulse' : 'bg-light-outline-variant'
                    }`}
                  />
                  <span>{stat.online} متصل</span>
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Toolbar: Search, Filters & Add Button */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث بالاسم أو الهوية أو الجوال أو الحلقة..."
                className="w-full h-10 pr-9 pl-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm focus:border-light-primary focus:outline-none"
              />
            </div>

            {!lockedMosqueId && mosques.length > 1 && (
              <div className="min-w-[180px]">
                <AppSelect
                  value={mosqueFilter}
                  onChange={setMosqueFilter}
                  placeholder="كل مساجد المجمع"
                  options={[
                    { value: '', label: 'كل مساجد المجمع' },
                    ...mosques.map((m) => ({ value: m.id, label: m.name })),
                  ]}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setRegLinkModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-sm bg-info-container text-on-info-container border border-light-primary/25 font-label text-label-md hover:opacity-90 shrink-0 flex-1 sm:flex-initial"
            >
              <span className="material-symbols-outlined text-[18px]">link</span>
              <span>رابط التسجيل</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateModal(roleFilter !== 'all' ? roleFilter : undefined)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0 flex-1 sm:flex-initial"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              <span>إضافة حساب جديد</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setRoleFilter('all')}
              className={`px-3 py-1 rounded-full font-label text-label-sm transition-colors ${
                roleFilter === 'all'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              الكل ({scopedUsers.length})
            </button>
            {allowedRoles.map((r) => {
              const meta = ROLE_META[r];
              const cnt = roleCounts.get(r)?.total ?? 0;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`px-3 py-1 rounded-full font-label text-label-sm transition-colors ${
                    roleFilter === r
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {meta?.plural || ROLE_TO_LABEL[r]} ({cnt})
                </button>
              );
            })}
          </div>

          {lockedMosqueName && (
            <span className="text-body-sm text-light-on-surface-variant">
              النطاق المسموح: <strong className="text-light-primary">{lockedMosqueName}</strong>
            </span>
          )}
        </div>
      </section>

      {/* Accounts List / Table */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        {filteredUsers.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-2 text-light-on-surface-variant">
            <span className="material-symbols-outlined text-[38px] opacity-60">manage_accounts</span>
            <p className="font-headline text-title-md text-light-on-surface">
              لا توجد حسابات مطابقة للتصفية الحالية
            </p>
            <p className="text-body-sm">
              يمكنك إضافة حساب جديد عبر زر «إضافة حساب جديد» في الأعلى.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-light-surface-container-low border-b border-light-outline-variant text-label-sm font-label text-light-on-surface-variant">
                  <th className="py-3 px-4">الاسم والحالة</th>
                  <th className="py-3 px-3">رقم الهوية</th>
                  <th className="py-3 px-3">الدور</th>
                  <th className="py-3 px-3">المسجد / الحلقة</th>
                  <th className="py-3 px-3">الجوال</th>
                  <th className="py-3 px-4 text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/60 text-body-sm">
                {filteredUsers.map((u) => {
                  const nr = normalizeRole(u.role);
                  const meta = ROLE_META[nr];
                  const mName = lockedMosqueId
                    ? mosqueById.get(lockedMosqueId)?.name || '—'
                    : formatUserMosquesLabel(u, mosqueById, halaqat, '—');
                  const teacherHalaqat =
                    nr === 'teacher'
                      ? halaqat.filter(
                          (h) =>
                            (h.teacherId === u.id || h.id === u.halqaId) &&
                            (!lockedMosqueId || h.mosqueId === lockedMosqueId)
                        )
                      : [];
                  const hName =
                    teacherHalaqat.length > 0
                      ? teacherHalaqat.map((h) => h.name).join('، ')
                      : (u.halqaId ? halqaById.get(u.halqaId)?.name : null) || u.halqaName || '';
                  const canDelete = u.id !== currentUserId;
                  const isOnline = isUserOnlineAt(u, nowMs);

                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-light-surface-container-low/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isOnline ? 'bg-success animate-pulse' : 'bg-light-outline-variant'
                            }`}
                            title={isOnline ? 'متصل الآن' : 'غير متصل'}
                          />
                          <div className="min-w-0">
                            <strong className="text-light-on-surface font-medium block truncate">
                              {u.name}
                              {nr === 'student' && u.age ? (
                                <span className="text-[12px] font-normal text-light-on-surface-variant mr-1.5">
                                  ({u.age} سنة)
                                </span>
                              ) : null}
                            </strong>
                            <span className="text-[11px] text-light-on-surface-variant">
                              {isOnline ? 'متصل الآن' : 'غير متصل'}
                              {nr === 'student' && u.track ? ` • ${u.track}` : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-light-on-surface" dir="ltr">
                        {nr === 'parent' &&
                        (u.nationalId.startsWith('05') || u.nationalId.startsWith('99')) ? (
                          <span className="font-sans text-[12px] text-light-on-surface-variant">
                            دخول بالجوال
                          </span>
                        ) : (
                          u.nationalId
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full font-label text-[12px] ${
                            meta?.badgeClass || 'bg-light-surface-container-high text-light-on-surface'
                          }`}
                        >
                          {meta?.label || ROLE_TO_LABEL[nr] || nr}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-light-on-surface-variant">
                        <span className="block text-light-on-surface">{mName}</span>
                        {hName && <span className="text-[12px]">{hName}</span>}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-light-on-surface-variant" dir="ltr">
                        {u.phone || u.parentPhone || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary text-light-on-surface font-label text-[12px]"
                          >
                            <span className="material-symbols-outlined text-[15px]">edit</span>
                            <span>تعديل</span>
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeletingUser(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-light-error/30 text-light-error hover:bg-light-error-container/40 font-label text-[12px]"
                            >
                              <span className="material-symbols-outlined text-[15px]">delete</span>
                              <span>حذف</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Create / Edit Account Modal */}
      <ModalShell
        open={modalOpen}
        onClose={() => !busy && setModalOpen(false)}
        title={editingUser ? `تعديل حساب: ${editingUser.name}` : 'إضافة حساب جديد'}
        subtitle={
          lockedMosqueName
            ? `ضمن ${lockedMosqueName} — الصلاحيات المتاحة: ${allowedRoles
                .map((r) => ROLE_META[r]?.plural || ROLE_TO_LABEL[r])
                .join(' و ')}`
            : `ضمن ${complexName} — الصلاحيات المتاحة: ${allowedRoles
                .map((r) => ROLE_META[r]?.plural || ROLE_TO_LABEL[r])
                .join('، ')}`
        }
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSave} noValidate className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md text-light-on-surface">نوع الحساب *</span>
            <AppSelect
              value={formRole}
              onChange={(val) => {
                const nextRole = val as UserRole;
                setFormRole(nextRole);
                const targetM = lockedMosqueId || formMosqueId || mosques[0]?.id || '';
                if (!formMosqueId && targetM) setFormMosqueId(targetM);
                if (formMosqueIds.length === 0 && targetM) setFormMosqueIds([targetM]);
                if (nextRole === 'teacher' || nextRole === 'student') {
                  const firstH =
                    nextRole === 'teacher'
                      ? halaqat.find((h) => h.mosqueId === targetM && (!h.teacherId || h.teacherId === editingUser?.id))
                      : halaqat.find((h) => h.mosqueId === targetM);
                  setFormHalqaId(firstH?.id || '');
                  setFormCreateHalqa(Boolean(targetM && !firstH));
                  if (nextRole === 'teacher') {
                    const targets = formMosqueIds.length > 0 ? formMosqueIds : targetM ? [targetM] : [];
                    const map: Record<string, string> = {};
                    for (const mid of targets) {
                      const fh = halaqat.find(
                        (h) => h.mosqueId === mid && (!h.teacherId || h.teacherId === editingUser?.id)
                      );
                      map[mid] = fh?.id || NEW_HALQA_SENTINEL;
                    }
                    setFormTeacherHalqaByMosque(map);
                  }
                } else {
                  setFormCreateHalqa(false);
                }
              }}
              placeholder="اختر الدور"
              options={allowedRoles.map((r) => ({
                value: r,
                label: ROLE_META[r]?.label || ROLE_TO_LABEL[r] || r,
              }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">الاسم الكامل *</span>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="مثال: عبدالله محمد السعيد"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm focus:border-light-primary focus:outline-none"
              />
            </label>

            {formRole !== 'parent' ? (
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">
                  رقم الهوية (10 أرقام) *
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  dir="ltr"
                  value={formNationalId}
                  onChange={(e) => setFormNationalId(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10XXXXXXXX"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm font-mono focus:border-light-primary focus:outline-none"
                />
              </label>
            ) : (
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-label text-label-md text-light-on-surface">
                  رقم الجوال (لتسجيل الدخول) *
                </span>
                <PhoneInput
                  value={formPhone}
                  onChange={setFormPhone}
                  placeholder="05XXXXXXXX"
                  required
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {formRole === 'student' && (
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">
                  العمر (سنة) *
                </span>
                <input
                  type="number"
                  min={4}
                  max={80}
                  required
                  value={formAge}
                  onChange={(e) => setFormAge(e.target.value)}
                  placeholder="مثال: 12"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm font-mono focus:border-light-primary focus:outline-none"
                />
              </label>
            )}

            {formRole !== 'parent' && (
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-label text-label-md text-light-on-surface">
                  {formRole === 'student' ? 'جوال الطالب (اختياري)' : 'رقم الجوال'}
                </span>
                <PhoneInput
                  value={formPhone}
                  onChange={setFormPhone}
                  placeholder="05XXXXXXXX"
                />
              </div>
            )}
          </div>

          {formRole === 'student' && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                جوال ولي الأمر (يُنشئ حساب ولي الأمر تلقائياً للدخول برقم الجوال)
              </span>
              <PhoneInput
                value={formParentPhone}
                onChange={setFormParentPhone}
                placeholder="05XXXXXXXX"
              />
            </div>
          )}

          {!lockedMosqueId && isMultiMosqueRole(formRole) && (
            <MultiMosqueSelector
              mosques={mosques}
              selectedMosqueIds={formMosqueIds}
              onChangeMosqueIds={(nextIds) => {
                setFormMosqueIds(nextIds);
                if (formRole === 'teacher') {
                  setFormTeacherHalqaByMosque((prev) => {
                    const next = { ...prev };
                    for (const mid of nextIds) {
                      if (!next[mid]) {
                        const firstH = halaqat.find(
                          (h) => h.mosqueId === mid && (!h.teacherId || h.teacherId === editingUser?.id)
                        );
                        next[mid] = firstH?.id || NEW_HALQA_SENTINEL;
                      }
                    }
                    return next;
                  });
                }
              }}
              isTeacher={formRole === 'teacher'}
              halaqat={halaqat}
              teacherHalqaByMosque={formTeacherHalqaByMosque}
              onChangeTeacherHalqa={(mid, hid) =>
                setFormTeacherHalqaByMosque((prev) => ({ ...prev, [mid]: hid }))
              }
              allowCreateHalqa
              newHalqaNamesByMosque={formNewHalqaNamesByMosque}
              onChangeNewHalqaName={(mid, val) =>
                setFormNewHalqaNamesByMosque((prev) => ({ ...prev, [mid]: val }))
              }
              editingTeacherId={editingUser?.id}
            />
          )}

          {!lockedMosqueId && !isMultiMosqueRole(formRole) && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                {formRole === 'student' ? 'المسجد *' : 'المسجد'}
              </span>
              <AppSelect
                value={formMosqueId}
                onChange={(val) => {
                  setFormMosqueId(val);
                  if (formRole === 'student') {
                    const firstH = halaqat.find((h) => h.mosqueId === val);
                    setFormHalqaId(firstH?.id || '');
                    setFormCreateHalqa(Boolean(val && !firstH));
                  } else {
                    setFormHalqaId('');
                  }
                }}
                placeholder="اختر المسجد"
                options={[
                  ...(formRole === 'student'
                    ? []
                    : [{ value: '', label: '— عام على المجمع —' }]),
                  ...mosques.map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
            </div>
          )}

          {(formRole === 'student' || (lockedMosqueId && formRole === 'teacher')) && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-md text-light-on-surface">
                  الحلقة (إلزامي) *
                </span>
                {(lockedMosqueId || formMosqueId) && (
                  <button
                    type="button"
                    onClick={() => setFormCreateHalqa((prev) => !prev)}
                    className="text-label-sm font-label text-light-primary hover:underline"
                  >
                    {formCreateHalqa ? 'اختيار من الحلقات الحالية' : '+ إنشاء حلقة جديدة'}
                  </button>
                )}
              </div>
              {formCreateHalqa && (lockedMosqueId || formMosqueId) ? (
                <input
                  type="text"
                  value={formNewHalqaName}
                  onChange={(e) => setFormNewHalqaName(e.target.value)}
                  placeholder="اكتب اسم الحلقة الجديدة..."
                  className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-sm focus:outline-none"
                />
              ) : (
                <AppSelect
                  value={formHalqaId}
                  onChange={setFormHalqaId}
                  disabled={!(lockedMosqueId || formMosqueId)}
                  placeholder={
                    lockedMosqueId || formMosqueId
                      ? '— اختر الحلقة (إلزامي) —'
                      : 'اختر المسجد أولاً'
                  }
                  options={availableHalaqatForForm.map((h) => {
                    const taken =
                      formRole === 'teacher' &&
                      Boolean(h.teacherId && h.teacherId !== editingUser?.id);
                    return {
                      value: h.id,
                      label: h.name,
                      subLabel: taken
                        ? 'مرتبطة بمعلم آخر'
                        : !lockedMosqueId
                        ? mosqueById.get(h.mosqueId)?.name
                        : undefined,
                      disabled: taken,
                    };
                  })}
                />
              )}
            </div>
          )}

          {formRole === 'student' && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                المسار / المقرر (اختياري)
              </span>
              <input
                type="text"
                value={formTrack}
                onChange={(e) => setFormTrack(e.target.value)}
                placeholder="مثال: 3 أجزاء / جزء عم"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm focus:border-light-primary focus:outline-none"
              />
            </label>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-light-outline-variant">
            <button
              type="button"
              disabled={busy}
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              {busy ? 'جارٍ الحفظ...' : editingUser ? 'حفظ التعديلات' : 'إضافة الحساب'}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmModal
        open={Boolean(deletingUser)}
        description={`هل أنت متأكد من حذف حساب «${deletingUser?.name || ''}» نهائياً؟`}
        isBusy={busy}
        onCancel={() => setDeletingUser(null)}
        onConfirm={handleConfirmDelete}
      />

      <RegistrationLinkModal
        open={regLinkModalOpen}
        onClose={() => setRegLinkModalOpen(false)}
        allowedRoles={allowedRoles}
        complexId={complexId}
        complexName={complexName}
        mosques={mosques}
        lockedMosqueId={lockedMosqueId || undefined}
        currentUserId={currentUserId}
        defaultRole={roleFilter !== 'all' ? roleFilter : undefined}
        onShowToast={onShowToast}
      />
    </div>
  );
};
