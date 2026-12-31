# مزامنة القاعدة الأساسية (قواعد عزم) — اليوم القرآني

القاعدة الأساسية `data-azm` (قواعد عزم) هي مصدر الحقيقة الوحيد للأشخاص والتعيينات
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
| `src/components/MotherLinkButtons.tsx` | زر التسجيل الوحيد بثيم اليوم القرآني (تسجيل طالب / إضافة حساب) + تعديل/تعطيل + زر «رابط التسجيل» الناسخ (تفتح الأم في تبويب جديد) |
| `supabase/migrations/20261231000000_mother_sync_light_copy.sql` | جداول `mother_people` / `mother_assignments` / `mother_sync_state` مع RLS وبذرة وهمية معلّقة |

سلوك الاستهلاك:

- `seq <= lastAppliedSeq` يُتجاهل → إعادة الإرسال والتشغيل الكامل آمنة (idempotent).
- `applyEvents` يرتب بـ `seq` قبل التطبيق → إدخال خارج الترتيب آمن، واللحاق بعد
  التوقف يكون بجلب كل ما بعد `lastAppliedSeq` وتمريره لها.
- `person.disabled` تعطيل ناعم: يختفي من `activePeople()` ويبقى السجل محفوظًا.
- `person.reactivated` يعيده لقائمة النشطين.

## متغيرات البيئة (أسماء فقط — القيم عند النشر)

- `VITE_MOTHER_PLATFORM_URL` — رابط واجهة القاعدة الأساسية (يُضبط في AI Studio).
  لا توجد أي نماذج/أزرار إضافة أو إنشاء أو تسجيل شخص محلية في اليوم
  القرآني (طلاب، حسابات، مدير منصة، معلمون، مشرفون، مساجد، جدول بيانات،
  استيراد JSON للأشخاص، رابط تسجيل محلي — كلها أُزيلت). زر التسجيل الوحيد
  في كل شاشة يفتح صفحة التسجيل العامة في الأم (مفتوحة بلا دخول):
  `${VITE_MOTHER_PLATFORM_URL}/register?platform=yawm&return=<رابط الصفحة الحالية>`
  وزر «رابط التسجيل» ينسخ الرابط المفتوح نفسه مع
  `return=https://aiyom-al-quraany.ai.studio`.
  تعديل الهوية/التعطيل رابط مباشر لحساب الشخص نفسه فقط في الأم (اسمه
  ظاهر وزر التعديل/التعطيل هناك، ثم رجوع لشاشة الأصل):
  `${VITE_MOTHER_PLATFORM_URL}/person?id=<motherId>&action=edit|disable&platform=yawm&return=<رابط الصفحة الحالية>`
  الصفوف المحلية بلا `motherPersonId`، فيُحلّ المعرّف من النسخة الخفيفة
  في localStorage (`mother_sync_state_v1`) عبر `findMotherPersonId`:
  مطابقة `national_id` أولًا (أرقام مُطبّعة)، ثم الجوال+الاسم معًا.
  إن لم يُزامَن الشخص في الأم بعد، يفتح الزر صفحة أشخاص الأم مع
  `action`/`platform`/`return` دون `id` وتلميح بذلك — لا تعديل/تعطيل محلي أبدًا.
  الحقول التشغيلية المحلية (حلقة/لجنة/مسار/نقل/فك ارتباط بمسجد) تبقى منفصلة.
- `VITE_MOTHER_SYNC_EVENTS_URL` — الرابط الكامل لنقطة جلب الأحداث (دالة
  الحافة في الأم، بلا query): `https://mtqiiaxrtitbhcxbltic.supabase.co/functions/v1/sync-events`.
  هذا ما يُستخدم فعليًا لجلب الأحداث؛ رابط الواجهة أعلاه لا يخدم الأحداث.
  إن غاب هذا المتغير فقط يُشتق احتياطيًا
  `${VITE_MOTHER_PLATFORM_URL}/sync/events` (ربط قديم يتطلب rewrite/proxy
  على استضافة واجهة الأم).
- `VITE_MOTHER_SYNC_KEY` — مفتاح مزامنة قراءة فقط ومقيّد بهذه المنصة.
  **ليس** مفتاح service_role أبدًا؛ أي متغير `VITE_*` ظاهر في حزمة المتصفح.

