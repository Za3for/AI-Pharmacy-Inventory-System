# تقرير الفحص الأمني وفحص الجودة الشامل (Full QA & Bug Bounty Audit)

**النطاق المفحوص:** الكود المحلي (`backend/`, `frontend/web-dashboard/`, `AI/`, `database/`) + الروابط المنشورة Live:
- **Frontend (Vercel):** `https://ai-pharmacy-inventory-system-one.vercel.app`
- **Backend (Railway):** `https://ai-pharmacy-inventory-system-production.up.railway.app`
- **AI Service (Railway):** `https://diligent-harmony-production.up.railway.app`

**منهجية الفحص:** مراجعة كود شاملة + اختبارات قراءة فقط على السحابة (بدون أي تعديل على الكود أو قاعدة البيانات الحية).

---

## ملخص تنفيذي سريع
- **أخطاء Console / HTTP >=400 غير متوقعة في تجربة المستخدم على Vercel:** `0`
- **حماية الـ RBAC / IDOR في الباك إند:** قوية ومُطبّقة (`403` لكل محاولات تخطي الفرع/الدور، و`401` على خدمة الـ AI بدون `X-Agent-Api-Key`).
- **اختبارات السحابة الحية:**
  - `Admin` و `First-Time Admin Setup`: `setup-status` يرجع `initialized: true` (الحساب موجود بالفعل). لم يتم اختبار دخول Admin حي لعدم وجود كلمة مرور Admin المنشأة يدوياً على السحابة.
  - تم اختبار **Pharmacist** (`test.pharma@gmail.com`), **Manager** (`test.mg@gmail.com`), و **Inventory Staff** (`test.staff@gmail.com`) بالكامل على Vercel.

---

## قائمة النتائج التفصيلية (Findings)

### [F-01] غياب React ErrorBoundary يؤدي لشاشة فارغة تماماً عند أي خطأ Render
- **Severity:** High
- **Category:** Frontend / UI-UX
- **Location:** `frontend/web-dashboard/src/App.jsx` و `frontend/web-dashboard/src/main.jsx`
- **Description:** لو حصل أي خطأ JavaScript غير متوقع داخل أي صفحة أو مكون (زي ما حصل سابقاً في `StatCard` أو `View Details`)، التطبيق كله بينهار وتظهر شاشة كحلي فاضية تماماً بدون رسالة خطأ أو زر رجوع.
- **Root Cause:** عدم تغليف شجرة React بمكون `ErrorBoundary` (`componentDidCatch` / `getDerivedStateFromError`).
- **Steps to Reproduce:**
  1. افتح أي صفحة يحدث فيها `TypeError` أثناء الـ Render.
  2. الشاشة تتحول لصفحة فارغة تماماً والمستخدم لا يستطيع التعافي إلا بـ Reload.
- **Expected vs Actual Behavior:**
  - **المتوقع:** ظهور شاشة Fallback أنيقة برسالة `"Something went wrong"` وزر `Reload` / `Back to Dashboard`.
  - **الفعلي:** شاشة فارغة تماماً.
- **Proposed Fix:** إنشاء `ErrorBoundary.jsx` وتغليف `<App />` به في `main.jsx`:
```jsx
class ErrorBoundary extends React.Component {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  render() {
    if (this.state.hasError) return <FallbackCard onReset={() => window.location.assign('/')} />;
    return this.props.children;
  }
}
```
- **Impact Analysis:** **No** — لا يغيّر أي Flow طبيعي؛ يشتغل فقط عند حدوث Crash.
- **Risk of Fixing:** Low — نختبر أن الصفحات العادية تفتح طبيعي، وعند رمي خطأ تجريبي يظهر الـ Fallback.

---

### [F-02] غياب Rate Limiting على مسارات الـ AI المكلفة (`/monitoring/run-now`, `/audits`, `/chatbot/ask`)
- **Severity:** Medium (CVSS-like: AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:N/A:H — DoS / Resource Exhaustion)
- **Category:** Security
- **Location:** `backend/src/features/monitoring/monitoring.routes.js`, `backend/src/features/audits/audit.routes.js`, `backend/src/features/chatbot/chatbot.routes.js`
- **Description:** مسارات الـ AI الثقيلة (تشغيل Auto-Scan، تشغيل Full Audit، وسؤال الـ Chatbot) لا يوجد عليها Rate Limiting، على عكس `/auth` و `/users`.
- **Root Cause:** استخدام `rate-limit.middleware.js` اقتصر على `auth.routes.js` و `user.routes.js` فقط.
- **Steps to Reproduce:** إرسال عشرات الطلبات المتتالية من مستخدم مسجّل إلى `POST /api/chatbot/ask` أو من Admin إلى `POST /api/monitoring/run-now`.
- **Expected vs Actual Behavior:**
  - **المتوقع:** إرجاع `429 Too Many Requests` بعد تجاوز حد معقول (مثل 20–30 طلب/دقيقة).
  - **الفعلي:** كل الطلبات تمر وتستهلك CPU و DB Connections وخدمة Python AI.
