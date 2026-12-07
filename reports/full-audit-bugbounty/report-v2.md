# تقرير الفحص الشامل والأمني (Full QA & Bug Bounty Audit v2 — Post-Fix Live & Local)

**تاريخ الفحص:** 2026-12-07  
**نطاق الفحص:**
- **الكود المحلي:** `e:\AI-PROJ\AI-Pharmacy-Inventory-System` (بدون أي تعديل على الكود أثناء الفحص)
- **Frontend (Live):** `https://ai-pharmacy-inventory-system-one.vercel.app` (Commit `235ba55`)
- **Backend API (Live):** `https://ai-pharmacy-inventory-system-production.up.railway.app`
- **AI Service (Live):** `https://diligent-harmony-production.up.railway.app`

---

## أولاً: نتائج التحقق من الإصلاحات السابقة وحالة الخدمات Live

- **Vercel Frontend & Security Headers:** يعمل بحالة `200 OK` مع تفعيل `X-Frame-Options: DENY`، `X-Content-Type-Options: nosniff`، `Referrer-Policy: strict-origin-when-cross-origin`، `Permissions-Policy`، و `Content-Security-Policy` بدون أي انتهاكات CSP أو Console Errors.
- **Railway Backend & AI Service:** `/api/health` و `/api/health/db` و `/health` (AI) جميعها `200 OK`، والـ CORS مقيد بـ `https://ai-pharmacy-inventory-system-one.vercel.app`، والـ Rate Limiting (`RateLimit-Limit: 100`) مفعل على `/api/chatbot/ask`، وحماية `401` مفعلة على كل المسارات المحمية ومسارات خدمة الـ AI (`/api/v1/audit/run`, `/api/v1/monitoring/run`).
- **فحص الاعتماديات (`npm audit --omit=dev`):** `0` ثغرات في الباك-إند والفرونت-إند.
- **فحص المتصفح الشامل (Browser E2E):** جميع الصفحات والمسارات (`/`, `/ai-monitoring` مع `View Details` و `Health Check` لـ 3 وكلاء، `/branches`, `/users`, `/inventory`, `/medicines`, `/sales`, `/operations`, `/recommendations`, `/alerts`, `/reports`, `/notifications`, `/profile`, `/chatbot`) و SPA deep-link reloads تعمل بدون شاشات بيضاء أو أخطاء `4xx`/`5xx`.

---

## ثانياً: النتائج المكتشفة (Findings)

