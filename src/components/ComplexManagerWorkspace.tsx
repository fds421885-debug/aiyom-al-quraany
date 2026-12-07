import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  ComplexManagerTab,
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { ComplexDashboard } from './ComplexDashboard';
import { ComplexHalaqat } from './ComplexHalaqat';
import { ComplexLayout } from './ComplexLayout';
import { ComplexMosqueDetail } from './ComplexMosqueDetail';
import { ComplexMosques } from './ComplexMosques';
import { ComplexStaff } from './ComplexStaff';
import { ComplexStudents } from './ComplexStudents';
import { ComplexTeachers } from './ComplexTeachers';
import { SectionSkeleton } from './LoadingViews';

interface ComplexManagerWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const ComplexManagerWorkspace: React.FC<ComplexManagerWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<ComplexManagerTab>('home');
  const [selectedMosque, setSelectedMosque] = useState<MosqueRecord | null>(null);
  const [tabSwitching, setTabSwitching] = useState(false);

  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [addMosqueModalOpen, setAddMosqueModalOpen] = useState(false);
  const [addHalqaModalOpen, setAddHalqaModalOpen] = useState(false);

  const loadWorkspace = useCallback(async () => {
    const resolved = await resolveManagerComplex(currentUser);
    if (resolved.schemaMissing) setSchemaMissing(true);
    if (resolved.error) {
      setLoading(false);
      setToast({ type: 'error', text: resolved.error });
      return;
    }

    const targetComplex = resolved.data;
    if (!targetComplex) {
      setComplex(null);
      setLoading(false);
      return;
    }

    const snap = await fetchComplexWorkspaceSnapshot(targetComplex.id);
    setLoading(false);

    if (snap.schemaMissing) setSchemaMissing(true);
    if (snap.error) {
      setToast({ type: 'error', text: snap.error });
      return;
    }

    if (snap.data) {
      setComplex(snap.data.complex || targetComplex);
      setMosques(snap.data.mosques);
      setHalaqat(snap.data.halaqat);
      setCommittees(snap.data.committees);
      setUsers(snap.data.users);
      if (selectedMosque) {
        const refreshed = snap.data.mosques.find((m) => m.id === selectedMosque.id) || null;
        setSelectedMosque(refreshed);
      }
    }
  }, [currentUser, selectedMosque]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleNavigateTab = (tab: ComplexManagerTab) => {
    if (tab === activeTab && !selectedMosque) return;
    setTabSwitching(true);
    setActiveTab(tab);
    setSelectedMosque(null);
    window.setTimeout(() => setTabSwitching(false), 180);
  };

  const handleEnterMosque = (mosque: MosqueRecord) => {
    setTabSwitching(true);
    setSelectedMosque(mosque);
    window.setTimeout(() => setTabSwitching(false), 180);
  };

  const complexName = complex?.name || currentUser.assignedComplex || 'مجمعك القرآني';

  let pageTitle = `${complexName} — لوحة مدير المجمع`;
  let pageSubtitle: string | undefined = 'متابعة الحضور المباشر والاختبارات واللجان';
  let headerAction: React.ReactNode = (
    <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md shrink-0">
      اليوم القرآني جارٍ الآن
    </span>
  );

  if (activeTab === 'mosques') {
    if (selectedMosque) {
      pageTitle = `${selectedMosque.name} — تفاصيل المسجد`;
      pageSubtitle = 'الحلقات والكوادر والطلاب وإحصائيات المسجد المباشرة';
      headerAction = (
        <button
          type="button"
          onClick={() => setSelectedMosque(null)}
          className="px-3 py-2 rounded-sm border border-light-outline-variant font-label text-label-md hover:bg-light-surface-container-low shrink-0"
        >
          عودة للمساجد
        </button>
      );
    } else {
      pageTitle = 'المساجد التابعة للمجمع';
      pageSubtitle = 'إدارة المساجد وإضافة مسجد جديد أو الدخول لتفاصيله';
      headerAction = (
        <button
          type="button"
          onClick={() => setAddMosqueModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          <span>إضافة مسجد</span>
        </button>
      );
    }
  } else if (activeTab === 'halaqat') {
    pageTitle = 'حلقات المجمع — مجمعة حسب المساجد';
    pageSubtitle = 'يُمنع إرفاق معلم أو طالب مسجّل في حلقة أخرى';
    headerAction = (
      <button
        type="button"
        onClick={() => setAddHalqaModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">add</span>
        <span>أضف حلقة</span>
      </button>
    );
  } else if (activeTab === 'students') {
    pageTitle = 'طلاب المجمع — المتابعة والنقل والاختبارات';
    pageSubtitle = 'اضغط على أي طالب لعرض التسميع والأسئلة التي جاءته في الاختبار';
    headerAction = undefined;
  } else if (activeTab === 'teachers') {
    pageTitle = 'معلمو المجمع — الحضور والتوزيع';
    pageSubtitle = 'اضغط على أي معلم لرؤية طلابه الأصليين أو طلابه في اليوم القرآني';
    headerAction = undefined;
  } else if (activeTab === 'staff') {
    pageTitle = 'المشرفون والمنسقون والإداريون';
    pageSubtitle = 'متابعة حضور وغياب الطاقم الإشرافي والتنسيقي والإداري';
    headerAction = undefined;
  }

  const transitionKey =
    activeTab === 'mosques' && selectedMosque ? `mosque-${selectedMosque.id}` : activeTab;

  return (
    <ComplexLayout
      currentUser={currentUser}
      complexName={complex?.name}
      activeTab={activeTab}
      title={pageTitle}
      subtitle={pageSubtitle}
      headerAction={headerAction}
      toast={toast}
      schemaMissing={schemaMissing}
      onDismissToast={() => setToast(null)}
      onShowToast={setToast}
      onNavigateTab={handleNavigateTab}
      onLogout={onLogout}
    >
      {loading || tabSwitching ? (
        <SectionSkeleton cardsCount={3} rowsCount={4} />
      ) : !complex ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[36px] text-light-primary">domain</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            حسابك غير مرتبط بمجمع قرآني بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            يرجى التواصل مع مدير النظام لربط حسابك ({currentUser.nationalId}) بأحد المجمعات في لوحة إدارة المجمعات.
          </p>
        </section>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={transitionKey}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            {activeTab === 'home' && (
              <ComplexDashboard
                complexId={complex.id}
                mosques={mosques}
                committees={committees}
                users={users}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'mosques' && !selectedMosque && (
              <ComplexMosques
                complexId={complex.id}
                mosques={mosques}
                halaqat={halaqat}
                users={users}
                addModalOpen={addMosqueModalOpen}
                onOpenAddModal={() => setAddMosqueModalOpen(true)}
                onCloseAddModal={() => setAddMosqueModalOpen(false)}
                onEnterMosque={handleEnterMosque}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'mosques' && selectedMosque && (
              <ComplexMosqueDetail
                complexId={complex.id}
                complexName={complex.name}
                mosque={selectedMosque}
                halaqat={halaqat}
                allUsers={users}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'halaqat' && (
              <ComplexHalaqat
                complexId={complex.id}
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
                addModalOpen={addHalqaModalOpen}
                onOpenAddModal={() => setAddHalqaModalOpen(true)}
                onCloseAddModal={() => setAddHalqaModalOpen(false)}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'students' && (
              <ComplexStudents
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'teachers' && (
              <ComplexTeachers
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
              />
            )}

            {activeTab === 'staff' && <ComplexStaff mosques={mosques} users={users} />}
          </motion.div>
        </AnimatePresence>
      )}
    </ComplexLayout>
  );
};