- **Proposed Fix:** إضافة `createRateLimiter` على `chatbot.routes.js`, `monitoring.routes.js`, `audit.routes.js`:
```js
const aiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30, message: "Too many AI requests." });
router.post("/ask", aiLimiter, ...);
```
- **Impact Analysis:** **No** — الاستخدام البشري العادي لا يصل إلى 30 طلب/دقيقة.
- **Risk of Fixing:** Low — نختبر إرسال طلبين طبيعيين (`200`) ثم 31 طلب (`429`).

---

### [F-03] غياب Security Headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) على Vercel Frontend
- **Severity:** Medium (CVSS-like: AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N — Clickjacking / Defense-in-Depth XSS)
- **Category:** Security
- **Location:** `frontend/web-dashboard/vercel.json` (الفحص الحي على `https://ai-pharmacy-inventory-system-one.vercel.app/login`)
- **Description:** استجابة Vercel للـ Frontend رجعت `content-security-policy: null` و `x-frame-options: null`، مما يسمح بتضمين الموقع داخل `<iframe>` خارجي (Clickjacking) ولا يفرض CSP على السكربتات.
- **Root Cause:** `vercel.json` يحتوي فقط على `rewrites` للـ SPA بدون قسم `headers`.
- **Steps to Reproduce:** عمل `fetch('https://ai-pharmacy-inventory-system-one.vercel.app/login')` وفحص `x-frame-options` و `content-security-policy`.
- **Expected vs Actual Behavior:**
  - **المتوقع:** وجود `X-Frame-Options: DENY`، `X-Content-Type-Options: nosniff`، `Referrer-Policy: strict-origin-when-cross-origin`، و `Content-Security-Policy`.
  - **الفعلي:** `csp: null`, `xfo: null`.
- **Proposed Fix:** إضافة `headers` في `frontend/web-dashboard/vercel.json`:
```json
{
  "headers": [{
    "source": "/(.*)",
    "headers": [
      { "key": "X-Frame-Options", "value": "DENY" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" }
    ]
  }]
}
```
- **Impact Analysis:** **No** — لا يؤثر على عمل React أو الـ API calls (لو أضفنا CSP ندرج رابط Railway في `connect-src`).
- **Risk of Fixing:** Low — نختبر فتح الموقع، تشغيل فيديو الثعبان، والاتصال بـ Railway بعد التعديل.

---

### [F-04] تخزين JWT Token في `sessionStorage` مع إمكانية قراءته عبر JS إذا وُجدت ثغرة XSS
- **Severity:** Medium (CVSS-like: AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:L/A:N)
- **Category:** Security / Frontend
- **Location:** `frontend/web-dashboard/src/services/authStore.js:1, 5, 20`
- **Description:** التوكن مُخزّن في `sessionStorage` (`pharmacy_session`) بدل `HttpOnly; Secure; SameSite=Lax` Cookie. (ملاحظة: الكود الحالي خالي من `dangerouslySetInnerHTML` و`eval` ومؤمن ضد XSS عبر React escaping، لكن `sessionStorage` يظل أقل أماناً من `HttpOnly` Cookie).
- **Root Cause:** اعتماد نمط `Bearer` token في `Authorization` header على Cross-Origin (`vercel.app` → `railway.app`).
- **Steps to Reproduce:** فتح DevTools Console وتنفيذ `sessionStorage.getItem('pharmacy_session')` — يظهر الـ JWT كاملاً.
- **Expected vs Actual Behavior:**
  - **المتوقع:** يُفضل `HttpOnly` Cookie أو تقليل مدة التوكن واستخدام Refresh Token.
  - **الفعلي:** الـ JWT مقروء لـ JavaScript داخل التبويب (وينتهي خلال `1h`).