### [V2-01] أسماء الوكلاء (Agent Titles) تظهر فارغة في تبويب Agent Health داخل Dashboard
- **Severity:** Medium
- **Category:** Frontend / Code
- **Location:** [AdminActionCenter.jsx](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/src/components/AdminActionCenter.jsx#L317-L319)
- **Description:** في صفحة الـ Dashboard داخل `AdminActionCenter` (تبويب `Agent Health`)، تظهر كروت الوكلاء بحالة `Healthy` وعدد التشغيلات ومتوسط الزمن، لكن عنوان الوكيل في أعلى يسار كل كارت يظهر فارغاً.
- **Root Cause:** المكون يقرأ `{ag.agent_name}` بينما استجابة API الـ Monitoring ترجع الاسم في `ag.name` (أو `ag.title` / `ag.id`).
- **Steps to Reproduce:** سجل دخول كـ Admin → افتح `/` → اضغط تبويب `Agent Health` داخل `Admin Action Center`.
- **Expected vs Actual Behavior:** المتوقع ظهور اسم كل وكيل (`Monitoring Agent`, `Decision Agent`, `Validation Agent`)؛ الفعلي ظهور المساحة فارغة.
- **Proposed Fix:**
```jsx
<strong style={{ fontSize: '13.5px' }}>
  {ag.name || ag.agent_name || ag.title || ag.id}
</strong>
```
- **Impact Analysis:** No — إصلاح عرض فقط ولا يؤثر على أي تدفقات أخرى.
- **Risk of Fixing:** Low — اختبار التبويب بصرياً في الـ Dashboard.

---

### [V2-02] تضارب بيانات المبيعات اليومية والتنبيهات الحرجة وأيام الصلاحية (Data Discrepancies)
- **Severity:** Medium
- **Category:** Flow / Code
- **Location:** [Dashboard.jsx](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/src/pages/Dashboard.jsx#L182-L183), Backend `reports` / `monitoring`
- **Description:**
  1. كارت `Today Sales` في Dashboard يعرض `EGP 0 (0 units today)` بينما جدول `Monthly Sales Overview` تحته مباشرة يعرض مبيعات لنفس التاريخ `2026-12-07` بقيمة `EGP 10,080` (28 وحدة).
  2. كارت `Critical Alerts` في Dashboard يعرض `0` بينما `AI Monitoring Center` يعرض `60 open (2 critical)`.
  3. تشغيلة `CEF-2026-E` (تنتهي `2026-12-21`) تظهر `15d left` في `/inventory` و `14 days left` في `/alerts`.
- **Root Cause:** اختلاف حساب اليوم المحلي vs UTC في استعلام `todaySales` مقابل `salesByDay`، واختلاف فلترة أو مصدر بيانات `Critical` بين Dashboard (`/api/monitoring/alerts?severity=Critical&status=Open`) وملخص الـ Monitoring، واختلاف `Math.ceil` مقابل `Math.floor` في حساب الأيام المتبقية للصلاحية.
- **Steps to Reproduce:** افتح `/` وقارن `Today Sales` بـ `Monthly Sales Overview` و `Critical Alerts` بـ `/ai-monitoring`، وقارن `/inventory` مع `/alerts`.
- **Expected vs Actual Behavior:** تطابق الأرقام والتواريخ بين جميع الشاشات.
- **Proposed Fix:** توحيد المنطقة الزمنية/فلتر اليوم في `todaySales` و `salesByDay`، وتوحيد دالة حساب الأيام المتبقية للصلاحية في Helper مشترك.
- **Impact Analysis:** No — توحيد الحسابات يحسن دقة التقارير بدون كسر أي API contract.
- **Risk of Fixing:** Low — التحقق من أرقام Dashboard و Reports و Alerts بعد التوحيد.

---

### [V2-03] فشل اختباري Integration في Backend (`ai-transfers-api.test.js` و `pharmacy-api.test.js`)
- **Severity:** Medium
- **Category:** Code / Flow
- **Location:** [ai-transfers-api.test.js](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/backend/tests/integration/ai-transfers-api.test.js#L345), [pharmacy-api.test.js](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/backend/tests/integration/pharmacy-api.test.js#L435)
- **Description:** عند تشغيل `npm test` في الباك-إند ينجح 69 من 71 اختباراً ويفشل اختباران:
  - `PATCH /api/recommendations/:recId/approve` يرجع `403` بدل `200` لحساب `branch2ManagerToken`.
  - `POST /api/sales/return` يرجع `400` بدل `201`.
- **Root Cause:** تعديلات سابقة في صلاحيات/قواعد الموافقة أو شروط الـ Validator في `/api/sales/return` لم تُحدَّث في سيناريوهات الـ Integration Tests المقابلة.
- **Steps to Reproduce:** نفذ `cd backend; npm test`.
- **Expected vs Actual Behavior:** نجاح جميع اختبارات الـ Integration (71/71) بدل فشل 2.
- **Proposed Fix:** مراجعة استجابة الـ `403` و `400` الفعلية ومواءمة الـ test payload أو قواعد الصلاحية حسب متطلبات العمل.
- **Impact Analysis:** Yes (على قواعد الموافقة أو المرتجعات إذا تم تغيير الكود؛ No إذا تم تحديث الـ test payload فقط).
- **Risk of Fixing:** Medium — يتطلب إعادة تشغيل `npm test` بالكامل.

---

### [V2-04] نقص WCAG Accessibility في مودال `View Details` وحقل الـ `Chatbot`
- **Severity:** Low
- **Category:** UI-UX / Frontend
- **Location:** [AiMonitoringCenter.jsx](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/src/pages/AiMonitoringCenter.jsx#L1334-L1355), [Chatbot.jsx](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/src/pages/Chatbot.jsx)
- **Description:**
  1. زر الإغلاق `×` في مودال `View Details` وإشعار نتيجة `Health Check` في `/ai-monitoring` لا يملك `aria-label`، ومودال `View Details` لا يغلق بزر `Escape`.
  2. حقل إدخال الرسالة في `/chatbot` يعتمد على `placeholder` فقط بدون `<label>` أو `aria-label`.
- **Root Cause:** غياب خصائص ARIA ومستمع `keydown` لزر `Escape`.
- **Steps to Reproduce:** افتح `/ai-monitoring` → `View Details` واضغط `Escape` أو افحص زر `×`؛ افتح `/chatbot` وافحص حقل الإدخال.
- **Expected vs Actual Behavior:** إمكانية إغلاق المودال بـ `Escape` وقراءة أسماء جميع الأزرار والحقول عبر قارئات الشاشة.
- **Proposed Fix:** إضافة `aria-label="Close modal"` و `onKeyDown` لـ `Escape` في `AiMonitoringCenter.jsx`، وإضافة `aria-label={tr('Ask AI Assistant', 'اسأل المساعد الذكي')}` على حقل الإدخال في `Chatbot.jsx`.
- **Impact Analysis:** No.
- **Risk of Fixing:** Low.

---

### [V2-05] ملاحظات التصميم المتجاوب والترجمة العربية (Mobile Topbar & Partial Arabic Localization)
- **Severity:** Low
- **Category:** UI-UX
- **Location:** Topbar / Sidebar / [Dashboard.jsx](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/src/pages/Dashboard.jsx), Backend notification strings
- **Description:**
  1. على شاشة الموبايل (`390x844`) يلتف الـ Topbar إلى 4 صفوف (ارتفاع `183px` ≈ 22% من الشاشة).
  2. على عرض `1010px` يلامس نص `"AI Agents Monitoring Center"` حافة الـ Active Pill.
  3. في وضع اللغة العربية (RTL) تبقى شارة `"System Admin"` وجملة `"6 اختصارات • Hover to open"` وبعض نصوص الإشعارات القادمة من الباك-إند بالإنجليزية.
- **Root Cause:** تعدد عناصر الـ Topbar بدون طيّها في قائمة مدمجة على الشاشات الصغيرة، ونصوص ثابتة بالإنجليزية.
- **Steps to Reproduce:** بدّل اللغة للعربية في `/` أو افتح الصفحة بعرض `390x844`.
- **Expected vs Actual Behavior:** Topbar مضغوط على الموبايل وترجمة عربية كاملة.
- **Proposed Fix:** دمج أزرار الـ Topbar الثانوية في شريط مضغوط على الموبايل وإضافة ترجمة `ROLE_LABELS` و Quick Actions sublabel.
- **Impact Analysis:** No.
- **Risk of Fixing:** Low.

---

### [V2-06] عدم وجود Read Replica / Automated Cloud Backup في بيئة Railway الإنتاجية (Info)
- **Severity:** Info
- **Category:** Security / Infrastructure
- **Location:** Live `/api/simulation/infra`
- **Description:** فحص البنية التحتية Live يوضح أن `primaryDb` متصل ويعمل بكفاءة (`MySQL 8.4.13`) و `chatbotHealthy: true`، بينما `readReplica`, `standbyFailover`, و `backup` في وضع `NOT_CONFIGURED` (طبيعي لبيئة مشروع تخرج/تجريبية على Railway، لكنه مهم للإنتاج الفعلي).
- **Root Cause:** استخدام مثيل MySQL واحد على Railway بدون Replica أو Cloud Backup مجدول.
- **Proposed Fix:** تفعيل Automated Backups في Railway DB قبل الإطلاق الإنتاجي الواسع.
- **Impact Analysis:** No.
- **Risk of Fixing:** Low.

---

## ثالثاً: الملخص النهائي (Final Summary)

- **إجمالي الملاحظات:** `6` (`0 Critical`, `0 High`, `3 Medium`, `2 Low`, `1 Info`)
- **التقييم العام لصحة النظام (Overall System Health Score):** **92 / 100** (تحسّن من 84/100 بعد تطبيق وإطلاق الإصلاحات الخمسة الأولى بنجاح على GitHub + Vercel + Railway).
- **أهم الأولويات التالية للإصلاح:**
  1. `[V2-01]` إصلاح ظهور أسماء الوكلاء في `AdminActionCenter.jsx` (`ag.name || ag.agent_name`).
  2. `[V2-02]` توحيد حساب `Today Sales` و `Critical Alerts` وحساب أيام الصلاحية.
  3. `[V2-03]` إصلاح وتحديث اختباري `ai-transfers-api.test.js` و `pharmacy-api.test.js`.
  4. `[V2-04]` إضافة `aria-label` ودعم `Escape` في مودال `AiMonitoringCenter` وحقل `Chatbot`.
  5. `[V2-05]` تحسين ضغط الـ Topbar على الموبايل واستكمال الترجمة العربية.