محوّل الجلب يطلب:
`GET ${VITE_MOTHER_SYNC_EVENTS_URL}?since=<lastAppliedSeq>&platform=aiyom-al-quraany`
مع ترويسة `x-mother-sync-key`، ويقبل مصفوفة مباشرة أو `{ events: [...] }`.
النقطة هي دالة حافة الأم `sync-events` (تتحقق من مفتاح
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

// في إجراءات صف كل طالب، بمعرّفه في القاعدة الأساسية:
<MotherLinkButtons personId={student.motherPersonId} nationalId={student.nationalId} phone={student.phone} personName={student.name} hideCreate showPersonActions />
{/* تعديل بيانات طالب + تعطيل طالب */}
```

إن لم يُضبط `VITE_MOTHER_PLATFORM_URL` تظهر الأزرار معطّلة مع تلميح، فالتركيب
آمن قبل ضبط الرابط. لا توجد أي إضافة/تعديل محلي للأشخاص، ولم تُحذف أي ميزة قائمة.

## التفعيل المباشر (2026-12-31)

- رُكّب `MotherLinkButtons` فعليًا: زر «تسجيل طالب» في ترويسة شاشتي
  `ComplexStudents` و`AdminStaffStudents` (بجانب أزرار الإضافة القائمة،
  دون حذفها)، وأزرار «تعديل بيانات طالب / تعطيل طالب» لكل طالب عنده
  `motherPersonId` (حقل اختياري جديد في `UserProfile`؛ لا يظهر شيء بدونه).
- مشغّل المزامنة `src/hooks/useMotherSync.ts`: عند فتح أيٍّ من شاشتي
  الطلاب يجلب الأحداث من آخر `seq` مطبَّق ويطبّقها على النسخة الخفيفة
  المحلية (localStorage). غياب نقطة الأحداث (`VITE_MOTHER_SYNC_EVENTS_URL` ولا
  احتياطي من `VITE_MOTHER_PLATFORM_URL`) أو `VITE_MOTHER_SYNC_KEY`
  = لا عملية إطلاقًا، وأي خطأ جلب يُبتلع بتحذير
  في وحدة التحكم فقط — الدخول والتدفقات القائمة لا تتأثر.
- متغيرا البيئة أُضيفا بالاسم فقط إلى `.env.example` و`render.yaml`
  (`sync: false`)؛ القيم تُضبط في لوحة Render عند النشر.
- **إصلاح ربط رابط الأحداث (2026-12-31):** أُضيف
  `VITE_MOTHER_SYNC_EVENTS_URL` (قيمته غير السرية في `.env.example`:
  `https://mtqiiaxrtitbhcxbltic.supabase.co/functions/v1/sync-events`) إلى الكود و`.env.example` و`render.yaml`
  (`sync: false` — تُضبط القيمة في لوحة Render). الجلب كان يبني
  `${VITE_MOTHER_PLATFORM_URL}/sync/events` فيصيب واجهة الأم لا الدالة؛
  صار ذلك احتياطيًا فقط عند غياب المتغير الجديد، وبقي
  `VITE_MOTHER_PLATFORM_URL` لروابط صفحة الأشخاص.
- **CSP:** `connect-src` في `render.yaml` يسمح أصلًا بـ
  `https://*.supabase.co` فيشمل أصل دالة `sync-events`؛ لا تعديل لازم
  لجلب الأحداث.
- جداول Supabase الخفيفة (`mother_people` إلخ) يكتبها كاتب مزامنة
  خادمي فقط (service_role)؛ المتصفح لا يكتبها.

## ظهور أشخاص الأم في القوائم + رابط التسجيل المقيّد (2026-12-31)

- **سبب الاختفاء**: النسخة الخفيفة كانت تُكتب في localStorage ولا تقرؤها أي
  قائمة؛ القوائم تعرض صفوف قاعدة البيانات المحلية فقط، والمشغّل كان
  مركّبًا في شاشتي طلاب فقط ومرة واحدة في الجلسة.
- **الإصلاح**: المشغّل مركّب عالميًا في `App` بعد تسجيل الدخول ويحدّث عند
  التركيز/العودة للتبويب. مفتاح التخزين صار `mother_sync_state_v2` (إعادة
  تشغيل من seq 0؛ نسخة v1 لا يُوثق بمؤشرها) مع إصلاح تلقائي لأي نسخة
  قديمة/فارغة بمؤشر متقدم.
- **الدمج**: `useMergedMotherPeople` يضم أشخاص الأم إلى قوائم الطلاب
  والحسابات والطاقم (مشرفون/منسقون/إداريون/قضاة/مدراء مجمع/عارض) والمعلمين
  وأولياء الأمور وأعضاء المسجد والحسابات المقيّدة، بإزالة تكرار عبر
  معرّف الأم/الهوية/الجوال+الاسم وحفظ الحقول التشغيلية المحلية. المعلّق
  يظهر بشارة «بانتظار الاعتماد» (وفلتر بنفس الاسم في الحسابات)، والنشط بلا شارة مصدر، والمعطّل مخفي من القوائم النشطة. تحويل أدوار
  الأم: coordinator→coordinator، supervisor→supervisor،
  admin/mosque_admin→admin_staff، viewer→display، judge→judge،
  complex_manager→complex_manager، وغيرها كما في `mapMotherRole`.
  نطاق المجمع/المسجد يُستبعد عند تعارض اسم مؤكد فقط؛ المعرّفات غير
  القابلة للترجمة بعد تبقى ظاهرة حتى لا يختفي معلّق.
- **رابط التسجيل المقيّد**: زر «رابط التسجيل» وأزرار التسجيل تطلب من الأم
  `POST {…/functions/v1/registration-invites}` (مشتقة من
  `VITE_MOTHER_SYNC_EVENTS_URL`) بترويسة `x-mother-sync-key` وجسم
  `{platform:'yawm', creator:{name,phone,role,yawm_role}, complex_id/name,
  mosque_id/name}` من جلسة المستخدم الحالي ونطاق الشاشة؛ إداري المسجد
  يُرسل `mosque_admin` فتقيّد الأم رابطه بطالب+معلم في مسجده. عند الفشل
  يُنسخ/يُفتح الرابط العام مع إشعار. زر التسجيل يفتح
  `/register?invite=TOKEN&platform=yawm&return=<الصفحة الحالية>`.

## المزامنة الحية + روابط التسجيل المباشرة (2026-12-31)

- **مزامنة حية**: `useMotherSyncOnMount` (في App بعد الدخول) يجلب كل
  20 ثانية أثناء تسجيل الدخول وظهور التبويب، ويتوقف عند الإخفاء،
  ويزامن فورًا عند التركيز/العودة للظهور/`pageshow`/عودة الاتصال،
  مع إزالة تكرار الطلب الجاري. اعتماد الشخص في القاعدة الأساسية
  (pending -> active) يزيل شارة «بانتظار الاعتماد» دون إعادة تحميل:
  حالة الشخص المعتمدة تغلب حالة تعيين ما زالت معلّقة في النسخة،
  والصفوف المحلية المطابقة تُحدَّث حالتها ونشاطها عند كل مزامنة
  (active/disabled). الشارة للمعلّق فقط؛ النشط بلا شارة مصدر.
- **روابط التسجيل**: لوحة `RegistrationLinksPanel` في شاشات الحسابات
  والأشخاص والطاقم والمعلمين والطلاب والحسابات المقيدة وطلاب المعلم
  وطلاب الإداري وتفاصيل المسجد وجدول البيانات. رابط مباشر لكل دور
  يسمح به دور المستخدم الحالي (مدير منصة: الكل بما فيه مدير مجمع؛
  مدير مجمع: كوادر مجمعه؛ مشرف: طالب/معلم/منسق؛ منسق/إداري/إداري
  مسجد: طالب/معلم؛ معلم: طالب) مع اختيار المجمع/المسجد/الحلقة من
  القوائم المحلية حيث لا نطاق مقفل. كل رابط يطلب من دالة
  `registration-invites` دعوة بـ `fixed_role` واحد +
  `scope_complex_id/name` + `scope_mosque_id/name` +
  `scope_circle_id/name` (الحلقة للطالب/المعلم)؛ السقوف خادمية في
  القاعدة الأساسية وصفحة التسجيل بلا اختيار دور. عند الفشل يُنسخ/
  يُفتح رابط التسجيل العام مع إشعار.
- الاسم الظاهر للمستخدم للقاعدة هو «القاعدة الأساسية» في كل الواجهة،
  ومصطلح التعطيل هو «تعطيل» في كل شيء.