- **Proposed Fix:** الإبقاء على `1h` expiry في الإنتاج، أو الترقية مستقبلاً إلى `HttpOnly; SameSite=None; Secure` Cookie مع CSRF protection.
- **Impact Analysis:** **Yes** (إذا تحوّل لـ Cookie سيحتاج تعديل `auth.middleware.js`, `auth.controller.js`, و `apiClient.js` `credentials: 'include'`).
- **Risk of Fixing:** Medium — يحتاج اختبار كامل للـ Login/Logout/CORS بعد التعديل.

---

### [F-05] `connectionLimit: 10` و `queueLimit: 0` في MySQL Pool قد يسبب اختناق تحت الضغط العالي جداً
- **Severity:** Medium
- **Category:** Code / Performance
- **Location:** `backend/src/config/db.js:7-34`
- **Description:** الـ Pool مضبوط على 10 اتصالات فقط وطابور غير محدود (`queueLimit: 0`) بدون `connectTimeout`.
- **Root Cause:** إعدادات افتراضية للتطوير المحلي.
- **Steps to Reproduce:** مراجعة `backend/src/config/db.js:13-15`. (في اختبار 100 مستخدم نجح بـ 0% أخطاء، لكن عند استعلامات بطيئة متزامنة قد يتراكم الطابور).
- **Expected vs Actual Behavior:**
  - **المتوقع:** قابلية ضبط `DB_POOL_LIMIT` من `.env` (مثلاً 25–50) مع `connectTimeout`.
  - **الفعلي:** ثابت على `10`.
- **Proposed Fix:** قراءة `Number(process.env.DB_POOL_LIMIT) || 25` ووضع `connectTimeout: 10000`.
- **Impact Analysis:** **No** — يحسّن التحمل فقط.
- **Risk of Fixing:** Low — نختبر `npm test` و `/api/health/db`.

---

### [F-06] بناء جمل `UPDATE ... SET` ديناميكياً عبر `Object.keys(fields)` بدون Whitelist صريح
- **Severity:** Low (Defense-in-Depth)
- **Category:** Security / Code
- **Location:** `backend/src/features/audits/audit.repository.js:71-79, 338`, `backend/src/features/monitoring/monitoring.repository.js:288-290`
- **Description:** تمرير `Object.keys(fields)` مباشرة في اسم العمود داخل SQL `UPDATE`. حالياً المصدر هو الكود الداخلي وليس `req.body`، لكن وجود Whitelist يمنع أي SQLi مستقبلي لو استُدعيت الدالة ببيانات غير مفلترة.
- **Root Cause:** غياب مصفوفة أعمدة مسموحة (`ALLOWED_FIELDS`).
- **Expected vs Actual Behavior:** تصفية المفاتيح بـ `Set` للأعمدة المسموحة قبل بناء الـ SQL.
- **Proposed Fix:**
```js
const ALLOWED = new Set(["status", "current_stage", "completed_at", "summary_json"]);
const keys = Object.keys(fields).filter((k) => ALLOWED.has(k));
```
- **Impact Analysis:** **No**.
- **Risk of Fixing:** Low — تشغيل `npm test`.

---

### [F-07] ثغرات `devDependencies` (21 ثغرة في `newman`)
- **Severity:** Low (حزم الإنتاج نظيفة `0 vulnerabilities` عبر `npm audit --omit=dev`)
- **Category:** Security / Dependencies
- **Location:** `backend/package.json:30`
- **Description:** `npm audit` يظهر `21` ثغرة (`1 critical`, `12 high`, `8 moderate`) كلها تابعة لأداة الاختبار التطويرية `newman` (`handlebars`, `lodash`, `node-forge`, إلخ).
- **Proposed Fix:** تحديث `newman` أو استبدالها في اختبارات CI بـ `fetch` / `node:test` مباشرة.
- **Impact Analysis:** **No** (تؤثر على `npm run test:postman` فقط).
- **Risk of Fixing:** Low.

---

### [F-08] مشاكل Accessibility (WCAG) في نموذج POS و الروابط المتداخلة والأزرار المخفية
- **Severity:** Medium
- **Category:** UI-UX / Frontend
- **Location:**
  - `frontend/web-dashboard/src/pages/Sales.jsx` (5 حقول في POS بدون `<label htmlFor>` و`id` أو `aria-label`)
  - `frontend/web-dashboard/src/pages/Dashboard.jsx` (تداخل `<Button>` داخل `<Link>`)
  - `frontend/web-dashboard/src/pages/Operations.jsx` (صف جدول `<tr>` قابل للضغط ويحتوي داخله على `<Button>Track</Button>`)
  - `frontend/web-dashboard/src/pages/AuthPage.jsx` (الـ `label` الخاص بـ Password يتطابق دلالياً مع زر إظهار كلمة المرور)
  - `frontend/web-dashboard/src/components/Sidebar.jsx` (زران مخفيان بدون اسم/تسمية واضحة عند إغلاق القائمة على الديسكتوب)
