import React, { useMemo, useState } from 'react';
import { createAdminIncident } from '../services/platformService';
import {
  AdminIncidentRecord,
  IncidentType,
  MosqueRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';

interface AdminStaffIncidentsProps {
  complexId: string;
  currentUser: UserProfile;
  mosque: MosqueRecord;
  allMosques?: MosqueRecord[];
  incidents: AdminIncidentRecord[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const INCIDENT_CATEGORIES = [
  { value: 'bus_delay', label: 'تأخر باص عن الموعد', type: 'route_delay' as IncidentType },
  { value: 'absence', label: 'غياب أو اعتذار مفاجئ', type: 'field_issues' as IncidentType },
  { value: 'tech_issue', label: 'مشكلة تقنية في القاعة', type: 'field_issues' as IncidentType },
  { value: 'other', label: 'أخرى', type: 'field_issues' as IncidentType },
];

export const AdminStaffIncidents: React.FC<AdminStaffIncidentsProps> = ({
  complexId,
  currentUser,
  mosque,
  allMosques = [],
  incidents,
  onRefresh,
  onShowToast,
}) => {
  const [categoryKey, setCategoryKey] = useState('bus_delay');
  const [customTitle, setCustomTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);

  const mosqueIncidents = useMemo(() => {
    const otherMosqueNames = allMosques
      .filter((m) => m.id !== mosque.id)
      .map((m) => m.name)
      .filter(Boolean);
    return incidents.filter((i) => {
      if (i.subLabel.includes(mosque.name) || i.title.includes(mosque.name)) {
        return true;
      }
      if (
        otherMosqueNames.some(
          (otherName) => i.subLabel.includes(otherName) || i.title.includes(otherName)
        )
      ) {
        return false;
      }
      return i.contactName === currentUser.name;
    });
  }, [incidents, currentUser.name, mosque.id, mosque.name, allMosques]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cat =
      INCIDENT_CATEGORIES.find((c) => c.value === categoryKey) || INCIDENT_CATEGORIES[0];
    const finalTitle = customTitle.trim() || `${cat.label} — ${mosque.name}`;
    if (!description.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة وصف البلاغ قبل الإرسال.' });
      return;
    }

    setSending(true);
    try {
      const res = await createAdminIncident({
        complexId,
        type: cat.type,
        severityLabel: cat.label,
        title: finalTitle,
        subLabel: `${mosque.name} • ${currentUser.name}`,
        description: description.trim(),
        contactName: currentUser.name,
        contactPhone: currentUser.phone || '',
      });

      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }

      onShowToast({
        type: 'success',
        text: 'تم رفع التعثر إلى المشرف الإداري للمتابعة.',
      });
      setCustomTitle('');
      setDescription('');
      await onRefresh();
    } catch {
      onShowToast({ type: 'error', text: 'حدث خطأ أثناء إرسال التعثر للمشرف الإداري.' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Create Incident Form */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5">
        <h2 className="font-headline text-headline-sm text-light-on-surface mb-1">
          رفع تعثر أو بلاغ ميداني للمشرف الإداري
        </h2>
        <p className="text-body-sm text-light-on-surface-variant mb-4">
          يصل التنبيه مباشرة لقسم التعثرات لدى المشرف الإداري للمجمع.
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-label text-label-md mb-1">نوع البلاغ</label>
              <AppSelect
                value={categoryKey}
                onChange={setCategoryKey}
                options={INCIDENT_CATEGORIES.map((c) => ({
                  value: c.value,
                  label: c.label,
                }))}
                searchable={false}
              />
            </div>

            <div>
              <label className="block font-label text-label-md mb-1">
                عنوان مختصر (اختياري)
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="مثال: عطل تكييف القاعة الشرقية..."
                className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
              />
            </div>
          </div>

          <div>
            <label className="block font-label text-label-md mb-1">تفاصيل البلاغ *</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="اشرح الحالة والموقع بدقة ليتم التعامل معها..."
              className="w-full p-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]">send</span>
              <span>{sending ? 'جارٍ الإرسال...' : 'إرسال البلاغ للمشرف الإداري'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Submitted Mosque Incidents List */}
      <section className="flex flex-col gap-3">
        <h3 className="font-headline text-headline-sm text-light-on-surface">
          بلاغات {mosque.name} ({mosqueIncidents.length})
        </h3>

        {mosqueIncidents.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center text-light-on-surface-variant text-body-md">
            لا توجد بلاغات مسجلة لمسجدك حتى الآن.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {mosqueIncidents.map((inc) => (
              <div
                key={inc.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
                      {inc.severityLabel}
                    </span>
                    <strong className="font-headline text-title-md text-light-on-surface">
                      {inc.title}
                    </strong>
                  </div>
                  <span
                    className={`px-3 py-0.5 rounded-full font-label text-label-md ${
                      inc.solved
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-warning-container text-on-warning-container'
                    }`}
                  >
                    {inc.solved ? 'تمت المعالجة' : 'قيد المراجعة'}
                  </span>
                </div>
                <p className="text-body-md text-light-on-surface-variant">{inc.description}</p>
                {inc.solved && inc.resolutionNote && (
                  <div className="p-2.5 rounded bg-success-container/60 text-on-success-container text-body-sm">
                    رد المشرف الإداري: {inc.resolutionNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
