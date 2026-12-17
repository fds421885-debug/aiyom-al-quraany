import React, { useEffect, useMemo, useState } from 'react';
import {
  categoryToRole,
  createAccount,
  createHalqaWithMembers,
  deleteAccount,
  isValidPhoneInput,
  roleToSupervisorCategory,
  smartImportScopedJsonToComplex,
  updateAccount,
} from '../services/platformService';
import {
  HalqaRecord,
  MosqueRecord,
  ROLE_TO_LABEL,
  SUPERVISOR_CATEGORY_TO_ROLE,
  SupervisorCategory,
  UserProfile,
  UserRole,
} from '../types';
import {
  downloadJsonFile,
  getCopyableJsonGuide,
  JsonImportReport,
} from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { JsonImportReportModal, JsonSchemaGuideModal } from './JsonImportModals';
import { AppSelect } from './AppSelect';
import { MultiMosqueSelector, NEW_HALQA_SENTINEL } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import { RegistrationLinkModal } from './RegistrationLinkModal';
import { formatUserMosquesLabel, getUserMosqueIds, isMultiMosqueRole } from '../utils/mosqueHelpers';

type PeopleSectionKind = 'supervisors' | 'teachers' | 'parents' | 'students';

interface ComplexPeopleTabProps {
  kind: PeopleSectionKind;
  complexId: string;
  complexName: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  members: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const SUPERVISOR_CATEGORIES: SupervisorCategory[] = [
  'مشرف تعليمي',
  'مشرف إداري',
  'منسق تعليمي',
  'إداري',
];

export const ComplexPeopleTab: React.FC<ComplexPeopleTabProps> = ({
  kind,
  complexId,
  complexName,
  mosques,
  halaqat,
  members,
  onRefresh,
  onShowToast,
}) => {
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const userById = useMemo(() => new Map(members.map((u) => [u.id, u])), [members]);

  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [studentAge, setStudentAge] = useState('');
  const [phone, setPhone] = useState('');
  const [supCategory, setSupCategory] = useState<SupervisorCategory>('مشرف تعليمي');
  const [mosqueId, setMosqueId] = useState(mosques[0]?.id || '');
  const [halqaId, setHalqaId] = useState('');
  const [createNewHalqa, setCreateNewHalqa] = useState(false);
  const [newHalqaName, setNewHalqaName] = useState('');
  const [selectedMosqueIds, setSelectedMosqueIds] = useState<string[]>(
    mosques[0]?.id ? [mosques[0].id] : []
  );
  const [teacherHalqaByMosque, setTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [newHalqaNamesByMosque, setNewHalqaNamesByMosque] = useState<Record<string, string>>({});
  const [track, setTrack] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [childrenNames, setChildrenNames] = useState('');
  const [supFilter, setSupFilter] = useState<'الكل' | SupervisorCategory>('الكل');
  const [busy, setBusy] = useState(false);
  const [regLinkModalOpen, setRegLinkModalOpen] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCat, setEditCat] = useState<SupervisorCategory>('مشرف تعليمي');
  const [editMosqueId, setEditMosqueId] = useState('');
  const [editHalqaId, setEditHalqaId] = useState('');
  const [editCreateHalqa, setEditCreateHalqa] = useState(false);
  const [editNewHalqaName, setEditNewHalqaName] = useState('');
  const [editMosqueIds, setEditMosqueIds] = useState<string[]>([]);
  const [editTeacherHalqaByMosque, setEditTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [editNewHalqaNamesByMosque, setEditNewHalqaNamesByMosque] = useState<Record<string, string>>({});
  const [editTrack, setEditTrack] = useState('');
  const [editParentPhone, setEditParentPhone] = useState('');
  const [editKids, setEditKids] = useState('');

  // Delete modal
  const [deleting, setDeleting] = useState<UserProfile | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [importReport, setImportReport] = useState<JsonImportReport | null>(null);

  useEffect(() => {
    const validIds = selectedMosqueIds.filter((id) => mosqueById.has(id));
    const nextIds =
      validIds.length > 0 ? validIds : mosques[0]?.id ? [mosques[0].id] : [];
    if (
      nextIds.length !== selectedMosqueIds.length ||
      nextIds.some((id, idx) => id !== selectedMosqueIds[idx])
    ) {
      setSelectedMosqueIds(nextIds);
    }
    if (kind === 'teachers') {
      setTeacherHalqaByMosque((prev) => {
        let changed = false;
        const next: Record<string, string> = { ...prev };
        for (const mid of nextIds) {
          const cur = next[mid];
          const validCur =
            cur === NEW_HALQA_SENTINEL ||
            halaqat.some((h) => h.id === cur && h.mosqueId === mid && !h.teacherId);
          if (!validCur) {
            const firstH = halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
            next[mid] = firstH?.id || NEW_HALQA_SENTINEL;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    const defaultM = mosqueId && mosqueById.has(mosqueId) ? mosqueId : mosques[0]?.id || '';
    if (defaultM !== mosqueId) setMosqueId(defaultM);
    if (kind === 'students') {
      const firstH = halaqat.find((h) => h.mosqueId === defaultM);
      if (!halqaId || halqaById.get(halqaId)?.mosqueId !== defaultM) {
        setHalqaId(firstH?.id || '');
        setCreateNewHalqa(Boolean(defaultM && !firstH));
      }
    }
  }, [kind, mosques, halaqat, mosqueId, halqaId, selectedMosqueIds, mosqueById, halqaById]);

  const filteredList = useMemo(() => {
    if (kind === 'supervisors') {
      const supRoles = new Set<UserRole>(Object.values(SUPERVISOR_CATEGORY_TO_ROLE));
      const allSups = members.filter((m) => supRoles.has(m.role));
      if (supFilter === 'الكل') return allSups;
      const targetRole = SUPERVISOR_CATEGORY_TO_ROLE[supFilter];
      return allSups.filter((m) => m.role === targetRole);
    }
    if (kind === 'teachers') return members.filter((m) => m.role === 'teacher');
    if (kind === 'parents') return members.filter((m) => m.role === 'parent');
    return members.filter((m) => m.role === 'student');
  }, [kind, members, supFilter]);

  const supCounts = useMemo(() => {
    return {
      edu: members.filter((m) => m.role === 'edu_supervisor').length,
      adm: members.filter((m) => m.role === 'admin_supervisor').length,
      crd: members.filter((m) => m.role === 'edu_coordinator').length,
      ops: members.filter((m) => m.role === 'admin_staff').length,
    };
  }, [members]);

  const handleAdd = async () => {
    const cleanName = name.trim();
    const cleanNid = nationalId.trim();
    if (kind === 'parents') {
      if (!cleanName || !isValidPhoneInput(phone)) {
        onShowToast({
          type: 'error',
          text: 'يرجى كتابة اسم ولي الأمر ورقم الجوال (لتسجيل الدخول).',
        });
        return;
      }
      if (cleanNid && !/^\d{10}$/.test(cleanNid)) {
        onShowToast({
          type: 'error',
          text: 'في حال إدخال رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.',
        });
        return;
      }
    } else if (!cleanName || !/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'يرجى كتابة الاسم الكامل ورقم هوية من 10 أرقام.' });
      return;
    } else if (phone.trim() && !isValidPhoneInput(phone)) {
      onShowToast({
        type: 'error',
        text: 'رقم الجوال المدخل غير صحيح. يرجى كتابته بشكل صحيح (مثال: 05XXXXXXXX).',
      });
      return;
    }

    let role: UserRole = 'student';
    if (kind === 'supervisors') role = categoryToRole(supCategory);
    else if (kind === 'teachers') role = 'teacher';
    else if (kind === 'parents') role = 'parent';

    if (kind === 'students') {
      const parsedAge = Number(studentAge);
      if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
        onShowToast({ type: 'error', text: 'عمر الطالب إلزامي (بين 4 و 80 سنة).' });
        return;
      }
      if (parentPhone.trim() && !isValidPhoneInput(parentPhone)) {
        onShowToast({ type: 'error', text: 'رقم جوال ولي الأمر المدخل غير صحيح.' });
        return;
      }
    }

    const isMulti = isMultiMosqueRole(role);
    const isStudent = role === 'student';

    if (isMulti) {
      if (selectedMosqueIds.length === 0) {
        onShowToast({ type: 'error', text: 'اختيار مسجد واحد على الأقل شرط إلزامي لهذا الدور.' });
        return;
      }
      if (role === 'teacher') {
        for (const mid of selectedMosqueIds) {
          const val = teacherHalqaByMosque[mid] || '';
          const mName = mosqueById.get(mid)?.name || 'المسجد';
          if (!val) {
            onShowToast({ type: 'error', text: `يرجى تحديد حلقة للمعلم في «${mName}».` });
            return;
          }
          if (val === NEW_HALQA_SENTINEL && !(newHalqaNamesByMosque[mid] || '').trim()) {
            onShowToast({ type: 'error', text: `يرجى كتابة اسم الحلقة الجديدة في «${mName}».` });
            return;
          }
        }
      }

      setBusy(true);
      const finalHalqaIds: string[] = [];
      const finalHalqaNames: string[] = [];
      if (role === 'teacher') {
        for (const mid of selectedMosqueIds) {
          const val = teacherHalqaByMosque[mid];
          if (val === NEW_HALQA_SENTINEL) {
            const hRes = await createHalqaWithMembers({
              complexId,
              mosqueId: mid,
              name: (newHalqaNamesByMosque[mid] || '').trim(),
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
        for (const mid of selectedMosqueIds) {
          const mObj = mosqueById.get(mid);
          if (mObj?.name) finalHalqaNames.push(mObj.name);
        }
      }

      const res = await createAccount({
        name: cleanName,
        nationalId: cleanNid,
        age: null,
        phone,
        role,
        roleTitle: ROLE_TO_LABEL[role],
        complexId,
        assignedComplex: complexName,
        mosqueId: selectedMosqueIds[0] || null,
        mosqueIds: selectedMosqueIds,
        halqaId: role === 'teacher' ? finalHalqaIds[0] || null : null,
        halqaIds: role === 'teacher' ? finalHalqaIds : null,
        halqaName: finalHalqaNames.length > 0 ? finalHalqaNames.join('، ') : null,
      });
      setBusy(false);

      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }

      setName('');
      setNationalId('');
      setStudentAge('');
      setPhone('');
      setNewHalqaName('');
      setNewHalqaNamesByMosque({});
      await onRefresh();
      onShowToast({ type: 'success', text: `تمت إضافة «${cleanName}» بنجاح.` });
      return;
    }

    if (isStudent && !mosqueId) {
      onShowToast({ type: 'error', text: 'اختيار المسجد شرط إلزامي لهذا الدور.' });
      return;
    }
    if (isStudent) {
      if (createNewHalqa) {
        if (!newHalqaName.trim()) {
          onShowToast({ type: 'error', text: 'يرجى كتابة اسم الحلقة الجديدة.' });
          return;
        }
      } else if (!halqaId) {
        onShowToast({ type: 'error', text: 'إلحاق الطالب بمسجد وحلقة شرط إلزامي.' });
        return;
      }
    }

    setBusy(true);
    let targetHalqaId: string | null = isStudent ? halqaId || null : null;
    let targetHalqaName: string | null =
      isStudent && targetHalqaId ? halqaById.get(targetHalqaId)?.name || null : null;

    if (isStudent && createNewHalqa && mosqueId) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId,
        name: newHalqaName.trim(),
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

    const res = await createAccount({
      name: cleanName,
      nationalId: cleanNid,
      age: kind === 'students' ? Number(studentAge) : null,
      phone,
      parentPhone: kind === 'students' ? parentPhone.trim() : undefined,
      role,
      roleTitle: ROLE_TO_LABEL[role],
      complexId,
      assignedComplex: complexName,
      mosqueId: isStudent ? mosqueId : null,
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
      track: kind === 'students' ? track.trim() || '5 أجزاء' : null,
      childrenNames: kind === 'parents' ? childrenNames.trim() || '—' : null,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setName('');
    setNationalId('');
    setStudentAge('');
    setPhone('');
    setNewHalqaName('');
    setTrack('');
    setParentPhone('');
    setChildrenNames('');
    await onRefresh();
    onShowToast({ type: 'success', text: `تمت إضافة «${cleanName}» بنجاح.` });
  };

  const openEdit = (u: UserProfile) => {
    const linkedHalqa =
      (u.halqaId && halqaById.get(u.halqaId)) ||
      (u.role === 'teacher' ? halaqat.find((h) => h.teacherId === u.id) : undefined);
    const resolvedM =
      u.mosqueId || linkedHalqa?.mosqueId || mosques[0]?.id || '';
    const hasAvailH = halaqat.some((h) => h.mosqueId === resolvedM);

    const initialMosqueIds = getUserMosqueIds(u, halaqat);
    const finalMosqueIds =
      initialMosqueIds.length > 0 ? initialMosqueIds : resolvedM ? [resolvedM] : [];
    const halqaMap: Record<string, string> = {};
    if (u.role === 'teacher') {
      for (const mid of finalMosqueIds) {
        const own =
          halaqat.find(
            (h) => h.mosqueId === mid && (h.teacherId === u.id || h.id === u.halqaId)
          ) || halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
        halqaMap[mid] = own?.id || NEW_HALQA_SENTINEL;
      }
    }

    setEditing(u);
    setEditName(u.name);
    setEditNid(
      u.role === 'parent' && (u.nationalId.startsWith('05') || u.nationalId.startsWith('99'))
        ? ''
        : u.nationalId
    );
    setEditPhone(u.phone || '');
    setEditCat(roleToSupervisorCategory(u.role) || 'مشرف تعليمي');
    setEditMosqueId(resolvedM);
    setEditHalqaId(linkedHalqa?.id || u.halqaId || '');
    setEditCreateHalqa(kind === 'students' && !linkedHalqa && !hasAvailH);
    setEditNewHalqaName('');
    setEditMosqueIds(finalMosqueIds);
    setEditTeacherHalqaByMosque(halqaMap);
    setEditNewHalqaNamesByMosque({});
    setEditTrack(u.track || '');
    setEditParentPhone(u.parentPhone || '');
    setEditKids(u.childrenNames || '');
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    const cleanEditNid = editNid.trim();
    if (kind === 'parents') {
      if (!editName.trim() || !isValidPhoneInput(editPhone)) {
        onShowToast({
          type: 'error',
          text: 'يرجى كتابة اسم ولي الأمر ورقم الجوال (لتسجيل الدخول).',
        });
        return;
      }
      if (cleanEditNid && !/^\d{10}$/.test(cleanEditNid)) {
        onShowToast({
          type: 'error',
          text: 'رقم الهوية في حال إدخاله يجب أن يتكون من 10 أرقام.',
        });
        return;
      }
    } else if (!editName.trim() || !/^\d{10}$/.test(cleanEditNid)) {
      onShowToast({ type: 'error', text: 'يرجى كتابة الاسم ورقم هوية من 10 أرقام.' });
      return;
    }

    const role: UserRole =
      kind === 'supervisors' ? categoryToRole(editCat) : editing.role;
    const isMulti = isMultiMosqueRole(role);
    const isStudent = role === 'student';

    if (isMulti) {
      if (editMosqueIds.length === 0) {
        onShowToast({ type: 'error', text: 'اختيار مسجد واحد على الأقل شرط إلزامي لهذا الدور.' });
        return;
      }
      if (role === 'teacher') {
        for (const mid of editMosqueIds) {
          const val = editTeacherHalqaByMosque[mid] || '';
          const mName = mosqueById.get(mid)?.name || 'المسجد';
          if (!val) {
            onShowToast({ type: 'error', text: `يرجى تحديد حلقة للمعلم في «${mName}».` });
            return;
          }
          if (val === NEW_HALQA_SENTINEL && !(editNewHalqaNamesByMosque[mid] || '').trim()) {
            onShowToast({ type: 'error', text: `يرجى كتابة اسم الحلقة الجديدة في «${mName}».` });
            return;
          }
        }
      }

      setBusy(true);
      const finalHalqaIds: string[] = [];
      const finalHalqaNames: string[] = [];
      if (role === 'teacher') {
        for (const mid of editMosqueIds) {
          const val = editTeacherHalqaByMosque[mid];
          if (val === NEW_HALQA_SENTINEL) {
            const hRes = await createHalqaWithMembers({
              complexId,
              mosqueId: mid,
              name: (editNewHalqaNamesByMosque[mid] || '').trim(),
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
        for (const mid of editMosqueIds) {
          const mObj = mosqueById.get(mid);
          if (mObj?.name) finalHalqaNames.push(mObj.name);
        }
      }

      const res = await updateAccount(editing.id, {
        name: editName,
        nationalId: cleanEditNid,
        phone: editPhone,
        role,
        roleTitle: ROLE_TO_LABEL[role],
        mosqueId: editMosqueIds[0] || null,
        mosqueIds: editMosqueIds,
        halqaId: role === 'teacher' ? finalHalqaIds[0] || null : null,
        halqaIds: role === 'teacher' ? finalHalqaIds : null,
        halqaName: finalHalqaNames.length > 0 ? finalHalqaNames.join('، ') : null,
      });
      setBusy(false);

      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }

      setEditing(null);
      await onRefresh();
      onShowToast({ type: 'success', text: 'تم حفظ التعديلات بنجاح.' });
      return;
    }

    if (isStudent && !editMosqueId) {
      onShowToast({ type: 'error', text: 'اختيار المسجد شرط إلزامي لهذا الدور.' });
      return;
    }
    if (isStudent) {
      if (editCreateHalqa) {
        if (!editNewHalqaName.trim()) {
          onShowToast({ type: 'error', text: 'يرجى كتابة اسم الحلقة الجديدة.' });
          return;
        }
      } else if (!editHalqaId) {
        onShowToast({ type: 'error', text: 'إلحاق الطالب بمسجد وحلقة شرط إلزامي.' });
        return;
      }
    }

    setBusy(true);
    let targetHalqaId: string | null = isStudent ? editHalqaId || null : null;
    let targetHalqaName: string | null =
      isStudent && targetHalqaId ? halqaById.get(targetHalqaId)?.name || null : null;

    if (isStudent && editCreateHalqa && editMosqueId) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId: editMosqueId,
        name: editNewHalqaName.trim(),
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

    const res = await updateAccount(editing.id, {
      name: editName,
      nationalId: cleanEditNid,
      phone: editPhone,
      parentPhone: kind === 'students' ? editParentPhone.trim() : undefined,
      role,
      roleTitle: ROLE_TO_LABEL[role],
      mosqueId: isStudent ? editMosqueId : null,
      mosqueIds: isStudent && editMosqueId ? [editMosqueId] : [],
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
      track: kind === 'students' ? editTrack.trim() || '5 أجزاء' : undefined,
      childrenNames: kind === 'parents' ? editKids.trim() || '—' : undefined,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setEditing(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حفظ التعديلات بنجاح.' });
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    const res = await deleteAccount(deleting.id);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeleting(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف السجل.' });
  };

  const handleDownloadJson = () => {
    if (kind === 'supervisors') {
      downloadJsonFile(
        'supervisors.json',
        filteredList.map((u) => ({
          name: u.name,
          nationalId: u.nationalId,
          phone: u.phone || '',
          category: ROLE_TO_LABEL[u.role],
          mosques: isMultiMosqueRole(u.role) ? formatUserMosquesLabel(u, mosqueById, halaqat, '') : '',
        }))
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON للمشرفين.' });
    } else if (kind === 'teachers') {
      downloadJsonFile(
        'teachers.json',
        filteredList.map((u) => {
          const tHalaqat = halaqat.filter((h) => h.teacherId === u.id || h.id === u.halqaId);
          return {
            name: u.name,
            nationalId: u.nationalId,
            phone: u.phone || '',
            mosque: formatUserMosquesLabel(u, mosqueById, halaqat, ''),
            mosqueHalqa:
              tHalaqat.length > 0 ? tHalaqat.map((h) => h.name).join('، ') : u.halqaName || '',
          };
        })
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON للمعلمين.' });
    } else if (kind === 'parents') {
      downloadJsonFile(
        'parents.json',
        filteredList.map((u) => ({
          name: u.name,
          phone: u.phone || '',
          childrenNames: u.childrenNames || '',
        }))
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON لأولياء الأمور.' });
    } else {
      downloadJsonFile(
        'students.json',
        filteredList.map((u) => ({
          name: u.name,
          nationalId: u.nationalId,
          phone: u.phone || '',
          mosqueHalqa: u.halqaName || '',
          track: u.track || '',
          parentPhone: u.parentPhone || '',
        }))
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON للطلاب.' });
    }
  };

  const handleUploadJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      setBusy(true);
      const res = await smartImportScopedJsonToComplex(
        complexId,
        complexName,
        kind,
        parsed
      );
      setBusy(false);
      if (res.error || !res.data) {
        onShowToast({ type: 'error', text: res.error || 'تعذر استيراد البيانات.' });
        return;
      }
      await onRefresh();
      if (res.data.issues.length > 0 || res.data.exactDuplicatesRemoved > 0) {
        setImportReport(res.data);
      }
      const importedCount = res.data.importedCounts[kind];
      onShowToast({
        type: res.data.issues.length > 0 ? 'warning' : 'success',
        text: `تم استيراد ${importedCount} سجل بنجاح.`,
      });
    } catch {
      setBusy(false);
      onShowToast({ type: 'error', text: 'تعذر قراءة ملف JSON.' });
    }
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard?.writeText(getCopyableJsonGuide(kind));
      onShowToast({ type: 'success', text: 'تم نسخ شرح وبنية JSON المطلوبة لهذا القسم.' });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
    setGuideOpen(true);
  };

  const sectionTitle =
    kind === 'supervisors'
      ? 'إضافة مشرف أو منسق جديد'
      : kind === 'teachers'
      ? 'إضافة معلم جديد'
      : kind === 'parents'
      ? 'إضافة ولي أمر جديد'
      : 'إضافة طالب أو إرفاق عبر JSON';

  return (
    <div className="flex flex-col gap-6">
      {kind === 'supervisors' && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => setSupFilter('مشرف تعليمي')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'مشرف تعليمي'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">مشرف تعليمي</span>
            <strong className="font-headline text-headline-lg text-light-primary tabular-nums">
              {supCounts.edu}
            </strong>
          </button>
          <button
            type="button"
            onClick={() => setSupFilter('مشرف إداري')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'مشرف إداري'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">مشرف إداري</span>
            <strong className="font-headline text-headline-lg text-light-secondary tabular-nums">
              {supCounts.adm}
            </strong>
          </button>
          <button
            type="button"
            onClick={() => setSupFilter('منسق تعليمي')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'منسق تعليمي'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">منسق تعليمي</span>
            <strong className="font-headline text-headline-lg text-success tabular-nums">
              {supCounts.crd}
            </strong>
          </button>
          <button
            type="button"
            onClick={() => setSupFilter('إداري')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'إداري'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">إداري</span>
            <strong className="font-headline text-headline-lg text-warning tabular-nums">
              {supCounts.ops}
            </strong>
          </button>
        </section>
      )}

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">{sectionTitle}</h2>
          <div className="flex flex-wrap gap-2">
            {kind === 'supervisors' && (
              <button
                type="button"
                onClick={() => setSupFilter('الكل')}
                className={`px-3 py-1.5 rounded-sm font-label text-label-md ${
                  supFilter === 'الكل'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container text-light-on-surface'
                }`}
              >
                عرض الكل
              </button>
            )}
            {kind !== 'parents' && (
              <button
                type="button"
                onClick={() => setRegLinkModalOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-info-container text-on-info-container border border-light-primary/25 font-label text-label-md hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[16px]">link</span>
                <span>رابط التسجيل</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container font-label text-label-md hover:bg-light-surface-container-high"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>تنزيل JSON</span>
            </button>
            <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container font-label text-label-md cursor-pointer hover:bg-light-surface-container-high">
              <span className="material-symbols-outlined text-[16px]">upload</span>
              <span>رفع JSON</span>
              <input type="file" accept=".json" onChange={handleUploadJson} className="hidden" />
            </label>
            <button
              type="button"
              onClick={handleCopySchema}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-info-container text-on-info-container font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]">content_copy</span>
              <span>نسخ بنية JSON</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
          <label className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md">الاسم الكامل</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="الاسم الكامل"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          {kind !== 'parents' && (
            <label className="flex flex-col gap-1 min-w-0">
              <span className="font-label text-label-md">رقم الهوية</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                placeholder="10 أرقام"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
              />
            </label>
          )}
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md">
              {kind === 'parents'
                ? 'رقم الجوال (لتسجيل الدخول) *'
                : kind === 'students'
                ? 'جوال الطالب (اختياري)'
                : kind === 'supervisors'
                ? 'رقم الهاتف (متاح للدخول به أو بالهوية)'
                : 'رقم الجوال'}
            </span>
            <PhoneInput
              value={phone}
              onChange={setPhone}
              placeholder="05xxxxxxxx"
              required={kind === 'parents'}
            />
          </div>

          {kind === 'students' && (
            <>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-label text-label-md">جوال ولي الأمر</span>
                <PhoneInput
                  value={parentPhone}
                  onChange={setParentPhone}
                  placeholder="05xxxxxxxx"
                />
              </div>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">العمر (إلزامي) *</span>
                <input
                  type="number"
                  min={4}
                  max={80}
                  required
                  value={studentAge}
                  onChange={(e) => setStudentAge(e.target.value)}
                  placeholder="مثال: 13"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                />
              </label>
            </>
          )}

          {kind === 'supervisors' && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">الفئة</span>
              <AppSelect
                value={supCategory}
                onChange={(val) => setSupCategory(val as SupervisorCategory)}
                searchable={false}
                options={SUPERVISOR_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
          )}

          {((kind === 'supervisors' && (supCategory === 'منسق تعليمي' || supCategory === 'إداري')) ||
            kind === 'teachers') && (
            <div className="sm:col-span-2 lg:col-span-3">
              <MultiMosqueSelector
                mosques={mosques}
                selectedMosqueIds={selectedMosqueIds}
                onChangeMosqueIds={(nextIds) => {
                  setSelectedMosqueIds(nextIds);
                  if (kind === 'teachers') {
                    setTeacherHalqaByMosque((prev) => {
                      const next = { ...prev };
                      for (const mid of nextIds) {
                        if (!next[mid]) {
                          const firstH = halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
                          next[mid] = firstH?.id || NEW_HALQA_SENTINEL;
                        }
                      }
                      return next;
                    });
                  }
                }}
                isTeacher={kind === 'teachers'}
                halaqat={halaqat}
                teacherHalqaByMosque={teacherHalqaByMosque}
                onChangeTeacherHalqa={(mid, hid) =>
                  setTeacherHalqaByMosque((prev) => ({ ...prev, [mid]: hid }))
                }
                allowCreateHalqa
                newHalqaNamesByMosque={newHalqaNamesByMosque}
                onChangeNewHalqaName={(mid, n) =>
                  setNewHalqaNamesByMosque((prev) => ({ ...prev, [mid]: n }))
                }
              />
            </div>
          )}

          {kind === 'students' && (
            <>
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسجد *</span>
                <AppSelect
                  value={mosqueId}
                  onChange={(val) => {
                    setMosqueId(val);
                    const firstH = halaqat.find((h) => h.mosqueId === val);
                    setHalqaId(firstH?.id || '');
                    setCreateNewHalqa(Boolean(val && !firstH));
                  }}
                  placeholder="— اختر المسجد (إلزامي) —"
                  options={mosques.map((m) => ({ value: m.id, label: m.name }))}
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md">الحلقة *</span>
                  {mosqueId && (
                    <button
                      type="button"
                      onClick={() => setCreateNewHalqa((prev) => !prev)}
                      className="text-label-sm font-label text-light-primary hover:underline"
                    >
                      {createNewHalqa ? 'اختيار حلقة' : '+ حلقة جديدة'}
                    </button>
                  )}
                </div>
                {createNewHalqa && mosqueId ? (
                  <input
                    type="text"
                    value={newHalqaName}
                    onChange={(e) => setNewHalqaName(e.target.value)}
                    placeholder="اكتب اسم الحلقة الجديدة..."
                    className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                ) : (
                  <AppSelect
                    value={halqaId}
                    onChange={setHalqaId}
                    disabled={!mosqueId}
                    placeholder={mosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                    options={halaqat
                      .filter((h) => !mosqueId || h.mosqueId === mosqueId)
                      .map((h) => ({
                        value: h.id,
                        label: h.name,
                      }))}
                  />
                )}
              </div>
            </>
          )}

          {kind === 'students' && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">المسار (الأجزاء)</span>
              <input
                type="text"
                value={track}
                onChange={(e) => setTrack(e.target.value)}
                placeholder="10 أجزاء"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
              />
            </label>
          )}

          {kind === 'parents' && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">الأبناء المرتبطون</span>
              <input
                type="text"
                value={childrenNames}
                onChange={(e) => setChildrenNames(e.target.value)}
                placeholder="مثال: عبد الله، عمر"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
              />
            </label>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleAdd}
            className="px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
          >
            {kind === 'supervisors'
              ? 'أضف المشرف'
              : kind === 'teachers'
              ? 'أضف المعلم'
              : kind === 'parents'
              ? 'أضف ولي الأمر'
              : 'أضف الطالب'}
          </button>
        </div>
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">الاسم</th>
                {kind !== 'parents' && <th className="px-4 py-3 font-medium">رقم الهوية</th>}
                <th className="px-4 py-3 font-medium">
                  {kind === 'parents' ? 'رقم الجوال (للدخول)' : 'رقم الجوال'}
                </th>
                {kind === 'supervisors' && <th className="px-4 py-3 font-medium">الفئة</th>}
                {(kind === 'teachers' || kind === 'students') && (
                  <th className="px-4 py-3 font-medium">المسجد / الحلقة</th>
                )}
                {kind === 'students' && <th className="px-4 py-3 font-medium">المسار</th>}
                {kind === 'parents' && <th className="px-4 py-3 font-medium">الأبناء</th>}
                <th className="px-4 py-3 font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {filteredList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-light-on-surface-variant">
                    لا توجد بيانات مسجلة في هذا القسم حاليًا.
                  </td>
                </tr>
              ) : (
                filteredList.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    {kind !== 'parents' && (
                      <td className="px-4 py-3 font-mono tabular-nums">{u.nationalId}</td>
                    )}
                    <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant whitespace-nowrap" dir="ltr">
                      {u.phone || '—'}
                    </td>
                    {kind === 'supervisors' && (
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-label-md">
                            {ROLE_TO_LABEL[u.role]}
                          </span>
                          {(u.role === 'edu_coordinator' || u.role === 'coordinator' || u.role === 'admin_staff') && (
                            <span className="text-body-sm text-light-on-surface-variant">
                              {formatUserMosquesLabel(u, mosqueById, halaqat, '—')}
                            </span>
                          )}
                        </div>
                      </td>
                    )}
                    {(kind === 'teachers' || kind === 'students') && (
                      <td className="px-4 py-3 text-light-on-surface-variant">
                        {(() => {
                          if (u.role === 'teacher') {
                            const tHalaqat = halaqat.filter(
                              (h) => h.teacherId === u.id || h.id === u.halqaId
                            );
                            const mLabel = formatUserMosquesLabel(u, mosqueById, halaqat, '');
                            const hLabel =
                              tHalaqat.length > 0
                                ? tHalaqat.map((h) => h.name).join('، ')
                                : u.halqaName || '';
                            return [mLabel, hLabel].filter(Boolean).join(' — ') || 'غير محدد';
                          }
                          const hObj = u.halqaId ? halqaById.get(u.halqaId) : undefined;
                          const mId = u.mosqueId || hObj?.mosqueId;
                          const mName = mId ? mosqueById.get(mId)?.name : '';
                          const hName = hObj?.name || u.halqaName || '';
                          return [mName, hName].filter(Boolean).join(' — ') || 'غير محدد';
                        })()}
                      </td>
                    )}
                    {kind === 'students' && (
                      <td className="px-4 py-3">{u.track || '5 أجزاء'}</td>
                    )}
                    {kind === 'parents' && (
                      <td className="px-4 py-3 text-light-on-surface-variant">
                        {u.childrenNames || '—'}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="text-light-primary font-label text-label-md hover:underline"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(u)}
                          className="text-light-error font-label text-label-md hover:underline"
                        >
                          حذف
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل البيانات
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-light-outline-variant text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
                aria-label="رجوع"
              >
                <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
                <span>رجوع</span>
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">الاسم</span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              {kind !== 'parents' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">رقم الهوية</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={editNid}
                    onChange={(e) => setEditNid(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                  />
                </label>
              )}
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  {kind === 'parents' ? 'رقم الجوال (لتسجيل الدخول) *' : 'رقم الجوال'}
                </span>
                <PhoneInput
                  value={editPhone}
                  onChange={setEditPhone}
                  placeholder="05xxxxxxxx"
                  required={kind === 'parents'}
                />
              </div>

              {kind === 'supervisors' && (
                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-md">الفئة</span>
                  <AppSelect
                    value={editCat}
                    onChange={(val) => setEditCat(val as SupervisorCategory)}
                    searchable={false}
                    options={SUPERVISOR_CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                </div>
              )}

              {((kind === 'supervisors' && (editCat === 'منسق تعليمي' || editCat === 'إداري')) ||
                kind === 'teachers') && (
                <MultiMosqueSelector
                  mosques={mosques}
                  selectedMosqueIds={editMosqueIds}
                  onChangeMosqueIds={(nextIds) => {
                    setEditMosqueIds(nextIds);
                    if (kind === 'teachers') {
                      setEditTeacherHalqaByMosque((prev) => {
                        const next = { ...prev };
                        for (const mid of nextIds) {
                          if (!next[mid]) {
                            const firstH = halaqat.find(
                              (h) => h.mosqueId === mid && (!h.teacherId || h.teacherId === editing?.id)
                            );
                            next[mid] = firstH?.id || NEW_HALQA_SENTINEL;
                          }
                        }
                        return next;
                      });
                    }
                  }}
                  isTeacher={kind === 'teachers'}
                  halaqat={halaqat}
                  teacherHalqaByMosque={editTeacherHalqaByMosque}
                  onChangeTeacherHalqa={(mid, hid) =>
                    setEditTeacherHalqaByMosque((prev) => ({ ...prev, [mid]: hid }))
                  }
                  allowCreateHalqa
                  newHalqaNamesByMosque={editNewHalqaNamesByMosque}
                  onChangeNewHalqaName={(mid, n) =>
                    setEditNewHalqaNamesByMosque((prev) => ({ ...prev, [mid]: n }))
                  }
                  editingTeacherId={editing?.id}
                />
              )}

              {kind === 'students' && (
                <>
                  <div className="flex flex-col gap-1">
                    <span className="font-label text-label-md">المسجد *</span>
                    <AppSelect
                      value={editMosqueId}
                      onChange={(val) => {
                        setEditMosqueId(val);
                        const firstH = halaqat.find((h) => h.mosqueId === val);
                        setEditHalqaId(firstH?.id || '');
                        setEditCreateHalqa(Boolean(val && !firstH));
                      }}
                      placeholder="— اختر المسجد (إلزامي) —"
                      options={mosques.map((m) => ({ value: m.id, label: m.name }))}
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md">الحلقة *</span>
                      {editMosqueId && (
                        <button
                          type="button"
                          onClick={() => setEditCreateHalqa((prev) => !prev)}
                          className="text-label-sm font-label text-light-primary hover:underline"
                        >
                          {editCreateHalqa ? 'اختيار من الحلقات الحالية' : '+ إنشاء حلقة جديدة'}
                        </button>
                      )}
                    </div>
                    {editCreateHalqa && editMosqueId ? (
                      <input
                        type="text"
                        value={editNewHalqaName}
                        onChange={(e) => setEditNewHalqaName(e.target.value)}
                        placeholder="اكتب اسم الحلقة الجديدة..."
                        className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-md"
                      />
                    ) : (
                      <AppSelect
                        value={editHalqaId}
                        onChange={setEditHalqaId}
                        disabled={!editMosqueId}
                        placeholder={editMosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                        options={halaqat
                          .filter((h) => !editMosqueId || h.mosqueId === editMosqueId)
                          .map((h) => ({
                            value: h.id,
                            label: h.name,
                          }))}
                      />
                    )}
                  </div>
                </>
              )}

              {kind === 'students' && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">المسار (الأجزاء)</span>
                    <input
                      type="text"
                      value={editTrack}
                      onChange={(e) => setEditTrack(e.target.value)}
                      className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                    />
                  </label>
                  <div className="flex flex-col gap-1">
                    <span className="font-label text-label-md">
                      جوال ولي الأمر (لتسجيل دخوله وتفعيل حسابه تلقائياً)
                    </span>
                    <PhoneInput
                      value={editParentPhone}
                      onChange={setEditParentPhone}
                      placeholder="05xxxxxxxx"
                    />
                  </div>
                </>
              )}

              {kind === 'parents' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">الأبناء المرتبطون</span>
                  <input
                    type="text"
                    value={editKids}
                    onChange={(e) => setEditKids(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveEdit}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
              >
                حفظ التعديلات
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleting}
        description={`هل أنت متأكد من حذف «${deleting?.name || ''}»؟`}
        isBusy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />

      <JsonSchemaGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        allowScopeSelect={false}
        initialScope={kind}
        onShowToast={onShowToast}
      />

      <JsonImportReportModal
        report={importReport}
        onClose={() => setImportReport(null)}
        onShowToast={onShowToast}
      />

      {kind !== 'parents' && (
        <RegistrationLinkModal
          open={regLinkModalOpen}
          onClose={() => setRegLinkModalOpen(false)}
          allowedRoles={[
            'edu_supervisor',
            'admin_supervisor',
            'edu_coordinator',
            'admin_staff',
            'teacher',
            'student',
            'display',
          ]}
          defaultRole={
            kind === 'teachers'
              ? 'teacher'
              : kind === 'students'
                ? 'student'
                : 'edu_supervisor'
          }
          complexId={complexId}
          complexName={complexName}
          mosques={mosques}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};