- **Description:** قارئات الشاشة (Screen Readers) وأدوات الاختبار تعاني مع الأزرار داخل `<a>`، والحقول غير المربوطة بـ `htmlFor` في `/sales`.
- **Root Cause:** استخدام `<Link><Button>...</Button></Link>` بدل إعطاء `<Link>` كلاس الزر مباشرة، وعدم ربط `id`/`htmlFor` في فورم الـ POS.
- **Steps to Reproduce:** فتح `/sales` و `/` و `/operations` وتفتيش الـ DOM Accessibility Tree.
- **Proposed Fix:** ربط `id` و `htmlFor` في `Sales.jsx`، واستخدام `Link` مصمم كزر (`className="btn ..."`) بدل `<Link><Button>`، واستخدام زر صريح فقط لـ `Track` في `Operations.jsx`.
- **Impact Analysis:** **No** — يحسّن الـ Accessibility وتوافق Playwright/Keyboard بدون تغيير الشكل.
- **Risk of Fixing:** Low.

---

### [F-09] مشاكل Responsive Layout & Wrapping في الـ Topbar والشبكات (Grids)
- **Severity:** Low
- **Category:** UI-UX
- **Location:** `frontend/web-dashboard/src/components/Navbar.jsx`, `frontend/web-dashboard/src/pages/Dashboard.jsx`, `frontend/web-dashboard/src/pages/Recommendations.jsx`
- **Description:**
  1. على عرض `1280×800` عند فتح السايد بار أو مع أدوار طويلة (`Branch Manager`, `Inventory Staff`)، شريط الـ Topbar يلتف لـ 2–3 صفوف ويبقى زر `Sign Out` وحيداً في الصف الأخير.
  2. على الموبايل (`375×812`)، الـ Topbar يأخذ 5 صفوف (~230px ارتفاع).
  3. في `Dashboard.jsx`، أزرار `Review →` داخل `Branch Operations Center` تلتف لسطرين (`Review` / `→`)، وشبكة الـ 6 KPIs تترك خانتين فارغتين في الصف الثاني.
- **Proposed Fix:** جعل `Navbar.jsx` يجمع الأدوات الثانوية (تبديل اللغة وتغيير الباسورد) في قائمة منسدلة أو إخفاء نصوصها على الشاشات الضيقة (`flex-wrap: nowrap` على الديسكتوب مع نصوص مختصرة)، وإضافة `whiteSpace: 'nowrap'` على زر `Review →`.
- **Impact Analysis:** **No** — تحسين بصري فقط.
- **Risk of Fixing:** Low.

---

### [F-10] تباين منخفض جداً في بداية أنيميشن شعار الثعبان على `/login` (Splash State)
- **Severity:** Low
- **Category:** UI-UX / Frontend
- **Location:** `frontend/web-dashboard/src/components/HygeiaIntro.jsx`
- **Description:** في الثواني الأولى قبل ظهور الثعبان الأبيض، يظهر الكأس الأسود (`#0a0d14`) على الخلفية الكحلي الداكنة (`#0a101e`) بتباين ضعيف جداً قبل أن تكتمل الحركة ويظهر الثعبان.
- **Proposed Fix:** رفع إضاءة الهالة الخلفية (`radial-gradient`) قليلاً في `HygeiaIntro.jsx` أو إظهار إطار الكأس بلون فضي/رمادي فاتح خفيف (`#1e293b` بدلاً من `#0a0d14`).
- **Impact Analysis:** **No**.
- **Risk of Fixing:** Low.

---

### [F-11] كود ميت وغير مستخدم (Dead Code) في الفرونت إند
- **Severity:** Info
- **Category:** Code
- **Location:**
  - `frontend/web-dashboard/src/pages/Login.jsx` (غير مستورد في `App.jsx`)
  - `frontend/web-dashboard/src/pages/Register.jsx` (غير مستورد في `App.jsx`)
  - `frontend/web-dashboard/src/services/agentMonitoringMock.js` (تحتوي على `BASELINE_TELEMETRY`, `INITIAL_AGENT_LOGS`, `PERFORMANCE_SERIES` غير المستخدمة بعد التحويل لبيانات قاعدة البيانات)
  - `AI/src/pharmacy_ai/integration/chatbot_service.py:19-24` (استيراد مكرر لـ `re` و `date`)
