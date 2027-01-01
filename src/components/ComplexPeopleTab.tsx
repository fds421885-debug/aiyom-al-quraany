import React, { useEffect, useMemo, useState } from 'react';
import {
  categoryToRole,
  createHalqaWithMembers,
  isValidPhoneInput,
  roleToSupervisorCategory,
  smartImportScopedJsonToComplex,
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
import { MotherLinkButtons, MotherStatusBadge, RegistrationLinksPanel } from './MotherLinkButtons';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
import {
  countPeopleInRole,
  currentListRole,
  formatUserMosquesLabel,
  getUserMosqueIds,
  isMultiMosqueRole,
  peopleInRole,
  personHasAnyRole,
} from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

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
  members: localMembers,
  onRefresh,
  onShowToast,
}) => {
  const members = useMergedMotherPeople(localMembers, { complexId, complexName, mosques });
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

  // Multi-role person appears in EACH role's section (once per list),
  // other roles noted under his name.
  const filteredList = useMemo(() => {
    if (kind === 'supervisors') {
      // Every non-student staff role from القاعدة الأساسية lands here
      // (supervisor/coordinator/admin/complex manager), not only
      // the four supervisor categories. Legacy judges arrive normalized
      // as teacher/supervisor, so they land in those lists instead.
      const supRoles: UserRole[] = [
        ...Object.values(SUPERVISOR_CATEGORY_TO_ROLE),
        'supervisor', 'coordinator', 'complex_manager', 'display',
        'system_admin', 'financial_officer', 'equipment_officer', 'media_officer',
      ];
      const allSups = peopleInRole(members, supRoles, halaqat);
      if (supFilter === 'الكل') return allSups;
      return peopleInRole(allSups, SUPERVISOR_CATEGORY_TO_ROLE[supFilter], halaqat);
    }
    if (kind === 'teachers') return peopleInRole(members, 'teacher', halaqat);
    if (kind === 'parents') return peopleInRole(members, 'parent', halaqat);
    return peopleInRole(members, 'student', halaqat);
  }, [kind, members, supFilter, halaqat]);

  // The role this section/filter is about for a given person (note +
  // category badge): the filtered category, else his qualifying role.
  const listRoleFor = (u: UserProfile): UserRole => {
    if (kind === 'teachers') return 'teacher';
    if (kind === 'parents') return 'parent';
    if (kind === 'students') return 'student';
    if (supFilter !== 'الكل') return SUPERVISOR_CATEGORY_TO_ROLE[supFilter];
    return (
      currentListRole(
        u,
        [
          ...Object.values(SUPERVISOR_CATEGORY_TO_ROLE),
          'supervisor', 'coordinator', 'complex_manager', 'display',
          'system_admin', 'financial_officer', 'equipment_officer', 'media_officer',
        ],
        halaqat,
      ) ?? u.role
    );
  };

  const supCounts = useMemo(() => {
    return {
      edu: countPeopleInRole(members, 'edu_supervisor', halaqat),
      adm: countPeopleInRole(members, 'admin_supervisor', halaqat),
      crd: countPeopleInRole(members, 'edu_coordinator', halaqat),
      ops: countPeopleInRole(members, 'admin_staff', halaqat),
    };
  }, [members, halaqat]);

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

  const sectionTitle =
    kind === 'supervisors'
      ? 'المشرفون والمنسقون'
      : kind === 'teachers'
      ? 'المعلمون'
      : kind === 'parents'
      ? 'أولياء الأمور'
      : 'الطلاب';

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
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {kind === 'supervisors' && (
              <button
                type="button"
                onClick={() => setSupFilter('الكل')}
                className={`inline-flex min-h-[40px] items-center px-3 py-1.5 rounded-sm font-label text-label-md ${
                  supFilter === 'الكل'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container text-light-on-surface'
                }`}
              >
                عرض الكل
              </button>
            )}
            {kind === 'parents' && (
              <span className="text-body-sm text-light-on-surface-variant">
                يُنشأ ولي الأمر تلقائيًا عند إنشاء الطالب، ويدخل برقم هاتفه
              </span>
            )}
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex min-h-[40px] max-sm:flex-1 items-center justify-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container font-label text-label-md hover:bg-light-surface-container-high"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>تنزيل JSON</span>
            </button>
          </div>
        </div>
      </section>

      {kind !== 'parents' && (
        <RegistrationLinksPanel
          section={kind === 'supervisors' ? 'staff' : kind}
          complexId={complexId}
          complexName={complexName}
          mosques={mosques}
          circles={halaqat}
          onCopied={(_scoped, linkLabel) => onShowToast({ type: 'success', text: `تم نسخ «${linkLabel}».` })}
        onNotice={(text) => onShowToast({ type: 'error', text })}
        onError={() => onShowToast({ type: 'error', text: 'تعذر نسخ رابط التسجيل.' })}
        />
      )}

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-right">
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
                    <td className="px-4 py-3 font-medium">
                      {u.name} <MotherStatusBadge motherStatus={u.motherStatus} fromMother={u.fromMother} />
                      <AlsoRolesNote user={u} currentRole={listRoleFor(u)} halaqat={halaqat} />
                    </td>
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
                            {ROLE_TO_LABEL[listRoleFor(u)]}
                          </span>
                          {(['edu_coordinator', 'coordinator', 'admin_staff'] as UserRole[]).includes(listRoleFor(u)) && (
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
                          if (personHasAnyRole(u, 'teacher', halaqat)) {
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
                      <div className="flex flex-wrap items-center gap-2">
                        <MotherLinkButtons personId={u.motherPersonId} nationalId={u.nationalId} phone={u.phone} personName={u.name} hideCreate showPersonActions editLabel="تعديل" disableLabel="تعطيل" />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

    </div>
  );
};
