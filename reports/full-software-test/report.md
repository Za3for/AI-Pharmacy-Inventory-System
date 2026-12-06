# تقرير فحص الأمان والتزامن والتحمّل الشامل (Security, Concurrency & Load Audit)

**المشروع:** AI-Pharmacy-Inventory-System  
**التاريخ:** 2026-12-06  
**البيئة المختبرة:** `http://localhost:5000` + MySQL `pharmacy_inventory` (Local Test/Seed DB)  
**ملاحظة مهمة:** هذا التقرير توثيقي فقط — لم يتم تعديل أي ملف من ملفات الكود التطبيقي (`backend/src`, `frontend/web-dashboard/src`).

---

## الملخص التنفيذي

| المحور | الحالة | الخلاصة |
| :--- | :---: | :--- |
| **RBAC & IDOR (عزل الفروع والأدوار)** | **ناجح** | `16 / 16` حالة اختبار حي أعادت `403` / `401` بدقة للمحاولات غير المصرح بها، و`200` للمصرح به فقط. |
| **أمان استعلامات SQL** | **ناجح** | جميع الـ Repositories تستخدم Parameterized Queries (`?`)، مع ملاحظة تحسين واحدة لـ `Object.keys(fields)` في `audit.repository.js` و `monitoring.repository.js`. |
| **المصادقة، التشفير، والرؤوس الأمنية** | **ناجح (مع توصيات)** | `helmet`, `cors`, `express.json({ limit: "10kb" })`, `bcrypt`, `JWT` (`1h`), وإخفاء الـ Stack Trace في `error.middleware.js` تعمل بنجاح؛ ينقص Rate Limiting على مسارات AI المكلفة. |
| **حماية المدخلات و `npm audit`** | **ناجح** | Frontend `0` ثغرات؛ Backend Production (`npm audit --omit=dev`) `0` ثغرات (`21` ثغرة في `devDependencies` فقط ضمن `newman`). |
| **التزامن وقفل الصفوف (`FOR UPDATE`)** | **ناجح** | اختبار `Promise.all` لـ 10 طلبات بيع متزامنة و10 طلبات إتمام نقل متزامنة لم ينتج عنه أي رصيد سالب أو تكرار استلام. |
| **اختبار الضغط (50 و 100 مستخدم)** | **ناجح** | **50 مستخدم:** `3,353` طلب (`221.2 req/s`, `0%` أخطاء, `p95=311ms`). **100 مستخدم:** `4,794` طلب (`314.6 req/s`, `0%` أخطاء, `p95=419ms`). |
| **الاعتمادية والتعافي** | **ناجح (مع توصية)** | `withTransaction` ينفذ `ROLLBACK` ويطلق الـ connection في `finally`، و`server.js` يدعم `SIGINT`/`SIGTERM` Graceful Shutdown. |

---

## القسم 1: مراجعة الأمان (Defensive Security & RBAC Audit)

### 1.1 عزل الصلاحيات و IDOR (تم التحقق بالكود والاختبار الحي)
- **آلية التحقق:** تعتمد جميع الـ Controllers على `req.user` المستخرج من توكن JWT المصادق عليه عبر `authenticateToken` (`backend/src/shared/middleware/auth.middleware.js`) ودالة `resolveScopedBranchId` (`backend/src/shared/utils/branch-scope.js:12-40`) التي تجبر غير الأدمن على `user.branchId` وترفض أي `branch_id` مخالف بـ `403`.
- **نتيجة الاختبار الحي (`16 / 16`):**
  - `Pharmacist` يقرأ مخزون فرع `3` (`GET /api/inventory?branch_id=3`) ← **`HTTP 403`**
  - `Manager` يقرأ مخزون فرع `3` (`GET /api/inventory?branch_id=3`) ← **`HTTP 403`**
  - `Inventory Staff` يقرأ مخزون فرع `1` (`GET /api/inventory?branch_id=1`) ← **`HTTP 403`**
  - `Pharmacist` يقرأ مبيعات فرع `1` (`GET /api/sales?branch_id=1`) ← **`HTTP 403`**
  - `Pharmacist` / `Staff` يعتمدان تحويل أو شراء (`PATCH /transfers/27/approve`, `/purchases/15/approve`) ← **`HTTP 403`**
  - `Pharmacist` يعدّل المخزون يدوياً (`POST /api/inventory/adjust`) ← **`HTTP 403`**
  - `Manager` يصل إلى `/users`, `POST /branches`, `/reports/audit-logs`, `POST /monitoring/run-now`, `/simulation/status` ← **`HTTP 403`**
  - `Inventory Staff` يصل إلى `/sales` ← **`HTTP 403`**
  - طلب بدون توكن على `/api/inventory` ← **`HTTP 401`**
  - `Pharmacist` يقرأ التحويلات لفرعه (`GET /api/transfers`) ← **`HTTP 200`** (قراءة فقط ضمن فرعه وفق الصلاحيات).
