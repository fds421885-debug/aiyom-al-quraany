# مزامنة المنصة الأم (قواعد عزم) — اليوم القرآني

المنصة الأم `data-azm` (قواعد عزم) هي مصدر الحقيقة الوحيد للأشخاص والتعيينات
والمجمعات والمساجد. اليوم القرآني يحتفظ بنسخة خفيفة للقراءة فقط، ولا يُنشئ
ولا يعدّل أي شخص محليًا. تسجيل الدخول الحالي لم يتغير إطلاقًا.

## العقد المشترك

الأم تُصدر أحداث مزامنة مرتبة:

```ts
{ seq: number, id: string,
  type: 'person.created' | 'person.updated' | 'person.disabled'
      | 'person.reactivated' | 'assignment.changed'
      | 'complex.upserted' | 'mosque.upserted',
  person_id: string | null, payload: object, occurred_at: string }
```

حقول payload للشخص: `id, full_name, national_id, phone, birth_date, gender,
status, complex_id, mosque_id`. هذه المنصة مسموح لها كل أحداث
الأشخاص/التعيينات/المجمعات/المساجد.

## الملفات

| الملف | الدور |
|---|---|
| `src/lib/motherSync.ts` | حالة النسخة الخفيفة + `applyEvent`/`applyEvents` (نقية، idempotent، مرتبة بـ seq، لحاق بعد التوقف) + محوّل جلب وpolling |
| `src/lib/motherSync.test.ts` | اختبارات ببيانات وهمية فقط: `npm run test:mother-sync` |
| `src/components/MotherLinkButtons.tsx` | أزرار: تسجيل طالب / تعديل بيانات طالب / تعطيل طالب (تفتح الأم في تبويب جديد) |
| `supabase/migrations/20261231000000_mother_sync_light_copy.sql` | جداول `mother_people` / `mother_assignments` / `mother_sync_state` مع RLS وبذرة وهمية معلّقة |

سلوك الاستهلاك:

- `seq <= lastAppliedSeq` يُتجاهل → إعادة الإرسال والتشغيل الكامل آمنة (idempotent).
- `applyEvents` يرتب بـ `seq` قبل التطبيق → إدخال خارج الترتيب آمن، واللحاق بعد
  التوقف يكون بجلب كل ما بعد `lastAppliedSeq` وتمريره لها.
- `person.disabled` تعطيل ناعم: يختفي من `activePeople()` ويبقى السجل محفوظًا.
- `person.reactivated` يعيده لقائمة النشطين.

## متغيرات البيئة (أسماء فقط — القيم عند النشر)

- `VITE_MOTHER_PLATFORM_URL` — رابط المنصة الأم. الأزرار تفتح صفحة الأشخاص
  الوحيدة في الأم (لا توجد مسارات `/people/*`):
  `${VITE_MOTHER_PLATFORM_URL}/?mother=person&return_to=<رابط الصفحة الحالية>&action=new`
  وللتعديل/التعطيل يُضاف `&person_id=<id>&action=edit|disable`.
- `VITE_MOTHER_SYNC_KEY` — مفتاح مزامنة قراءة فقط ومقيّد بهذه المنصة.
  **ليس** مفتاح service_role أبدًا؛ أي متغير `VITE_*` ظاهر في حزمة المتصفح.

محوّل الجلب يطلب:
`GET ${VITE_MOTHER_PLATFORM_URL}/sync/events?since=<lastAppliedSeq>&platform=aiyom-al-quraany`
مع ترويسة `x-mother-sync-key`، ويقبل مصفوفة مباشرة أو `{ events: [...] }`.
**على المنصة الأم أن تقدّم هذه النقطة فعليًا** (خادم/دالة حافة تتحقق من مفتاح
المنصة `x-mother-sync-key` مقابل بصمته في `platform_registry` ثم تستدعي دالة
SQL `mother_events_for_platform(slug, since, limit)` وتطبّق تصفية الحقول/
الأنواع المسموحة لهذه المنصة وتعيد `{ events: [...] }` مرتبة بـ `seq`).
العقد الكامل موثّق في مستودع الأم: `docs/mother-sync-contract.md`.
`pollMotherSync(state, { onState, onError, intervalMs })` يكرر اللحاق دوريًا
ويعيد دالة إيقاف؛ خطأ الأم لا يوقف الـ polling، والنجاح التالي يلحق بالفائت.

## أين يُركَّب مكوّن الأزرار

لم يُعدَّل أي ملف شاشة قائم في هذه الخطوة (ملفات الشاشات ضخمة، والتعديل الآمن
يحتاج مراجعة منفصلة)، والمكوّن جاهز للتركيب بسطرين:

```tsx
import { MotherLinkButtons } from './MotherLinkButtons'; // أو المسار المناسب

// في ترويسة شاشة الطلاب (مثل ComplexStudents / AdminStaffStudents):
<MotherLinkButtons />  {/* تسجيل طالب */}

// في إجراءات صف كل طالب، بمعرّفه في المنصة الأم:
<MotherLinkButtons personId={student.mother_person_id} hideCreate />
{/* تعديل بيانات طالب + تعطيل طالب */}
```

إن لم يُضبط `VITE_MOTHER_PLATFORM_URL` تظهر الأزرار معطّلة مع تلميح، فالتركيب
آمن قبل ضبط الرابط. لا توجد أي إضافة/تعديل محلي للأشخاص، ولم تُحذف أي ميزة قائمة.
