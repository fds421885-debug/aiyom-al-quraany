import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  attachExistingUserToRoleAndMosque,
  createAccount,
  createHalqaWithMembers,
  deleteAccount,
  deleteHalqaWithDisposition,
  ExistingAccountMatch,
  findExistingAccountByNationalId,
  isValidPhoneInput,
  normalizePhoneInput,
  updateAccount,
  updateHalqaWithMembers,
} from '../services/platformService';
import {
  HalqaDeleteDisposition,
  HalqaRecord,
  MosqueDetailTab,
  MosqueRecord,
  ROLE_TO_LABEL,
  UserProfile,
  UserRole,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { AppSelect } from './AppSelect';
import { ExistingAccountLinkModal, RoleContextBadges } from './ExistingAccountLinkModal';
import { NoTeacherBadge } from './NoTeacherBadge';
import { PhoneInput } from './PhoneInput';
import {
  getUserMosqueIds,
  isMultiMosqueRole,
  normalizeMosqueIds,
  userBelongsToMosque,
  userBelongsToMosqueInRole,
  userHasRole,
} from '../utils/mosqueHelpers';

interface ComplexMosqueDetailProps {
  complexId: string;
  complexName: string;
  mosque: MosqueRecord;
  halaqat: HalqaRecord[];
  allUsers: UserProfile[];
  onBack?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const TABS: Array<{ id: MosqueDetailTab; label: string }> = [
  { id: 'halaqat', label: 'الحلقات' },
  { id: 'supervisors', label: 'المشرفين' },
  { id: 'coord', label: 'المنسق التعليمي' },
  { id: 'admin', label: 'الإداري' },
  { id: 'teachers', label: 'المعلمين' },
  { id: 'parents', label: 'أولياء الأمور' },
  { id: 'students', label: 'الطلاب' },
];

export const ComplexMosqueDetail: React.FC<ComplexMosqueDetailProps> = ({
  complexId,
  complexName,
  mosque,
  halaqat,
  allUsers,
  onBack,
  onRefresh,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<MosqueDetailTab>('halaqat');
  const [selectedHalqaId, setSelectedHalqaId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    if (prevTabRef.current === activeTab) return;
    prevTabRef.current = activeTab;
    void onRefresh();
  }, [activeTab, onRefresh]);

  // Halqa Add/Edit Modal
  const [halqaModalOpen, setHalqaModalOpen] = useState(false);
  const [editingHalqa, setEditingHalqa] = useState<HalqaRecord | null>(null);
  const [hName, setHName] = useState('');
  const [hTeacherId, setHTeacherId] = useState('');
  const [hStudentIds, setHStudentIds] = useState<string[]>([]);

  // Halqa Delete Modal (with 4 disposition options)
  const [deletingHalqa, setDeletingHalqa] = useState<HalqaRecord | null>(null);
  const [delDisposition, setDelDisposition] = useState<HalqaDeleteDisposition>('keep');

  // Member Add/Edit Modal
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<UserProfile | null>(null);
  const [mName, setMName] = useState('');
  const [mNid, setMNid] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mAge, setMAge] = useState('');
  const [mRole, setMRole] = useState<UserRole>('edu_supervisor');
  const [mExtra, setMExtra] = useState('');
  const [mHalqaId, setMHalqaId] = useState('');
  const [mCreateNewHalqa, setMCreateNewHalqa] = useState(false);
  const [mNewHalqaName, setMNewHalqaName] = useState('');
  const [attachExistingId, setAttachExistingId] = useState('');
  const [unlinkingMember, setUnlinkingMember] = useState<UserProfile | null>(null);
  const [existingMatch, setExistingMatch] = useState<ExistingAccountMatch | null>(null);
  const [pendingCreatedHalqa, setPendingCreatedHalqa] = useState<{ id: string; name: string } | null>(null);

  const [deletingMember, setDeletingMember] = useState<UserProfile | null>(null);

  const mosqueHalaqat = useMemo(
    () => halaqat.filter((h) => h.mosqueId === mosque.id),
    [halaqat, mosque.id]
  );

  const halqaIdsSet = useMemo(() => new Set(mosqueHalaqat.map((h) => h.id)), [mosqueHalaqat]);
  const mosqueTeacherIdsSet = useMemo(() => {
    const ids = new Set<string>();
    for (const h of mosqueHalaqat) {
      if (h.teacherId) ids.add(h.teacherId);
    }
    return ids;
  }, [mosqueHalaqat]);
  const userById = useMemo(() => new Map(allUsers.map((u) => [u.id, u])), [allUsers]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);

  const mosqueUsers = useMemo(() => {
    return allUsers.filter(
      (u) =>
        userBelongsToMosque(u, mosque.id, halaqat) ||
        (u.halqaId && halqaIdsSet.has(u.halqaId)) ||
        (u.role === 'teacher' && mosqueTeacherIdsSet.has(u.id))
    );
  }, [allUsers, mosque.id, halaqat, halqaIdsSet, mosqueTeacherIdsSet]);

  const tabUsers = useMemo(() => {
    if (activeTab === 'supervisors') {
      return allUsers.filter(
        (u) =>
          (userHasRole(u, 'edu_supervisor') ||
            userHasRole(u, 'admin_supervisor') ||
            userHasRole(u, 'supervisor')) &&
          (!u.mosqueId || u.mosqueId === mosque.id || userHasRole(u, 'edu_supervisor') || userHasRole(u, 'admin_supervisor'))
      );
    }
    if (activeTab === 'coord') {
      return allUsers.filter(
        (u) =>
          userBelongsToMosqueInRole(u, mosque.id, 'edu_coordinator', halaqat) ||
          userBelongsToMosqueInRole(u, mosque.id, 'coordinator', halaqat)
      );
    }
    if (activeTab === 'admin') {
      return allUsers.filter((u) =>
        userBelongsToMosqueInRole(u, mosque.id, 'admin_staff', halaqat)
      );
    }
    if (activeTab === 'teachers') {
      return allUsers.filter(
        (u) =>
          userHasRole(u, 'teacher', halaqat) &&
          userBelongsToMosqueInRole(u, mosque.id, 'teacher', halaqat)
      );
    }
    if (activeTab === 'parents') {
      const mStudents = mosqueUsers.filter((u) => u.role === 'student');
      const mParentPhones = new Set(
        mStudents.map((s) => normalizePhoneInput(s.parentPhone)).filter(Boolean)
      );
      const mParentNids = new Set(
        mStudents.map((s) => (s.parentNationalId || '').trim()).filter(Boolean)
      );
      return allUsers.filter(
        (u) =>
          u.role === 'parent' &&
          (u.mosqueId === mosque.id ||
            (u.phone && mParentPhones.has(normalizePhoneInput(u.phone))) ||
            (u.nationalId && mParentNids.has(u.nationalId)))
      );
    }
    return mosqueUsers.filter((u) => u.role === 'student');
  }, [activeTab, allUsers, mosque.id, halaqat, mosqueUsers]);

  const attachableExistingMembers = useMemo(() => {
    if (activeTab === 'coord') {
      return allUsers.filter(
        (u) =>
          u.role !== 'student' &&
          u.role !== 'parent' &&
          u.role !== 'system_admin' &&
          u.role !== 'display' &&
          !userBelongsToMosqueInRole(u, mosque.id, 'edu_coordinator', halaqat) &&
          !userBelongsToMosqueInRole(u, mosque.id, 'coordinator', halaqat)
      );
    }
    if (activeTab === 'admin') {
      return allUsers.filter(
        (u) =>
          u.role !== 'student' &&
          u.role !== 'parent' &&
          u.role !== 'system_admin' &&
          u.role !== 'display' &&
          !userBelongsToMosqueInRole(u, mosque.id, 'admin_staff', halaqat)
      );
    }
    if (activeTab === 'teachers') {
      return allUsers.filter(
        (u) =>
          u.role !== 'student' &&
          u.role !== 'parent' &&
          u.role !== 'system_admin' &&
          u.role !== 'display' &&
          !userBelongsToMosqueInRole(u, mosque.id, 'teacher', halaqat)
      );
    }
    return [];
  }, [activeTab, allUsers, mosque.id, halaqat]);

  const halqaStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { total: number; present: number; absent: number; avgScore: number | null }
    >();
    for (const h of mosqueHalaqat) {
      const st = allUsers.filter((u) => u.role === 'student' && u.halqaId === h.id);
      const present = st.filter((s) => s.attendanceStatus === 'حاضر').length;
      const absent = st.length - present;
      const scored = st.filter((s) => s.examScore !== null && s.examScore !== undefined);
      const avg =
        scored.length > 0
          ? Math.round((scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length) * 10) /
            10
          : null;
      map.set(h.id, { total: st.length, present, absent, avgScore: avg });
    }
    return map;
  }, [mosqueHalaqat, allUsers]);

  const selectedHalqa = selectedHalqaId
    ? mosqueHalaqat.find((h) => h.id === selectedHalqaId) || null
    : null;
  const selectedHalqaStats = selectedHalqa ? halqaStatsMap.get(selectedHalqa.id) : null;

  // Mosque Analytics
  const mosqueStudents = useMemo(
    () => mosqueUsers.filter((u) => u.role === 'student'),
    [mosqueUsers]
  );
  const mosqueAttPct =
    mosqueStudents.length > 0
      ? Math.round(
          (mosqueStudents.filter((s) => s.attendanceStatus === 'حاضر').length /
            mosqueStudents.length) *
            100
        )
      : 0;

  const mosqueExamAvg = useMemo(() => {
    const scored = mosqueStudents.filter((s) => s.examScore !== null && s.examScore !== undefined);
    if (scored.length === 0) return null;
    return (
      Math.round((scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length) * 10) / 10
    );
  }, [mosqueStudents]);

  const bestHalaqat = useMemo(() => {
    return mosqueHalaqat
      .map((h) => ({ halqa: h, avg: halqaStatsMap.get(h.id)?.avgScore ?? 0 }))
      .sort((a, b) => b.avg - a.avg)
      .slice(0, 4);
  }, [mosqueHalaqat, halqaStatsMap]);

  const topFiveStudents = useMemo(() => {
    return mosqueStudents
      .filter((s) => s.examScore !== null && s.examScore !== undefined)
      .sort((a, b) => (b.examScore ?? 0) - (a.examScore ?? 0))
      .slice(0, 5);
  }, [mosqueStudents]);

  // Teachers & Students available for Halqa selection
  const complexTeachers = useMemo(() => allUsers.filter((u) => u.role === 'teacher'), [allUsers]);
  const complexStudents = useMemo(() => allUsers.filter((u) => u.role === 'student'), [allUsers]);

  const openAddHalqa = () => {
    setEditingHalqa(null);
    setHName('');
    setHTeacherId('');
    setHStudentIds([]);
    setHalqaModalOpen(true);
  };

  const openEditHalqa = (h: HalqaRecord) => {
    setEditingHalqa(h);
    setHName(h.name);
    setHTeacherId(h.teacherId || '');
    setHStudentIds(
      allUsers.filter((u) => u.role === 'student' && u.halqaId === h.id).map((u) => u.id)
    );
    setHalqaModalOpen(true);
  };

  const handleSaveHalqa = async () => {
    if (!hName.trim()) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم الحلقة.' });
      return;
    }
    setSubmitting(true);
    const res = editingHalqa
      ? await updateHalqaWithMembers(editingHalqa.id, {
          mosqueId: mosque.id,
          name: hName,
          teacherId: hTeacherId || null,
          studentIds: hStudentIds,
        })
      : await createHalqaWithMembers({
          complexId,
          mosqueId: mosque.id,
          name: hName,
          teacherId: hTeacherId || null,
          studentIds: hStudentIds,
        });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setHalqaModalOpen(false);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: editingHalqa ? 'تم تحديث بيانات الحلقة بنجاح.' : 'تمت إضافة الحلقة بنجاح.',
    });
  };

  const handleConfirmDeleteHalqa = async () => {
    if (!deletingHalqa) return;
    setSubmitting(true);
    const res = await deleteHalqaWithDisposition(deletingHalqa.id, delDisposition);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    if (selectedHalqaId === deletingHalqa.id) setSelectedHalqaId(null);
    setDeletingHalqa(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم تنفيذ حذف الحلقة بنجاح.' });
  };

  const defaultRoleForTab = (t: MosqueDetailTab): UserRole => {
    if (t === 'supervisors') return 'edu_supervisor';
    if (t === 'coord') return 'edu_coordinator';
    if (t === 'admin') return 'admin_staff';
    if (t === 'teachers') return 'teacher';
    if (t === 'parents') return 'parent';
    return 'student';
  };

  const openAddMember = () => {
    const role = defaultRoleForTab(activeTab);
    setEditingMember(null);
    setAttachExistingId('');
    setMName('');
    setMNid('');
    setMPhone('');
    setMAge('');
    setMRole(role);
    setMExtra('');
    const firstAvailable =
      activeTab === 'teachers'
        ? mosqueHalaqat.find((h) => !h.teacherId)
        : mosqueHalaqat[0];
    setMHalqaId(firstAvailable?.id || '');
    setMCreateNewHalqa(
      (activeTab === 'teachers' || activeTab === 'students') && !firstAvailable
    );
    setMNewHalqaName('');
    setMemberModalOpen(true);
  };

  const openEditMember = (u: UserProfile) => {
    const linkedHalqa =
      u.role === 'teacher'
        ? mosqueHalaqat.find((h) => h.teacherId === u.id || h.id === u.halqaId)
        : u.halqaId
        ? halqaById.get(u.halqaId)
        : undefined;
    setEditingMember(u);
    setAttachExistingId('');
    setMName(u.name);
    setMNid(
      u.role === 'parent' && (u.nationalId.startsWith('05') || u.nationalId.startsWith('99'))
        ? ''
        : u.nationalId
    );
    setMPhone(u.phone || '');
    setMAge(u.age ? String(u.age) : '');
    setMRole(u.role);
    setMHalqaId(linkedHalqa?.id || '');
    setMCreateNewHalqa(
      (activeTab === 'teachers' || activeTab === 'students') &&
        !linkedHalqa &&
        !(activeTab === 'teachers' ? mosqueHalaqat.some((h) => !h.teacherId || h.teacherId === u.id) : mosqueHalaqat.length > 0)
    );
    setMNewHalqaName('');
    if (u.role === 'student') setMExtra(u.track || '');
    else if (u.role === 'parent') setMExtra(u.childrenNames || '');
    else setMExtra(u.halqaName || '');
    setMemberModalOpen(true);
  };

  const handleSaveMember = async () => {
    // Attaching an existing member from the complex to this mosque
    if (!editingMember && attachExistingId) {
      const targetUser = userById.get(attachExistingId);
      if (!targetUser) {
        onShowToast({ type: 'error', text: 'تعذر العثور على العضو المختار.' });
        return;
      }

      if (activeTab === 'teachers') {
        if (mCreateNewHalqa && !mNewHalqaName.trim()) {
          onShowToast({ type: 'error', text: 'يرجى إدخال اسم الحلقة الجديدة للمعلم في هذا المسجد.' });
          return;
        }
        if (!mCreateNewHalqa && !mHalqaId) {
          onShowToast({ type: 'error', text: 'يرجى اختيار حلقة للمعلم في هذا المسجد.' });
          return;
        }
      }

      setSubmitting(true);
      let targetHalqaId: string | null = mHalqaId || null;
      if (activeTab === 'teachers' && mCreateNewHalqa) {
        const hRes = await createHalqaWithMembers({
          complexId,
          mosqueId: mosque.id,
          name: mNewHalqaName.trim(),
          teacherId: null,
          studentIds: [],
        });
        if (hRes.error || !hRes.data) {
          setSubmitting(false);
          onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
          return;
        }
        targetHalqaId = hRes.data.id;
      }

      const res = await attachExistingUserToRoleAndMosque({
        existingUserId: targetUser.id,
        complexId,
        role: mRole,
        mosqueIds: activeTab === 'supervisors' ? [] : [mosque.id],
        halqaIds: activeTab === 'teachers' && targetHalqaId ? [targetHalqaId] : [],
        halqaByMosque: activeTab === 'teachers' && targetHalqaId ? { [mosque.id]: targetHalqaId } : undefined,
      });
      setSubmitting(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      setMemberModalOpen(false);
      await onRefresh();
      onShowToast({ type: 'success', text: `تم ربط «${targetUser.name}» بهذا المسجد بنفس الحساب الموحد.` });
      return;
    }

    const cleanNid = mNid.trim();
    if (mRole === 'parent') {
      if (!mName.trim() || !isValidPhoneInput(mPhone)) {
        onShowToast({
          type: 'error',
          text: 'يرجى إدخال اسم ولي الأمر ورقم الجوال (لتسجيل الدخول).',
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
    } else if (!mName.trim() || !/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'يرجى إدخال الاسم الكامل ورقم هوية من 10 أرقام.' });
      return;
    }

    if (activeTab === 'students') {
      const parsedAge = Number(mAge);
      if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
        onShowToast({ type: 'error', text: 'عمر الطالب إلزامي (بين 4 و 80 سنة).' });
        return;
      }
    }

    const needsHalqa = activeTab === 'teachers' || activeTab === 'students';
    if (needsHalqa) {
      if (mCreateNewHalqa) {
        if (!mNewHalqaName.trim()) {
          onShowToast({ type: 'error', text: 'يرجى إدخال اسم الحلقة الجديدة لهذا المسجد.' });
          return;
        }
      } else if (!mHalqaId) {
        onShowToast({
          type: 'error',
          text:
            activeTab === 'teachers'
              ? 'إلحاق المعلم بحلقة في هذا المسجد شرط إلزامي.'
              : 'إلحاق الطالب بحلقة في هذا المسجد شرط إلزامي.',
        });
        return;
      }
    }

    setSubmitting(true);
    if (!editingMember && activeTab !== 'students' && activeTab !== 'parents' && /^\d{10}$/.test(cleanNid)) {
      const existingRes = await findExistingAccountByNationalId(cleanNid, complexId);
      if (existingRes.data) {
        setSubmitting(false);
        setPendingCreatedHalqa(null);
        setExistingMatch(existingRes.data);
        return;
      }
    }

    let targetHalqaId: string | null = mHalqaId || null;
    let targetHalqaName: string | null = targetHalqaId ? halqaById.get(targetHalqaId)?.name || null : null;

    if (needsHalqa && mCreateNewHalqa) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId: mosque.id,
        name: mNewHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setSubmitting(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      targetHalqaName = hRes.data.name;
    }

    const editingIsMultiMosque = Boolean(editingMember && isMultiMosqueRole(mRole));
    const mergedMosqueIds =
      editingMember && editingIsMultiMosque
        ? normalizeMosqueIds(editingMember.mosqueId || mosque.id, [
            ...getUserMosqueIds(editingMember, halaqat),
            mosque.id,
          ])
        : activeTab === 'supervisors'
        ? []
        : [mosque.id];

    const otherMosqueHalqaIds =
      editingMember && activeTab === 'teachers'
        ? halaqat
            .filter(
              (h) =>
                h.mosqueId !== mosque.id &&
                (h.teacherId === editingMember.id || editingMember.halqaId === h.id)
            )
            .map((h) => h.id)
        : [];
    const mergedHalqaIds =
      activeTab === 'teachers'
        ? Array.from(
            new Set([
              ...(targetHalqaId ? [targetHalqaId] : []),
              ...otherMosqueHalqaIds,
            ])
          )
        : undefined;

    const res = editingMember
      ? await updateAccount(editingMember.id, {
          name: mName,
          nationalId: mNid,
          age: activeTab === 'students' ? Number(mAge) : undefined,
          phone: mPhone,
          role: mRole,
          roleTitle: ROLE_TO_LABEL[mRole],
          mosqueId: activeTab === 'supervisors' ? null : mergedMosqueIds[0] || mosque.id,
          mosqueIds: activeTab === 'supervisors' ? [] : mergedMosqueIds,
          halqaId:
            activeTab === 'teachers'
              ? mergedHalqaIds?.[0] || targetHalqaId || null
              : needsHalqa
              ? targetHalqaId
              : null,
          ...(activeTab === 'teachers' ? { halqaIds: mergedHalqaIds } : {}),
          halqaName: needsHalqa
            ? targetHalqaName || mosque.name
            : activeTab === 'coord' || activeTab === 'admin'
            ? mosque.name
            : mExtra || null,
          track: activeTab === 'students' ? mExtra || '5 أجزاء' : undefined,
          childrenNames: activeTab === 'parents' ? mExtra || '—' : undefined,
        })
      : await createAccount({
          name: mName,
          nationalId: mNid,
          age: activeTab === 'students' ? Number(mAge) : null,
          phone: mPhone,
          role: mRole,
          roleTitle: ROLE_TO_LABEL[mRole],
          complexId,
          assignedComplex: complexName,
          mosqueId: activeTab === 'supervisors' ? null : mosque.id,
          mosqueIds: activeTab === 'supervisors' ? [] : [mosque.id],
          halqaId: needsHalqa ? targetHalqaId : null,
          ...(activeTab === 'teachers' && targetHalqaId ? { halqaIds: [targetHalqaId] } : {}),
          halqaName: needsHalqa
            ? targetHalqaName || mosque.name
            : activeTab === 'coord' || activeTab === 'admin'
            ? mosque.name
            : mExtra || mosque.name,
          track: activeTab === 'students' ? mExtra || '5 أجزاء' : null,
          childrenNames: activeTab === 'parents' ? mExtra || '—' : null,
        });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setMemberModalOpen(false);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: editingMember ? 'تم حفظ التعديلات بنجاح.' : 'تمت الإضافة بنجاح.',
    });
  };

  const handleConfirmLinkExisting = async ({ syncSharedProfile }: { syncSharedProfile: boolean }) => {
    if (!existingMatch) return;
    setSubmitting(true);
    let targetHalqaId: string | null = pendingCreatedHalqa?.id || mHalqaId || null;

    if (activeTab === 'teachers' && mCreateNewHalqa && !targetHalqaId) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId: mosque.id,
        name: mNewHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setSubmitting(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      setPendingCreatedHalqa({ id: hRes.data.id, name: hRes.data.name });
    }

    const res = await attachExistingUserToRoleAndMosque({
      existingUserId: existingMatch.user.id,
      complexId,
      role: mRole,
      mosqueIds: activeTab === 'supervisors' ? [] : [mosque.id],
      halqaIds: activeTab === 'teachers' && targetHalqaId ? [targetHalqaId] : [],
      halqaByMosque: activeTab === 'teachers' && targetHalqaId ? { [mosque.id]: targetHalqaId } : undefined,
      syncSharedProfile,
      name: mName.trim(),
      phone: mPhone.trim(),
    });
    setSubmitting(false);

    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر ربط الحساب بالمسجد.' });
      return;
    }

    setExistingMatch(null);
    setPendingCreatedHalqa(null);
    setMemberModalOpen(false);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تم ربط «${res.data.name}» بهذا المسجد بنفس الحساب الموحد بنجاح.`,
    });
  };

  const handleConfirmUnlinkFromMosque = async () => {
    if (!unlinkingMember) return;
    const currentMosqueIds = getUserMosqueIds(unlinkingMember, halaqat);
    const remainingMosqueIds = currentMosqueIds.filter((id) => id !== mosque.id);
    if (remainingMosqueIds.length === 0) {
      setUnlinkingMember(null);
      return;
    }
    const remainingHalqaIds =
      unlinkingMember.role === 'teacher'
        ? halaqat
            .filter(
              (h) =>
                h.mosqueId !== mosque.id &&
                (h.teacherId === unlinkingMember.id || unlinkingMember.halqaId === h.id)
            )
            .map((h) => h.id)
        : undefined;

    setSubmitting(true);
    const res = await updateAccount(unlinkingMember.id, {
      mosqueId: remainingMosqueIds[0],
      mosqueIds: remainingMosqueIds,
      ...(unlinkingMember.role === 'teacher'
        ? {
            halqaId: remainingHalqaIds?.[0] || null,
            halqaIds: remainingHalqaIds || [],
          }
        : {}),
    });
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setUnlinkingMember(null);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم فك ارتباط «${unlinkingMember.name}» عن هذا المسجد فقط.` });
  };

  const handleConfirmDeleteMember = async () => {
    if (!deletingMember) return;
    setSubmitting(true);
    const res = await deleteAccount(deletingMember.id);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeletingMember(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم الحذف بنجاح.' });
  };

  const tabMeta: Record<MosqueDetailTab, { title: string; addBtn: string }> = {
    halaqat: { title: 'حلقات المسجد', addBtn: 'إضافة حلقة' },
    supervisors: { title: 'المشرفون', addBtn: 'إضافة مشرف' },
    coord: { title: 'المنسق التعليمي', addBtn: 'إضافة منسق' },
    admin: { title: 'الإداري', addBtn: 'إضافة إداري' },
    teachers: { title: 'المعلمون', addBtn: 'إضافة معلم' },
    parents: { title: 'أولياء الأمور', addBtn: 'إضافة ولي أمر' },
    students: { title: 'الطلاب', addBtn: 'إضافة طالب' },
  };

  return (
    <div className="flex flex-col gap-6">
      {onBack && (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0">
              mosque
            </span>
            <div className="min-w-0">
              <strong className="font-headline text-title-md text-light-on-surface block truncate">
                {mosque.name}
              </strong>
              <span className="text-body-sm text-light-on-surface-variant block truncate">
                {mosque.location} • {mosque.mosqueType}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            <span>رجوع للمساجد</span>
          </button>
        </div>
      )}

      {/* 7 Horizontal Tabs: Halaqat FIRST, then Supervisors, Edu Coord, Admin, Teachers, Parents, Students */}
      <nav aria-label="تبويبات المسجد" className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                setSelectedHalqaId(null);
              }}
              className={`px-3.5 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
                active
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface hover:border-light-primary'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* Active Tab CRUD Panel */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            {tabMeta[activeTab].title}
          </h2>
          <button
            type="button"
            onClick={() => (activeTab === 'halaqat' ? openAddHalqa() : openAddMember())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>{tabMeta[activeTab].addBtn}</span>
          </button>
        </div>

        {/* Mobile Card View (< md) */}
        <div className="md:hidden flex flex-col gap-3">
          {activeTab === 'halaqat' ? (
            mosqueHalaqat.length === 0 ? (
              <div className="px-4 py-8 text-center text-light-on-surface-variant border border-light-outline-variant rounded">
                لا توجد حلقات مسجلة في هذا المسجد بعد.
              </div>
            ) : (
              mosqueHalaqat.map((h) => {
                const teacher = h.teacherId ? userById.get(h.teacherId) : undefined;
                const st = halqaStatsMap.get(h.id);
                const isSelected = selectedHalqaId === h.id;
                return (
                  <article
                    key={`m-h-${h.id}`}
                    onClick={() => setSelectedHalqaId(h.id)}
                    className={`rounded-md border p-3.5 flex flex-col gap-2.5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-light-primary bg-info-container/25'
                        : 'border-light-outline-variant bg-light-surface-container-low/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <strong className="font-headline text-title-md text-light-on-surface block truncate">
                          {h.name}
                        </strong>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-body-sm text-light-on-surface-variant">
                          {teacher ? (
                            <span>المعلم: {teacher.name}</span>
                          ) : (
                            <NoTeacherBadge compact />
                          )}
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-sm bg-light-surface-container font-mono text-label-sm tabular-nums text-light-on-surface shrink-0">
                        {st?.total ?? 0} طالباً
                      </span>
                    </div>
                    <div className="flex items-center justify-end gap-3 pt-2 border-t border-light-outline-variant/60">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditHalqa(h);
                        }}
                        className="px-2.5 py-1 text-light-primary font-label text-label-md hover:underline"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDelDisposition('keep');
                          setDeletingHalqa(h);
                        }}
                        className="px-2.5 py-1 text-light-error font-label text-label-md hover:underline"
                      >
                        حذف
                      </button>
                    </div>
                  </article>
                );
              })
            )
          ) : tabUsers.length === 0 ? (
            <div className="px-4 py-8 text-center text-light-on-surface-variant border border-light-outline-variant rounded">
              لا توجد سجلات مضافة في هذا التبويب بعد.
            </div>
          ) : (
            tabUsers.map((u) => {
              const userMosqueCount = isMultiMosqueRole(u.role)
                ? getUserMosqueIds(u, halaqat).length
                : 1;
              const teacherHalqaInMosque =
                activeTab === 'teachers'
                  ? mosqueHalaqat.find((h) => h.teacherId === u.id || h.id === u.halqaId)
                  : undefined;
              return (
                <article
                  key={`m-u-${u.id}`}
                  className="rounded-md border border-light-outline-variant bg-light-surface-container-low/40 p-3.5 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="font-headline text-title-sm text-light-on-surface">
                          {u.name}
                        </strong>
                        {userMosqueCount > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-info-container/60 text-on-info-container text-[11px] font-label tabular-nums">
                            {userMosqueCount} مساجد
                          </span>
                        )}
                      </div>
                      <span className="text-body-sm text-light-on-surface-variant block mt-0.5">
                        {activeTab === 'parents'
                          ? u.childrenNames || '—'
                          : activeTab === 'students'
                          ? `${(u.halqaId && halqaById.get(u.halqaId)?.name) || u.halqaName || 'غير محدد'} • ${
                              u.track || '—'
                            }`
                          : activeTab === 'teachers'
                          ? `${teacherHalqaInMosque?.name || u.halqaName || 'غير محدد'} • ${u.attendanceStatus}`
                          : `${ROLE_TO_LABEL[defaultRoleForTab(activeTab)]} • ${u.attendanceStatus}`}
                      </span>
                      {activeTab !== 'students' && activeTab !== 'parents' && (
                        <RoleContextBadges
                          user={u}
                          excludeRole={
                            activeTab === 'supervisors'
                              ? ['edu_supervisor', 'admin_supervisor', 'supervisor']
                              : activeTab === 'coord'
                              ? ['edu_coordinator', 'coordinator']
                              : defaultRoleForTab(activeTab)
                          }
                          halaqat={halaqat}
                          className="mt-1"
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-label-sm font-mono tabular-nums text-light-on-surface-variant">
                    {activeTab !== 'parents' && <span>الهوية: {u.nationalId}</span>}
                    <span>الجوال: {u.phone || '—'}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-light-outline-variant/60">
                    <button
                      type="button"
                      onClick={() => openEditMember(u)}
                      className="px-2 py-1 text-light-primary font-label text-label-md hover:underline"
                    >
                      تعديل
                    </button>
                    {userMosqueCount > 1 && (
                      <button
                        type="button"
                        onClick={() => setUnlinkingMember(u)}
                        className="px-2 py-1 text-warning font-label text-label-md hover:underline"
                      >
                        فك الارتباط
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeletingMember(u)}
                      className="px-2 py-1 text-light-error font-label text-label-md hover:underline"
                    >
                      حذف
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Desktop & Tablet Table View (>= md) */}
        <div className="hidden md:block overflow-x-auto border border-light-outline-variant rounded">
          <table className="w-full text-right min-w-[560px]">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              {activeTab === 'halaqat' ? (
                <tr>
                  <th className="px-4 py-3 font-medium">اسم الحلقة</th>
                  <th className="px-4 py-3 font-medium">المعلم</th>
                  <th className="px-4 py-3 font-medium">عدد الطلاب</th>
                  <th className="px-4 py-3 font-medium">إجراءات</th>
                </tr>
              ) : (
                <tr>
                  <th className="px-4 py-3 font-medium">الاسم</th>
                  {activeTab !== 'parents' && <th className="px-4 py-3 font-medium">رقم الهوية</th>}
                  <th className="px-4 py-3 font-medium">
                    {activeTab === 'parents' ? 'رقم الجوال (للدخول)' : 'الجوال'}
                  </th>
                  <th className="px-4 py-3 font-medium">
                    {activeTab === 'parents'
                      ? 'الأبناء'
                      : activeTab === 'students'
                      ? 'الحلقة / المسار'
                      : activeTab === 'teachers'
                      ? 'الحلقة / الحالة'
                      : 'الوظيفة'}
                  </th>
                  <th className="px-4 py-3 font-medium">إجراءات</th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {activeTab === 'halaqat' ? (
                mosqueHalaqat.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-light-on-surface-variant">
                      لا توجد حلقات مسجلة في هذا المسجد بعد.
                    </td>
                  </tr>
                ) : (
                  mosqueHalaqat.map((h) => {
                    const teacher = h.teacherId ? userById.get(h.teacherId) : undefined;
                    const st = halqaStatsMap.get(h.id);
                    const isSelected = selectedHalqaId === h.id;
                    return (
                      <tr
                        key={h.id}
                        onClick={() => setSelectedHalqaId(h.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-info-container/25' : 'hover:bg-light-surface-container-low'
                        }`}
                      >
                        <td className="px-4 py-3 font-medium">{h.name}</td>
                        <td className="px-4 py-3 text-light-on-surface-variant">
                          {teacher?.name ? teacher.name : <NoTeacherBadge compact />}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          {st?.total ?? 0} طالباً
                        </td>
                        <td className="px-4 py-3 flex gap-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditHalqa(h);
                            }}
                            className="text-light-primary font-label text-label-md hover:underline"
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDelDisposition('keep');
                              setDeletingHalqa(h);
                            }}
                            className="text-light-error font-label text-label-md hover:underline"
                          >
                            حذف
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )
              ) : tabUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-light-on-surface-variant">
                    لا توجد سجلات مضافة في هذا التبويب بعد.
                  </td>
                </tr>
              ) : (
                tabUsers.map((u) => {
                  const userMosqueCount = isMultiMosqueRole(u.role)
                    ? getUserMosqueIds(u, halaqat).length
                    : 1;
                  const teacherHalqaInMosque =
                    activeTab === 'teachers'
                      ? mosqueHalaqat.find((h) => h.teacherId === u.id || h.id === u.halqaId)
                      : undefined;
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-medium">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{u.name}</span>
                          {userMosqueCount > 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-info-container/60 text-on-info-container text-[11px] font-label tabular-nums">
                              {userMosqueCount} مساجد
                            </span>
                          )}
                        </div>
                        {activeTab !== 'students' && activeTab !== 'parents' && (
                          <RoleContextBadges
                            user={u}
                            excludeRole={
                              activeTab === 'supervisors'
                                ? ['edu_supervisor', 'admin_supervisor', 'supervisor']
                                : activeTab === 'coord'
                                ? ['edu_coordinator', 'coordinator']
                                : defaultRoleForTab(activeTab)
                            }
                            halaqat={halaqat}
                            className="mt-1"
                          />
                        )}
                      </td>
                      {activeTab !== 'parents' && (
                        <td className="px-4 py-3 font-mono tabular-nums">{u.nationalId}</td>
                      )}
                      <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                        {u.phone || '—'}
                      </td>
                      <td className="px-4 py-3 text-light-on-surface-variant">
                        {activeTab === 'parents'
                          ? u.childrenNames || '—'
                          : activeTab === 'students'
                          ? `${(u.halqaId && halqaById.get(u.halqaId)?.name) || u.halqaName || 'غير محدد'} • ${
                              u.track || '—'
                            }`
                          : activeTab === 'teachers'
                          ? `${teacherHalqaInMosque?.name || u.halqaName || 'غير محدد'} • ${u.attendanceStatus}`
                          : `${ROLE_TO_LABEL[u.role]} • ${u.attendanceStatus}`}
                      </td>
                      <td className="px-4 py-3 flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => openEditMember(u)}
                          className="text-light-primary font-label text-label-md hover:underline"
                        >
                          تعديل
                        </button>
                        {userMosqueCount > 1 && (
                          <button
                            type="button"
                            onClick={() => setUnlinkingMember(u)}
                            className="text-warning font-label text-label-md hover:underline"
                          >
                            فك الارتباط
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeletingMember(u)}
                          className="text-light-error font-label text-label-md hover:underline"
                        >
                          حذف
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Selected Halqa Quick Stats */}
        {activeTab === 'halaqat' && selectedHalqa && selectedHalqaStats && (
          <div className="p-4 rounded bg-info-container/40 border border-light-outline-variant flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <span className="font-label text-label-md text-light-primary">
                إحصائية الحلقة المختارة
              </span>
              <h3 className="font-headline text-title-md text-light-on-surface">
                {selectedHalqa.name}
              </h3>
            </div>
            <div className="flex flex-wrap gap-6">
              <div>
                <span className="block text-body-sm text-light-on-surface-variant">
                  الحضور / الغياب
                </span>
                <strong className="font-headline text-title-md text-success tabular-nums">
                  {selectedHalqaStats.present} حاضر • {selectedHalqaStats.absent} غائب
                </strong>
              </div>
              <div>
                <span className="block text-body-sm text-light-on-surface-variant">
                  متوسط أداء الطلاب
                </span>
                <strong className="font-headline text-title-md text-light-primary tabular-nums">
                  {selectedHalqaStats.avgScore !== null ? `${selectedHalqaStats.avgScore}%` : '—'}
                </strong>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Mosque-Only Analytics Section */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Attendance Chart + Exam Average */}
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              حضور المسجد حتى الآن
            </h2>
            <span className="font-headline text-title-md text-light-primary tabular-nums">
              {mosqueAttPct}%
            </span>
          </div>
          <svg viewBox="0 0 260 110" className="w-full h-28" aria-hidden="true">
            {(mosqueHalaqat.length > 0 ? mosqueHalaqat.slice(0, 5) : [null]).map((h, idx) => {
              const st = h ? halqaStatsMap.get(h.id) : null;
              const pct =
                st && st.total > 0 ? Math.round((st.present / st.total) * 100) : mosqueAttPct;
              const height = Math.max(12, Math.round((pct / 100) * 80));
              const x = 10 + idx * 48;
              const y = 95 - height;
              const fill = idx % 3 === 2 ? '#136F4A' : idx % 2 === 1 ? '#0F5C6E' : '#004352';
              return <rect key={idx} x={x} y={y} width="32" height={height} rx="4" fill={fill} />;
            })}
          </svg>
          <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant">
            <span className="text-body-sm text-light-on-surface-variant">
              متوسط درجات الاختبارات
            </span>
            <strong className="font-headline text-title-md text-success tabular-nums">
              {mosqueExamAvg !== null ? `${mosqueExamAvg} / 100` : 'لا توجد درجات بعد'}
            </strong>
          </div>
        </div>

        {/* Best Halaqat Ranking */}
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            ترتيب أفضل الحلقات
          </h2>
          <div className="flex flex-col gap-2.5">
            {bestHalaqat.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant">
                لا توجد حلقات في هذا المسجد بعد.
              </p>
            ) : (
              bestHalaqat.map((item, idx) => (
                <div
                  key={item.halqa.id}
                  className="flex items-center justify-between p-2.5 rounded bg-light-surface-container-low"
                >
                  <span className="font-medium">
                    {idx + 1}. {item.halqa.name}
                  </span>
                  <span className="font-mono tabular-nums text-success font-semibold">
                    {item.avg > 0 ? `${item.avg}%` : '—'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Top 5 Students in Mosque */}
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            أفضل 5 طلاب في المسجد
          </h2>
          <div className="flex flex-col gap-2 text-body-md">
            {topFiveStudents.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant">
                لم تُرصد درجات اختبارات لطلاب هذا المسجد بعد.
              </p>
            ) : (
              topFiveStudents.map((s, idx) => (
                <div
                  key={s.id}
                  className="flex justify-between py-1 border-b border-light-outline-variant last:border-b-0"
                >
                  <span>
                    {idx + 1}. {s.name}
                  </span>
                  <strong className="font-mono tabular-nums text-success">{s.examScore}</strong>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Add/Edit Halqa Modal */}
      {halqaModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-lg w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                {editingHalqa ? 'تعديل الحلقة' : 'إضافة حلقة جديدة'}
              </h2>
              <button
                type="button"
                onClick={() => setHalqaModalOpen(false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-light-outline-variant text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
                aria-label="رجوع"
              >
                <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
                <span>رجوع</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">اسم الحلقة</span>
                <input
                  type="text"
                  value={hName}
                  onChange={(e) => setHName(e.target.value)}
                  placeholder="مثال: حلقة الإتقان"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  المعلم (يُمنع اختيار معلم مرفق بحلقة أخرى في هذا المسجد)
                </span>
                <AppSelect
                  value={hTeacherId}
                  onChange={setHTeacherId}
                  placeholder="— بدون معلم محدد حاليًا —"
                  options={[
                    { value: '', label: '— بدون معلم محدد حاليًا —' },
                    ...complexTeachers.map((t) => {
                      const otherHalqaHere = mosqueHalaqat.find(
                        (h) => h.teacherId === t.id && h.id !== editingHalqa?.id
                      );
                      const takenByOther = Boolean(otherHalqaHere);
                      const otherMosqueHalqa = halaqat.find(
                        (h) => h.teacherId === t.id && h.mosqueId !== mosque.id
                      );
                      return {
                        value: t.id,
                        label: t.name,
                        subLabel: takenByOther
                          ? `ممنوع — مرفق بحلقة ${otherHalqaHere?.name || 'أخرى'} في هذا المسجد`
                          : otherMosqueHalqa
                          ? 'مرتبط بمسجد آخر (متاح هنا)'
                          : 'متاح',
                        disabled: takenByOther,
                      };
                    }),
                  ]}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-md">
                  الطلاب المتاحون (يُمنع إدراج طلاب حلقة أخرى)
                </span>
                <div className="border border-light-outline-variant rounded max-h-44 overflow-y-auto divide-y divide-light-outline-variant">
                  {complexStudents.length === 0 ? (
                    <p className="p-3 text-body-sm text-light-on-surface-variant">
                      لا يوجد طلاب مضافون في المجمع بعد.
                    </p>
                  ) : (
                    complexStudents.map((st) => {
                      const inOther = Boolean(st.halqaId && st.halqaId !== editingHalqa?.id);
                      const checked = hStudentIds.includes(st.id);
                      const otherHalqaName = st.halqaId ? halqaById.get(st.halqaId)?.name : '';
                      return (
                        <label
                          key={st.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 text-body-sm ${
                            inOther ? 'opacity-50 cursor-not-allowed bg-light-surface-container' : 'cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={inOther}
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setHStudentIds((prev) => [...prev, st.id]);
                                } else {
                                  setHStudentIds((prev) => prev.filter((id) => id !== st.id));
                                }
                              }}
                              className="rounded-sm accent-[#004352]"
                            />
                            <span>{st.name}</span>
                          </span>
                          <span className="text-light-on-surface-variant">
                            {inOther ? `مرفق بـ ${otherHalqaName || 'حلقة أخرى'}` : 'متاح'}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setHalqaModalOpen(false)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSaveHalqa}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                حفظ الحلقة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Halqa with Member Disposition Options */}
      {deletingHalqa && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-light-error/10 text-light-error flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">warning</span>
              </span>
              <div>
                <h2 className="font-headline text-title-md text-light-on-surface">
                  حذف الحلقة وتحديد مصير الأعضاء
                </h2>
                <p className="text-body-sm text-light-on-surface-variant">
                  حذف «{deletingHalqa.name}» — اختر مصير الأعضاء:
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2 text-body-md">
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="mosque-del-opt"
                  checked={delDisposition === 'keep'}
                  onChange={() => setDelDisposition('keep')}
                />
                <span>حذف الحلقة فقط وإبقاء حسابات الطلاب والمعلم</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="mosque-del-opt"
                  checked={delDisposition === 'students'}
                  onChange={() => setDelDisposition('students')}
                />
                <span>حذف الحلقة مع طلابها فقط</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="mosque-del-opt"
                  checked={delDisposition === 'teacher'}
                  onChange={() => setDelDisposition('teacher')}
                />
                <span>حذف الحلقة مع معلمها فقط</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer">
                <input
                  type="radio"
                  name="mosque-del-opt"
                  checked={delDisposition === 'all'}
                  onChange={() => setDelDisposition('all')}
                />
                <span>حذف الحلقة مع طلابها ومعلمها</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setDeletingHalqa(null)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmDeleteHalqa}
                className="px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md disabled:opacity-60"
              >
                تنفيذ الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Member Add / Edit Modal */}
      {memberModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                {editingMember ? `تعديل: ${editingMember.name}` : tabMeta[activeTab].addBtn}
              </h2>
              <button
                type="button"
                onClick={() => setMemberModalOpen(false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-light-outline-variant text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
                aria-label="رجوع"
              >
                <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
                <span>رجوع</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              {!editingMember && attachableExistingMembers.length > 0 && (
                <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2">
                  <span className="font-label text-label-sm text-light-primary">
                    ربط عضو مسجل مسبقاً في المجمع بهذا المسجد (اختياري)
                  </span>
                  <AppSelect
                    value={attachExistingId}
                    onChange={setAttachExistingId}
                    placeholder="— إنشاء حساب جديد —"
                    options={[
                      { value: '', label: '— إنشاء حساب جديد —' },
                      ...attachableExistingMembers.map((cand) => ({
                        value: cand.id,
                        label: cand.name,
                        subLabel: `هوية: ${cand.nationalId}`,
                      })),
                    ]}
                  />
                </div>
              )}

              {!attachExistingId && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">الاسم الكامل</span>
                    <input
                      type="text"
                      value={mName}
                      onChange={(e) => setMName(e.target.value)}
                      className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                    />
                  </label>
                  {mRole !== 'parent' && (
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-md">رقم الهوية (10 أرقام)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        value={mNid}
                        onChange={(e) => setMNid(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                        className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                      />
                    </label>
                  )}
                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="font-label text-label-md">
                      {mRole === 'parent' ? 'رقم الجوال (لتسجيل الدخول) *' : 'رقم الجوال'}
                    </span>
                    <PhoneInput
                      value={mPhone}
                      onChange={setMPhone}
                      placeholder="05xxxxxxxx"
                      required={mRole === 'parent'}
                    />
                  </div>
                  {activeTab === 'students' && (
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-md">العمر (إلزامي للتوزيع المتقارب) *</span>
                      <input
                        type="number"
                        min={4}
                        max={80}
                        required
                        value={mAge}
                        onChange={(e) => setMAge(e.target.value)}
                        placeholder="مثال: 13"
                        className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                      />
                    </label>
                  )}
                  {activeTab === 'supervisors' && (
                    <div className="flex flex-col gap-1">
                      <span className="font-label text-label-md">نوع الإشراف</span>
                      <AppSelect
                        value={mRole}
                        onChange={(val) => setMRole(val as UserRole)}
                        searchable={false}
                        options={[
                          { value: 'edu_supervisor', label: 'مشرف تعليمي' },
                          { value: 'admin_supervisor', label: 'مشرف إداري' },
                        ]}
                      />
                    </div>
                  )}
                </>
              )}
              {(activeTab === 'students' || activeTab === 'teachers') && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md">الحلقة الأساسية في المسجد *</span>
                    <button
                      type="button"
                      onClick={() => setMCreateNewHalqa((prev) => !prev)}
                      className="text-label-sm font-label text-light-primary hover:underline"
                    >
                      {mCreateNewHalqa ? 'اختيار من الحلقات الحالية' : '+ إنشاء حلقة جديدة'}
                    </button>
                  </div>
                  {mCreateNewHalqa ? (
                    <input
                      type="text"
                      value={mNewHalqaName}
                      onChange={(e) => setMNewHalqaName(e.target.value)}
                      placeholder="اكتب اسم الحلقة الجديدة..."
                      className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-md"
                    />
                  ) : (
                    <AppSelect
                      value={mHalqaId}
                      onChange={setMHalqaId}
                      placeholder={
                        mosqueHalaqat.length === 0
                          ? 'لا توجد حلقات في المسجد — أنشئ حلقة جديدة'
                          : '— اختر الحلقة (إلزامي) —'
                      }
                      options={mosqueHalaqat.map((h) => {
                        const takenByOther =
                          activeTab === 'teachers' &&
                          Boolean(
                            h.teacherId &&
                              h.teacherId !== (editingMember?.id || attachExistingId || '')
                          );
                        const takenTeacher =
                          takenByOther && h.teacherId ? userById.get(h.teacherId) : null;
                        return {
                          value: h.id,
                          label: h.name,
                          subLabel: takenByOther
                            ? `مرتبطة حالياً بالمعلم: ${takenTeacher?.name || 'آخر'}`
                            : undefined,
                          badge: !h.teacherId
                            ? { text: 'لا تحتوي على معلم', tone: 'error' as const }
                            : undefined,
                          disabled: takenByOther,
                        };
                      })}
                    />
                  )}
                </div>
              )}
              {!attachExistingId && activeTab !== 'teachers' && activeTab !== 'coord' && activeTab !== 'admin' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">
                    {activeTab === 'students'
                      ? 'المسار (الأجزاء)'
                      : activeTab === 'parents'
                      ? 'أسماء الأبناء'
                      : 'المهام / النطاق'}
                  </span>
                  <input
                    type="text"
                    value={mExtra}
                    onChange={(e) => setMExtra(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setMemberModalOpen(false)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSaveMember}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                {attachExistingId ? 'ربط بالمسجد' : 'حفظ'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!unlinkingMember}
        title="فك الارتباط من هذا المسجد؟"
        description={`سيتم فك ارتباط «${unlinkingMember?.name || ''}» عن «${mosque.name}» فقط مع بقاء حسابه وارتباطه بمساجده الأخرى.`}
        confirmLabel="فك الارتباط"
        isBusy={submitting}
        onCancel={() => setUnlinkingMember(null)}
        onConfirm={handleConfirmUnlinkFromMosque}
      />

      <ConfirmModal
        open={!!deletingMember}
        description={`هل أنت متأكد من حذف «${deletingMember?.name || ''}»؟`}
        isBusy={submitting}
        onCancel={() => setDeletingMember(null)}
        onConfirm={handleConfirmDeleteMember}
      />

      <ExistingAccountLinkModal
        open={!!existingMatch}
        match={existingMatch}
        targetRole={mRole}
        targetMosqueNames={activeTab === 'supervisors' ? [] : [mosque.name]}
        pendingName={mName}
        pendingPhone={mPhone}
        isBusy={submitting}
        onCancel={() => {
          setExistingMatch(null);
          setPendingCreatedHalqa(null);
        }}
        onConfirm={handleConfirmLinkExisting}
      />
    </div>
  );
};