- **تحصين إضافي في MySQL:** مستخدم قاعدة البيانات `pharmacy_app@localhost` ممنوع من `DELETE` على جدول `stock_movements` (`ER_TABLEACCESS_DENIED_ERROR`) مما يحمي سجل حركات المخزون كدفتر قيود غير قابل للحذف.

### 1.2 أمان استعلامات SQL (Query Safety Audit)
- جميع ملفات `*.repository.js` تستخدم Parameterized Queries (`?`) للقيم والـ `LIMIT` (`sale.repository.js:54-55`).
- **ملاحظة [Low]:** في `backend/src/features/audits/audit.repository.js:71-79, 336-340` و `backend/src/features/monitoring/monitoring.repository.js:288-290` يتم بناء `SET ${sets}` عبر `Object.keys(fields)`. رغم أن المدخلات تأتي من خدمات داخلية وليست من `req.body` مباشرة، يُنصح بإضافة Whitelist صريح لأسماء الأعمدة المسموح بتحديثها داخل كل Repository.

### 1.3 المصادقة، الرؤوس الأمنية، و Rate Limiting
- **JWT & Auth (`backend/src/config/env.js:10-23, 76-79`):** يفرض وجود `JWT_SECRET` عند التشغيل (`expiresIn: "1h"` افتراضياً)، ويستخدم `bcrypt` لتشفير كلمات المرور.
- **Headers & Payload (`backend/src/app.js:31-36`):** مفعّل `app.disable("x-powered-by")`, `helmet()`, `cors({ origin: env.corsOrigin })`, وحد حجم JSON `express.json({ limit: "10kb" })`.
- **Error Handling (`backend/src/shared/middleware/error.middleware.js:59-66`):** يسجّل الخطأ في الـ server console ويرد بـ `{"success": false, "message": "Internal server error."}` بدون كشف Stack Traces للعميل.
- **ثغرة متوسطة [Medium]:** `rate-limit.middleware.js` مفعّل على `auth.routes.js` و `user.routes.js` فقط، وغير مفعّل على مسارات AI المكلفة (`POST /api/monitoring/run-now`، `POST /api/audits`، `POST /api/chatbot/ask`، و`POST /api/simulation/*`).

### 1.4 فحص الاعتماديات (`npm audit`)
- **`frontend/web-dashboard`:** `0 vulnerabilities`.
- **`backend` (`npm audit --omit=dev`):** `0 vulnerabilities` في حزم الإنتاج.
- **`backend` (`npm audit` شاملة `devDependencies`):** `21` ثغرة (`1 critical`, `12 high`, `8 moderate`) جميعها تابعة لحزمة الاختبار التطويرية `newman` (`handlebars`, `@faker-js/faker`, `lodash`, `node-forge`, `qs`, `flatted`, `underscore`, `uuid`).

---

## القسم 2: اختبار التزامن وسلامة المعاملات (Concurrency & Transaction Integrity)

### 2.1 مراجعة الكود (`withTransaction` و `FOR UPDATE`)
- `backend/src/shared/utils/branch-scope.js:49-66`: تنفذ `withTransaction` `beginTransaction()` ← تنفيذ العملية ← `commit()`، وفي حالة أي خطأ تنفذ `rollback()`، وتطلق الـ connection في `finally { conn.release(); }`.
- العمليات الحساسة (`sale.service.js`, `transfer.service.js`, `purchase.service.js`, `inventory.service.js`, `recommendation.service.js`) تقفل صفوف المخزون والطلبات عبر `SELECT ... FOR UPDATE` قبل الخصم أو التعديل.

### 2.2 نتائج اختبار التزامن الفعلي (`Promise.all`)
1. **تزامن البيع من رصيد محدود (رصيد `5` وحدات — `10` طلبات متزامنة × `2` وحدة):**
   - النتيجة: نجح طلبان فقط (**`HTTP 201`: 2**) ورُفضت 8 طلبات (**`4xx`: 8**).
   - الرصيد النهائي في `inventory`: **`quantity = 1, reserved_quantity = 0`** (لم ينزل للسالب أبداً).
   - `stock_movements`: سُجلت **حركتان** بإجمالي **`4` وحدات** (تطابق تام `5 - 4 = 1`).
2. **تزامن تأكيد استلام التحويل (`10` طلبات متزامنة على `PATCH /api/transfers/:id/complete`):**
   - النتيجة: نجح طلب واحد فقط (**`HTTP 200`: 1**) ورُفضت 9 طلبات (**`4xx`: 9**).
   - الرصيد في الفرع المستلم: زاد **مرة واحدة فقط** (`1` وحدة)، وسُجلت حركة `transfer_in` **واحدة فقط**.

---

## القسم 3: اختبار الضغط وتحمّل السيرفر (Load & Stress Testing)

### 3.1 إعدادات MySQL Connection Pool (`backend/src/config/db.js:7-34`)
- `connectionLimit: 10`, `waitForConnections: true`, `queueLimit: 0`.
- **ملاحظة [Medium]:** حجم `connectionLimit: 10` صغير نسبياً لتطبيق إنتاجي، و`queueLimit: 0` يجعل طابور الانتظار غير محدود بدون `connectTimeout` أو مهلة انتظار للـ pool تحت الضغط الشديد جداً.

