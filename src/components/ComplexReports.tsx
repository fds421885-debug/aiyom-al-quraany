import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { normalizeQuranHeading } from '../data/madinahMushafData';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';

export type ReportKind = 'student' | 'halqa' | 'mosque' | 'all';

interface ComplexReportsProps {
  complexName: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  showEvaluatorNames?: boolean;
  pdfTrigger: number;
  excelTrigger: number;
  onReportKindChange: (kind: ReportKind) => void;
  onShowToast: (toast: ToastMessage) => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const ComplexReports: React.FC<ComplexReportsProps> = ({
  complexName,
  mosques,
  halaqat,
  committees,
  users,
  showEvaluatorNames = false,
  pdfTrigger,
  excelTrigger,
  onReportKindChange,
  onShowToast,
}) => {
  const [reportKind, setReportKind] = useState<ReportKind>('student');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedHalqaId, setSelectedHalqaId] = useState('');
  const [selectedMosqueId, setSelectedMosqueId] = useState('');
  const [mosqueScope, setMosqueScope] = useState<'halaqat' | 'students'>('halaqat');
  const [allScope, setAllScope] = useState<'mosques' | 'halaqat' | 'students'>('mosques');

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const committeeById = useMemo(() => new Map(committees.map((c) => [c.id, c])), [committees]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  useEffect(() => {
    if (!selectedStudentId && students[0]) setSelectedStudentId(students[0].id);
  }, [students, selectedStudentId]);

  useEffect(() => {
    if (!selectedHalqaId && halaqat[0]) setSelectedHalqaId(halaqat[0].id);
  }, [halaqat, selectedHalqaId]);

  useEffect(() => {
    if (!selectedMosqueId && mosques[0]) setSelectedMosqueId(mosques[0].id);
  }, [mosques, selectedMosqueId]);

  const handleKindChange = (k: ReportKind) => {
    setReportKind(k);
    onReportKindChange(k);
  };

  const resolveSheikhInQuranDay = (s: UserProfile) => {
    const c = s.quranCommitteeId ? committeeById.get(s.quranCommitteeId) : undefined;
    if (!showEvaluatorNames) {
      return c?.name || s.assignedCommittee || '—';
    }
    if (c?.leadTeacherId && userById.get(c.leadTeacherId)) {
      return userById.get(c.leadTeacherId)!.name;
    }
    if (c?.sheikhNames) return `${c.name} (${c.sheikhNames})`;
    return c?.name || s.assignedCommittee || '—';
  };

  const selectedStudent = students.find((s) => s.id === selectedStudentId) || null;
  const selectedHalqa = halaqat.find((h) => h.id === selectedHalqaId) || null;
  const selectedMosque = mosques.find((m) => m.id === selectedMosqueId) || null;

  const halqaStudents = useMemo(
    () => (selectedHalqa ? students.filter((s) => s.halqaId === selectedHalqa.id) : []),
    [selectedHalqa, students]
  );

  const mosqueHalaqat = useMemo(
    () => (selectedMosque ? halaqat.filter((h) => h.mosqueId === selectedMosque.id) : []),
    [selectedMosque, halaqat]
  );

  const mosqueStudents = useMemo(() => {
    if (!selectedMosque) return [];
    return students.filter((s) => {
      const mId = s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : undefined);
      return mId === selectedMosque.id;
    });
  }, [selectedMosque, students, halqaById]);

  const allStats = useMemo(() => {
    const total = students.length;
    const present = students.filter((s) => s.attendanceStatus === 'حاضر').length;
    const attPct = total > 0 ? ((present / total) * 100).toFixed(1) : '0';
    const tested = students.filter((s) => s.hasTested);
    const scored = students.filter((s) => s.examScore !== null && s.examScore !== undefined);
    const avg =
      scored.length > 0
        ? (scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length).toFixed(1)
        : '—';
    return { attPct, testedCount: tested.length, avg };
  }, [students]);