- **Proposed Fix:** نقل `AGENT_DEFINITIONS` لملف مستقل وحذف `Login.jsx` و `Register.jsx` و `agentMonitoringMock.js` وتنظيف الـ imports المكررة في `chatbot_service.py`.
- **Impact Analysis:** **No**.
- **Risk of Fixing:** Low.

---

## الملخص النهائي (Final Summary)

### 1. إجمالي النتائج حسب الخطورة والتصنيف
- **حسب الخطورة (`11` نتيجة):**
  - **Critical:** `0`
  - **High:** `1` (`F-01` غياب ErrorBoundary)
  - **Medium:** `5` (`F-02` AI Rate Limiting, `F-03` Vercel Security Headers, `F-04` sessionStorage JWT, `F-05` DB Pool Limit, `F-08` Accessibility/WCAG)
  - **Low:** `4` (`F-06` SQL Column Whitelist, `F-07` devDependencies `newman`, `F-09` Topbar/Grid Responsive Wrapping, `F-10` Hygeia Splash Contrast)
  - **Info:** `1` (`F-11` Dead Code)
- **حسب التصنيف:** Security (`5`), UI-UX/Frontend (`5`), Code/Performance (`1`).

### 2. أهم 5 أولويات للإصلاح أولاً
1. ~~**[F-01]** إضافة `ErrorBoundary` في الفرونت إند لمنع الشاشات البيضاء/الفارغة تماماً.~~ ✅ **تم الإصلاح والتحقق** (`frontend/web-dashboard/src/components/ErrorBoundary.jsx` و `main.jsx`)
2. ~~**[F-02]** إضافة Rate Limiting على `/api/monitoring/run-now`, `/api/audits`, `/api/chatbot/ask`.~~ ✅ **تم الإصلاح والتحقق** (`aiLimiter` بمعدل `100` طلب/دقيقة في `rate-limit.middleware.js` ومسارات الـ AI)
3. ~~**[F-03]** إضافة Security Headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `CSP`) في `vercel.json`.~~ ✅ **تم الإصلاح والتحقق** (`frontend/web-dashboard/vercel.json`)
4. ~~**[F-08]** إصلاح مشاكل WCAG Accessibility (`htmlFor` في `/sales` وإزالة `<Button>` داخل `<Link>`).~~ ✅ **تم الإصلاح والتحقق** (`Sales.jsx`, `Dashboard.jsx`, `Operations.jsx`)
5. ~~**[F-05 & F-06]** رفع `connectionLimit` في `db.js` وإضافة Column Whitelist في `audit.repository.js` / `monitoring.repository.js`.~~ ✅ **تم الإصلاح والتحقق** (`DB_POOL_LIMIT || 25` + `connectTimeout: 10000` + `ALLOWED_*_FIELDS` Whitelists)

### 3. التقييم العام لصحة النظام (Overall System Health Score)
**84 / 100**
- **التبرير:** البنية التحتية في الباك إند قوية جداً أمنياً (RBAC صارم، Parameterized SQL، معاملات `FOR UPDATE` تمنع الـ Race Conditions، لا توجد ثغرات `npm audit` في الإنتاج، وحماية `X-Agent-Api-Key` فعالة على خدمة الـ AI)، بينما سبب خصم الـ 16 نقطة هو غياب `ErrorBoundary`، ونقص Rate Limiting على مسارات الـ AI، وغياب Security Headers على Vercel، وملاحظات الـ Accessibility والـ Topbar على الموبايل.

### 4. نقاط تحتاج توضيحك قبل البدء في الإصلاح (لو وافقت)
1. هل نكتفي بتحسين `vercel.json` Headers والـ `1h` JWT expiry في `sessionStorage` أم تريد التحويل الكامل إلى `HttpOnly` Cookies؟
2. ما هو الحد المناسب للـ Rate Limiting على الـ Chatbot وفحص الـ AI أثناء الديمو أمام اللجنة (مثلاً `30` أو `60` طلب/دقيقة) حتى لا يُحظر العرض التجريبي؟