### 3.2 نتائج اختبار الضغط (المسارات: `/api/inventory`, `/api/sales`, `/api/reports/low-stock`, `/api/recommendations`)
| المستوى | المدة | إجمالي الطلبات | الطلبات/ثانية (RPS) | نسبة الأخطاء (`Error Rate`) | `p50` | `p95` | `Max` |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **50 مستخدم متزامن** | `15.16s` | `3,353` | `221.2 req/s` | **`0%`** (`3,353 × HTTP 200`) | `222 ms` | `311 ms` | `487 ms` |
| **100 مستخدم متزامن** | `15.24s` | `4,794` | `314.6 req/s` | **`0%`** (`4,794 × HTTP 200`) | `304 ms` | `419 ms` | `629 ms` |

- لم تحدث أي أخطاء `ER_CON_COUNT_ERROR` أو Deadlocks أو Timeouts، وعاد `/api/health/db` بـ `HTTP 200` فور انتهاء الضغط.

### 3.3 أبطأ 3 استعلامات SQL وفرص التحسين بالفهارس (`INDEX`)
1. **`GET /api/sales` (`sale.repository.js:54`):** جدول `stock_movements` يملك فهارس منفصلة على `branch_id` و `created_at` فقط؛ يُوصى بإضافة فهرس مركّب `(movement_type, branch_id, movement_id DESC)` لتسريع قراءة المبيعات والمرتجعات.
2. **`GET /api/reports/low-stock` (`report.repository.js:72-92`):** يستخدم `CROSS JOIN` بين `branches` و `medicines` مع تجميع `batches` و `inventory`؛ يُوصى بإضافة فهرس مركّب على `batches(medicine_id, expiry_date, batch_id)`.
3. **`GET /api/recommendations` (`recommendation.repository.js`):** جدول `ai_recommendations` يملك فهارس منفردة على `status` و `target_branch_id`؛ يُوصى بإضافة فهرس مركّب `(status, target_branch_id, recommendation_id DESC)`.

---

## القسم 4: اختبار الاعتمادية والتعافي (Reliability & Rollback)
- **Transaction Rollback:** مضمون في `withTransaction` (`branch-scope.js:56-65`) لجميع عمليات البيع، المرتجع، التحويل، والشراء.
- **Graceful Shutdown (`backend/src/server.js:24-38`):** يستمع لـ `SIGINT` و `SIGTERM` ويغلق خادم HTTP ثم `pool.end()`.
- **ملاحظة [Low]:** يُنصح بإضافة timeout احتياطي (مثلاً 10 ثوانٍ) داخل `shutdown()` وإغلاق `pool.readPool` صراحةً إذا كان منفصلاً عن `pool` الأساسي، بالإضافة لإيقاف أي مؤقتات في `monitoring.scheduler.js` عند الإغلاق.

---

## جدول الثغرات والملاحظات المصنفة حسب الخطورة والإصلاحات المقترحة

| الخطورة | الموقع | المشكلة | الإصلاح المقترح |
| :---: | :--- | :--- | :--- |
| **Medium** | `monitoring.routes.js`, `audit.routes.js`, `chatbot.routes.js` | غياب Rate Limiting على مسارات AI المكلفة (`/run-now`, `/audits`, `/chatbot/ask`) | تطبيق `createRateLimiter` بحد مناسب (مثلاً 20–30 طلب/دقيقة) على مسارات الـ AI والـ Chatbot. |
| **Medium** | `backend/src/config/db.js:14-15` | `connectionLimit: 10` صغير نسبياً و `queueLimit: 0` غير محدود | رفع `connectionLimit` إلى `25-50` (حسب خطة MySQL) وضبط `queueLimit` و `connectTimeout`. |
| **Medium** | `backend/package.json` (`devDependencies`) | وجود `21` ثغرة تابعة لأداة الاختبار `newman` | تحديث أو استبدال `newman` في `devDependencies` (حزم الإنتاج نظيفة `0` ثغرات). |
| **Low** | `stock_movements`, `batches`, `ai_recommendations` | غياب فهارس مركّبة للاستعلامات المتكررة | إضافة الفهارس المركّبة المقترحة في القسم 3.3 لتحسين زمن الاستجابة مع نمو البيانات. |
| **Low** | `audit.repository.js:73`, `monitoring.repository.js:288` | بناء `SET` ديناميكياً عبر `Object.keys(fields)` | إضافة قائمة بيضاء (Whitelist) لأسماء الأعمدة المسموح بتحديثها. |
| **Low** | `backend/src/server.js:24-38` | عدم وجود force-exit timeout في `shutdown()` وإغلاق `readPool` | إضافة `setTimeout(..., 10000).unref()` وإغلاق `readPool` عند اختلافه عن `pool`. |