  // Build uniform tabular rows for PDF & Excel export
  const buildExportPayload = (): {
    title: string;
    subtitle: string;
    headers: string[];
    rows: string[][];
    filename: string;
  } => {
    if (reportKind === 'student' && selectedStudent) {
      const h = selectedStudent.halqaId ? halqaById.get(selectedStudent.halqaId) : undefined;
      const mId = selectedStudent.mosqueId || h?.mosqueId;
      const mName = (mId && mosqueById.get(mId)?.name) || '—';
      const c = selectedStudent.quranCommitteeId
        ? committeeById.get(selectedStudent.quranCommitteeId)
        : undefined;
      return {
        title: `تقرير الطالب — ${selectedStudent.name}`,
        subtitle: `${complexName} • المسجد: ${mName} • الحلقة الأساسية: ${
          h?.name || selectedStudent.halqaName || '—'
        }`,
        headers: ['البند', 'التفصيل'],
        rows: [
          ['اسم الطالب', selectedStudent.name],
          ['رقم الهوية', selectedStudent.nationalId],
          ['المسجد الأساسي', mName],
          ['الحلقة الأساسية', h?.name || selectedStudent.halqaName || '—'],
          ['اللجنة / الحلقة في اليوم القرآني', c?.name || selectedStudent.assignedCommittee || '—'],
          ['المسموع / حالة التسميع', `${selectedStudent.track || '—'} (${selectedStudent.recitationStatus})`],
          [
            'درجة الاختبار',
            selectedStudent.examScore !== null && selectedStudent.examScore !== undefined
              ? `${selectedStudent.examScore}`
              : 'لم يختبر بعد',
          ],
          [
            'الأسئلة التي اختبرها',
            selectedStudent.examQuestions.length > 0
              ? selectedStudent.examQuestions.map((q) => normalizeQuranHeading(q)).join(' ، ')
              : 'لا توجد أسئلة مسجلة',
          ],
          ...(selectedStudent.examEvaluations && selectedStudent.examEvaluations.length > 0
            ? selectedStudent.examEvaluations.map((ev, idx) => [
                `تقييم س${idx + 1}: ${normalizeQuranHeading(ev.questionLabel || '')}`,
                `${
                  showEvaluatorNames
                    ? `المقيم الأول (${ev.evaluator1Name || '—'})`
                    : 'المقيم الأول'
                }: ${
                  ev.evaluator1Scores.map((sc) => `${sc.criterionName} ${sc.score}/${sc.maxValue}`).join('، ') || '—'
                } | ${
                  showEvaluatorNames
                    ? `المقيم الثاني (${ev.evaluator2Name || '—'})`
                    : 'المقيم الثاني'
                }: ${
                  ev.evaluator2Scores.map((sc) => `${sc.criterionName} ${sc.score}/${sc.maxValue}`).join('، ') || '—'
                }`,
              ])
            : []),
          ...(selectedStudent.examOverallNote
            ? [['الملاحظة الختامية', selectedStudent.examOverallNote]]
            : []),
        ],
        filename: `تقرير-طالب-${selectedStudent.name}.xlsx`,
      };
    }

    if (reportKind === 'halqa' && selectedHalqa) {
      const mName = mosqueById.get(selectedHalqa.mosqueId)?.name || '—';
      const tName =
        (selectedHalqa.teacherId && userById.get(selectedHalqa.teacherId)?.name) || 'غير محدد';
      return {
        title: `تقرير الحلقة — ${selectedHalqa.name}`,
        subtitle: `${complexName} • المسجد: ${mName} • المعلم: ${tName}`,
        headers: [
          'الطالب',
          'الحالة',
          'الدرجة',
          showEvaluatorNames ? 'الشيخ في اليوم القرآني' : 'اللجنة في اليوم القرآني',
        ],
        rows: halqaStudents.map((s) => [
          s.name,
          s.attendanceStatus,
          s.examScore !== null && s.examScore !== undefined ? String(s.examScore) : '—',
          resolveSheikhInQuranDay(s),
        ]),
        filename: `تقرير-حلقة-${selectedHalqa.name}.xlsx`,
      };
    }

    if (reportKind === 'mosque' && selectedMosque) {
      if (mosqueScope === 'halaqat') {
        return {
          title: `تقرير المسجد (الحلقات) — ${selectedMosque.name}`,
          subtitle: `${complexName} • الموقع: ${selectedMosque.location}`,
          headers: ['الحلقة', 'عدد الطلاب', 'نسبة الحضور', 'نسبة الحلقة'],
          rows: mosqueHalaqat.map((h) => {
            const list = students.filter((s) => s.halqaId === h.id);
            const att =
              list.length > 0
                ? `${Math.round(
                    (list.filter((s) => s.attendanceStatus === 'حاضر').length / list.length) * 100
                  )}%`
                : '0%';
            const scored = list.filter((s) => s.examScore !== null && s.examScore !== undefined);
            const avg =
              scored.length > 0
                ? `${(
                    scored.reduce((a, b) => a + (b.examScore || 0), 0) / scored.length
                  ).toFixed(1)}%`
                : '—';
            return [h.name, String(list.length), att, avg];
          }),
          filename: `تقرير-حلقات-${selectedMosque.name}.xlsx`,
        };
      }

      return {
        title: `تقرير المسجد (الطلاب) — ${selectedMosque.name}`,
        subtitle: `${complexName} • إجمالي طلاب المسجد: ${mosqueStudents.length}`,
        headers: [
          'الطالب',
          'الحلقة الأساسية',
          'الحالة',
          'الدرجة',
          showEvaluatorNames ? 'الشيخ في اليوم القرآني' : 'اللجنة في اليوم القرآني',
        ],
        rows: mosqueStudents.map((s) => [
          s.name,
          (s.halqaId && halqaById.get(s.halqaId)?.name) || s.halqaName || '—',
          s.attendanceStatus,
          s.examScore !== null && s.examScore !== undefined ? String(s.examScore) : '—',
          resolveSheikhInQuranDay(s),
        ]),
        filename: `تقرير-طلاب-${selectedMosque.name}.xlsx`,
      };
    }

    // Comprehensive Quran Day Report
    if (allScope === 'mosques') {
      return {
        title: `التقرير الشامل لليوم القرآني (المساجد) — ${complexName}`,
        subtitle: `الحضور العام: ${allStats.attPct}% • المختبرون: ${allStats.testedCount} • المتوسط العام: ${allStats.avg}%`,
        headers: ['المسجد', 'الحلقات', 'الطلاب', 'نسبة الحضور', 'المتوسط'],
        rows: mosques.map((m) => {
          const mSt = students.filter((s) => {
            const mId = s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : undefined);
            return mId === m.id;
          });
          const att =
            mSt.length > 0
              ? `${Math.round(
                  (mSt.filter((s) => s.attendanceStatus === 'حاضر').length / mSt.length) * 100
                )}%`
              : '0%';
          const sc = mSt.filter((s) => s.examScore !== null && s.examScore !== undefined);
          const avg =
            sc.length > 0
              ? `${(sc.reduce((a, b) => a + (b.examScore || 0), 0) / sc.length).toFixed(1)}%`
              : '—';
          return [
            m.name,
            String(halaqat.filter((h) => h.mosqueId === m.id).length),
            String(mSt.length),
            att,
            avg,
          ];
        }),
        filename: `تقرير-شامل-المساجد.xlsx`,
      };
    }

    if (allScope === 'halaqat') {
      return {
        title: `التقرير الشامل لليوم القرآني (الحلقات) — ${complexName}`,
        subtitle: `الحضور العام: ${allStats.attPct}% • المتوسط العام: ${allStats.avg}%`,
        headers: ['الحلقة', 'المسجد', 'عدد الطلاب', 'نسبة الحضور', 'المتوسط'],
        rows: halaqat.map((h) => {
          const list = students.filter((s) => s.halqaId === h.id);
          const att =
            list.length > 0
              ? `${Math.round(
                  (list.filter((s) => s.attendanceStatus === 'حاضر').length / list.length) * 100
                )}%`
              : '0%';
          const sc = list.filter((s) => s.examScore !== null && s.examScore !== undefined);
          const avg =
            sc.length > 0
              ? `${(sc.reduce((a, b) => a + (b.examScore || 0), 0) / sc.length).toFixed(1)}%`
              : '—';
          return [
            h.name,
            mosqueById.get(h.mosqueId)?.name || '—',
            String(list.length),
            att,
            avg,
          ];
        }),
        filename: `تقرير-شامل-الحلقات.xlsx`,
      };
    }

    return {
      title: `التقرير الشامل لليوم القرآني (كشف الطلاب) — ${complexName}`,
      subtitle: `إجمالي الطلاب: ${students.length} • المختبرون: ${allStats.testedCount}`,
      headers: [
        'الطالب',
        'المسجد',
        'الحلقة',
        'الحالة',
        'الدرجة',
        showEvaluatorNames ? 'الشيخ في اليوم القرآني' : 'اللجنة في اليوم القرآني',
      ],
      rows: students.map((s) => {
        const h = s.halqaId ? halqaById.get(s.halqaId) : undefined;
        const mId = s.mosqueId || h?.mosqueId;
        return [
          s.name,
          (mId && mosqueById.get(mId)?.name) || '—',
          h?.name || s.halqaName || '—',
          s.attendanceStatus,
          s.examScore !== null && s.examScore !== undefined ? String(s.examScore) : '—',
          resolveSheikhInQuranDay(s),
        ];
      }),
      filename: `تقرير-شامل-الطلاب.xlsx`,
    };
  };

  const triggerPdfPrint = () => {
    const payload = buildExportPayload();
    if (payload.rows.length === 0) {
      onShowToast({ type: 'error', text: 'لا توجد بيانات كافية لطباعة هذا التقرير.' });
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const headCells = payload.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
    const bodyRows = payload.rows
      .map(
        (r) =>
          `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
      )
      .join('');

    const docHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(payload.title)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    body { font-family: 'Rubik', 'Segoe UI', Tahoma, sans-serif; color: #191C1D; direction: rtl; margin: 0; padding: 0; }
    .hdr { border-bottom: 2px solid #004352; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
    .hdr h1 { margin: 0 0 4px; font-size: 20px; color: #004352; }
    .hdr p { margin: 0; font-size: 13px; color: #40484B; }
    .meta { font-size: 12px; color: #70787C; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border: 1px solid #BFC8CC; padding: 8px 10px; text-align: right; }
    th { background: #ECEEEE; color: #191C1D; font-weight: 600; }
    tr:nth-child(even) td { background: #F8FAFA; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>${escapeHtml(payload.title)}</h1>
      <p>${escapeHtml(payload.subtitle)}</p>
    </div>
    <div class="meta">منصة اليوم القرآني</div>
  </div>
  <table>
    <thead><tr>${headCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
</body>
</html>`;

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(docHtml);
      doc.close();
      window.setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        window.setTimeout(() => {
          iframe.remove();
        }, 1200);
      }, 250);
    }
    onShowToast({ type: 'success', text: 'تم تجهيز التقرير المنسق للطباعة والحفظ كملف PDF.' });
  };

  const triggerExcelDownload = () => {
    const payload = buildExportPayload();
    if (payload.rows.length === 0) {
      onShowToast({ type: 'error', text: 'لا توجد صفوف لتصديرها إلى Excel.' });
      return;
    }

    try {
      const sheetRows: (string | number)[][] = [
        [payload.title],
        [payload.subtitle],
        [],
        payload.headers,
        ...payload.rows,
      ];

      const ws = XLSX.utils.aoa_to_sheet(sheetRows);
      ws['!views'] = [{ rightToLeft: true }];

      const colCount = Math.max(payload.headers.length, ...payload.rows.map((r) => r.length));
      const cols: XLSX.ColInfo[] = [];
      for (let c = 0; c < colCount; c++) {
        let maxLen = String(payload.headers[c] || '').length;
        for (const r of payload.rows) {
          const valLen = String(r[c] ?? '').length;
          if (valLen > maxLen) maxLen = valLen;
        }
        cols.push({ wch: Math.min(60, Math.max(14, maxLen + 6)) });
      }
      ws['!cols'] = cols;

      if (payload.headers.length > 1) {
        ws['!merges'] = [
          { s: { r: 0, c: 0 }, e: { r: 0, c: payload.headers.length - 1 } },
          { s: { r: 1, c: 0 }, e: { r: 1, c: payload.headers.length - 1 } },
        ];
      }

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'التقرير');
      XLSX.writeFile(wb, payload.filename, { bookType: 'xlsx' });
      onShowToast({ type: 'success', text: `تم تصدير «${payload.filename}» بصيغة Excel بنجاح.` });
    } catch (err) {
      console.error('Excel export failed:', err);
      onShowToast({ type: 'error', text: 'تعذر إنشاء ملف Excel. يرجى المحاولة مرة أخرى.' });
    }
  };

  useEffect(() => {
    if (pdfTrigger > 0) triggerPdfPrint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfTrigger]);

  useEffect(() => {
    if (excelTrigger > 0) triggerExcelDownload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [excelTrigger]);

  const tabClass = (k: ReportKind) =>
    `px-3.5 py-2 rounded-sm font-label text-label-md transition-colors ${
      reportKind === k
        ? 'bg-light-primary text-light-on-primary'
        : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
    }`;

  return (
    <div className="flex flex-col gap-5">
      {/* Report Type Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => handleKindChange('student')} className={tabClass('student')}>
            تقرير طالب
          </button>
          <button type="button" onClick={() => handleKindChange('halqa')} className={tabClass('halqa')}>
            تقرير حلقة
          </button>
          <button type="button" onClick={() => handleKindChange('mosque')} className={tabClass('mosque')}>
            تقرير مسجد
          </button>
          <button type="button" onClick={() => handleKindChange('all')} className={tabClass('all')}>
            تقرير اليوم القرآني الشامل
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-[220px]">
          {reportKind === 'student' && students.length > 0 && (
            <AppSelect
              value={selectedStudentId}
              onChange={setSelectedStudentId}
              searchable
              options={students.map((s) => ({ value: s.id, label: s.name }))}
              placeholder="اختر الطالب"
            />
          )}
          {reportKind === 'halqa' && halaqat.length > 0 && (
            <AppSelect
              value={selectedHalqaId}
              onChange={setSelectedHalqaId}
              searchable
              options={halaqat.map((h) => ({
                value: h.id,
                label: h.name,
                subLabel: mosqueById.get(h.mosqueId)?.name || '',
              }))}
              placeholder="اختر الحلقة"
            />
          )}
          {reportKind === 'mosque' && mosques.length > 0 && (
            <AppSelect
              value={selectedMosqueId}
              onChange={setSelectedMosqueId}
              options={mosques.map((m) => ({ value: m.id, label: m.name }))}
              placeholder="اختر المسجد"
            />
          )}
        </div>
      </div>

      {/* Report Preview */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
        {reportKind === 'student' && (
          selectedStudent ? (
            <>
              <h2 className="font-headline text-headline-sm">
                معاينة تقرير الطالب المفصل (PDF)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded bg-light-surface-container-low text-body-md">
                <div>
                  <strong>اسم الطالب:</strong> {selectedStudent.name}
                </div>
                <div>
                  <strong>المسجد والحلقة الأساسية:</strong>{' '}
                  {(() => {
                    const h = selectedStudent.halqaId
                      ? halqaById.get(selectedStudent.halqaId)
                      : undefined;
                    const mId = selectedStudent.mosqueId || h?.mosqueId;
                    return `${(mId && mosqueById.get(mId)?.name) || '—'} — ${
                      h?.name || selectedStudent.halqaName || '—'
                    }`;
                  })()}
                </div>
                <div>
                  <strong>حلقته في اليوم القرآني:</strong>{' '}
                  {(selectedStudent.quranCommitteeId &&
                    committeeById.get(selectedStudent.quranCommitteeId)?.name) ||
                    selectedStudent.assignedCommittee ||
                    'لم توزع بعد'}
                </div>
                <div>
                  <strong>ما سمعه:</strong> {selectedStudent.track || '—'} ({selectedStudent.recitationStatus})
                </div>
                <div>
                  <strong>درجة الاختبار:</strong>{' '}
                  <span className="text-success font-mono font-semibold tabular-nums">
                    {selectedStudent.examScore !== null && selectedStudent.examScore !== undefined
                      ? `${selectedStudent.examScore}%`
                      : 'لم يختبر بعد'}
                  </span>
                </div>
                <div>
                  <strong>الأسئلة المختبرة:</strong>{' '}
                  {selectedStudent.examQuestions.length > 0
                    ? selectedStudent.examQuestions.map((q) => normalizeQuranHeading(q)).join('، ')
                    : 'لا توجد أسئلة مسجلة بعد'}
                </div>
              </div>
              <StudentEvaluationDetails
                student={selectedStudent}
                showEvaluatorNames={showEvaluatorNames}
              />
            </>
          ) : (
            <p className="text-light-on-surface-variant">لا يوجد طلاب مسجلون لاستخراج التقرير.</p>
          )
        )}

        {reportKind === 'halqa' && (
          selectedHalqa ? (
            <>
              <h2 className="font-headline text-headline-sm">
                معاينة تقرير الحلقة — {selectedHalqa.name} (PDF / Excel)
              </h2>
              <p className="text-body-sm text-light-on-surface-variant">
                المسجد: {mosqueById.get(selectedHalqa.mosqueId)?.name || '—'} • المعلم:{' '}
                {(selectedHalqa.teacherId && userById.get(selectedHalqa.teacherId)?.name) ||
                  'غير محدد'}
              </p>
              <div className="overflow-x-auto border border-light-outline-variant rounded">
                <table className="w-full text-right">
                  <thead className="bg-light-surface-container-low text-label-md">
                    <tr>
                      <th className="px-4 py-2.5">الطالب</th>
                      <th className="px-4 py-2.5">الحالة</th>
                      <th className="px-4 py-2.5">الدرجة</th>
                      <th className="px-4 py-2.5">
                        {showEvaluatorNames ? 'الشيخ في اليوم القرآني' : 'اللجنة في اليوم القرآني'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant text-body-md">
                    {halqaStudents.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-light-on-surface-variant">
                          لا يوجد طلاب في هذه الحلقة.
                        </td>
                      </tr>
                    ) : (
                      halqaStudents.map((s) => (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5 font-medium">{s.name}</td>
                          <td
                            className={`px-4 py-2.5 ${
                              s.attendanceStatus === 'حاضر'
                                ? 'text-success'
                                : s.attendanceStatus === 'متأخر'
                                ? 'text-warning'
                                : 'text-light-error'
                            }`}
                          >
                            {s.attendanceStatus}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums">
                            {s.examScore !== null && s.examScore !== undefined ? s.examScore : '—'}
                          </td>
                          <td className="px-4 py-2.5">{resolveSheikhInQuranDay(s)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="text-light-on-surface-variant">لا توجد حلقات مسجلة لاستخراج التقرير.</p>
          )
        )}

        {reportKind === 'mosque' && (
          selectedMosque ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-headline text-headline-sm">
                  تقرير المسجد — {selectedMosque.name} (PDF / Excel)
                </h2>
                <div className="min-w-[200px]">
                  <AppSelect
                    value={mosqueScope}
                    onChange={(val) => setMosqueScope(val as 'halaqat' | 'students')}
                    searchable={false}
                    options={[
                      { value: 'halaqat', label: 'عرض حلقات المسجد' },
                      { value: 'students', label: 'عرض جميع طلاب المسجد' },
                    ]}
                  />
                </div>
              </div>
              <div className="overflow-x-auto border border-light-outline-variant rounded">
                {mosqueScope === 'halaqat' ? (
                  <table className="w-full text-right">
                    <thead className="bg-light-surface-container-low text-label-md">
                      <tr>
                        <th className="px-4 py-2.5">الحلقة</th>
                        <th className="px-4 py-2.5">عدد الطلاب</th>
                        <th className="px-4 py-2.5">نسبة الحضور</th>
                        <th className="px-4 py-2.5">نسبة الحلقة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant text-body-md">
                      {mosqueHalaqat.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-6 text-center text-light-on-surface-variant">
                            لا توجد حلقات في هذا المسجد.
                          </td>
                        </tr>
                      ) : (
                        mosqueHalaqat.map((h) => {
                          const list = students.filter((s) => s.halqaId === h.id);
                          const att =
                            list.length > 0
                              ? Math.round(
                                  (list.filter((s) => s.attendanceStatus === 'حاضر').length /
                                    list.length) *
                                    100
                                )
                              : 0;
                          const sc = list.filter(
                            (s) => s.examScore !== null && s.examScore !== undefined
                          );
                          const avg =
                            sc.length > 0
                              ? `${(
                                  sc.reduce((a, b) => a + (b.examScore || 0), 0) / sc.length
                                ).toFixed(1)}%`
                              : '—';
                          return (
                            <tr key={h.id}>
                              <td className="px-4 py-2.5 font-medium">{h.name}</td>
                              <td className="px-4 py-2.5 font-mono tabular-nums">{list.length}</td>
                              <td className="px-4 py-2.5 font-mono tabular-nums">{att}%</td>
                              <td className="px-4 py-2.5 font-mono tabular-nums text-success font-semibold">
                                {avg}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-right">
                    <thead className="bg-light-surface-container-low text-label-md">
                      <tr>
                        <th className="px-4 py-2.5">الطالب</th>
                        <th className="px-4 py-2.5">الحلقة</th>
                        <th className="px-4 py-2.5">الحالة</th>
                        <th className="px-4 py-2.5">الدرجة</th>
                        <th className="px-4 py-2.5">
                          {showEvaluatorNames ? 'الشيخ في اليوم القرآني' : 'اللجنة في اليوم القرآني'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant text-body-md">
                      {mosqueStudents.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-light-on-surface-variant">
                            لا يوجد طلاب في هذا المسجد.
                          </td>
                        </tr>
                      ) : (
                        mosqueStudents.map((s) => (
                          <tr key={s.id}>
                            <td className="px-4 py-2.5 font-medium">{s.name}</td>
                            <td className="px-4 py-2.5">
                              {(s.halqaId && halqaById.get(s.halqaId)?.name) || s.halqaName || '—'}
                            </td>
                            <td className="px-4 py-2.5">{s.attendanceStatus}</td>
                            <td className="px-4 py-2.5 font-mono tabular-nums">
                              {s.examScore !== null && s.examScore !== undefined ? s.examScore : '—'}
                            </td>
                            <td className="px-4 py-2.5">{resolveSheikhInQuranDay(s)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          ) : (
            <p className="text-light-on-surface-variant">لا توجد مساجد مسجلة لاستخراج التقرير.</p>
          )
        )}

        {reportKind === 'all' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-headline text-headline-sm">التقرير الشامل لليوم القرآني</h2>
              <div className="min-w-[190px]">
                <AppSelect
                  value={allScope}
                  onChange={(val) =>
                    setAllScope(val as 'mosques' | 'halaqat' | 'students')
                  }
                  searchable={false}
                  options={[
                    { value: 'mosques', label: 'ملخص المساجد' },
                    { value: 'halaqat', label: 'ملخص الحلقات' },
                    { value: 'students', label: 'كشف الطلاب' },
                  ]}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded bg-light-surface-container-low">
                <span className="text-body-sm text-light-on-surface-variant">إجمالي الحضور</span>
                <strong className="block font-headline text-headline-sm text-light-primary tabular-nums">
                  {allStats.attPct}%
                </strong>
              </div>
              <div className="p-4 rounded bg-light-surface-container-low">
                <span className="text-body-sm text-light-on-surface-variant">المختبرون</span>
                <strong className="block font-headline text-headline-sm text-success tabular-nums">
                  {allStats.testedCount} طالباً
                </strong>
              </div>
              <div className="p-4 rounded bg-light-surface-container-low">
                <span className="text-body-sm text-light-on-surface-variant">المتوسط العام</span>
                <strong className="block font-headline text-headline-sm text-success tabular-nums">
                  {allStats.avg === '—' ? '—' : `${allStats.avg}%`}
                </strong>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
