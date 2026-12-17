# 🚀 دليل رفع وتشغيل الديمو الحي — AI Pharmacy Inventory System

هذا الدليل يوضح خطوات رفع وتشغيل المنظومة كاملة كـ **Demo حي** متوافق مع [`README.md`](./README.md) على:
- **Frontend:** Vercel (`https://ai-pharmacy-inventory-system-one.vercel.app`)
- **Backend API:** Railway (`https://ai-pharmacy-inventory-system-production.up.railway.app`)
- **AI Engine (`AI/`):** Railway (`python run_chatbot_service.py`)
- **Database:** Railway Managed **MySQL**

---

## 1. أوامر الـ Build والـ Start

### أ) الباك إند (`backend/`)
- **Root Directory:** `backend`
- **Build Command:** `npm ci` (أو `npm install`)
- **Start Command:** `npm start` (`node src/server.js`)
- **Health Check Path:** `/api/health` و `/api/health/db`

### ب) خدمة الذكاء الاصطناعي (`AI/`)
- **Root Directory:** `AI`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `python run_chatbot_service.py`
- **Target Port (Networking):** `8001`
- **Health Check Path:** `/health` (يُرجع `200 {"status": "ok"}`)
- **Endpoints المتاحة داخلياً للباك إند (محمية بـ `X-Agent-Api-Key`):**
  - `POST /chatbot/ask` (مساعد الشات بوت القرائي)
  - `POST /audit/run` (خط أنابيب الـ 3 Agents للـ Full AI Audit)
  - `POST /simulation/run` (مركز المحاكاة المعزول)

### ج) الفرونت إند (`frontend/web-dashboard/`)
- **Root Directory:** `frontend/web-dashboard`
- **Build Command:** `npm ci && npm run build`
- **Output Directory:** `dist`
- **SPA Routing:** مفعّل تلقائياً عبر:
  - [vercel.json](./frontend/web-dashboard/vercel.json) (لـ Vercel)
  - [public/_redirects](./frontend/web-dashboard/public/_redirects) (لـ Netlify / Render Static Site)

---

## 2. عزل قاعدة البيانات للـ AI (`ai_agents_ro` — READ-ONLY)

لضمان أن خدمة الـ AI والشات بوت تتصل بقاعدة البيانات بصلاحية **`SELECT` فقط** (كما هو موثق في [`README.md`](./README.md) و[`THREAT_MODEL.md`](./THREAT_MODEL.md)):

```sql
CREATE USER IF NOT EXISTS 'ai_agents_ro'@'%' IDENTIFIED BY '<STRONG_READONLY_PASSWORD>';
GRANT SELECT ON railway.* TO 'ai_agents_ro'@'%';
FLUSH PRIVILEGES;
```
> استبدل `railway` باسم قاعدة البيانات الفعلي (`DB_NAME`) إذا كان مختلفاً.

---

## 3. متغيرات البيئة المطلوبة على الاستضافة (Environment Variables)

### أ) متغيرات الباك إند (`backend`)
> راجع [backend/.env.example](./backend/.env.example)

| المتغير | القيمة الموضحة | الوصف |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | وضع التشغيل الإنتاجي |
| `PORT` | `8080` (أو يُضبط تلقائياً من الاستضافة) | منفذ تشغيل السيرفر (`process.env.PORT`) |
| `CORS_ORIGIN` | `https://ai-pharmacy-inventory-system-one.vercel.app` | روابط الفرونت إند المسموح بها (مفصولة بفاصلة بدون `/` في النهاية) |
| `DB_HOST` | `your-mysql-host` | عنوان خادم MySQL |
| `DB_PORT` | `3306` | منفذ MySQL |
| `DB_USER` | `your_backend_db_user` | اسم مستخدم قاعدة البيانات للباك إند (R/W) |
| `DB_PASSWORD` | `your_db_password` | كلمة مرور قاعدة البيانات |
| `DB_NAME` | `railway` | اسم قاعدة البيانات |
| `JWT_SECRET` | `strong-random-64-char-secret` | مفتاح توقيع التوكن (إلزامي) |
| `JWT_EXPIRES_IN` | `1h` | مدة صلاحية الجلسة |
| `AI_AGENT_API_KEY` | `strong-shared-secret` | مفتاح مشترك للمصادقة مع خدمة الـ AI (`X-Agent-Api-Key`) |
| `AI_CHATBOT_URL` | `https://your-ai-service.up.railway.app/chatbot/ask` | رابط خدمة الـ AI (يُشتق منه `/audit/run` و`/simulation/run` تلقائياً) |
| `ADMIN_SETUP_SECRET` | `(اختياري)` | مطلوب فقط عند إعداد أول Admin من الصفر |

### ب) متغيرات خدمة الذكاء الاصطناعي (`AI`)

| المتغير | القيمة الموضحة | الوصف |
| :--- | :--- | :--- |
| `DB_HOST` | `your-mysql-host` | عنوان خادم MySQL |
| `DB_PORT` | `3306` | منفذ MySQL |
| `DB_USER` | `ai_agents_ro` | مستخدم القراءة فقط (`SELECT` فقط) |
| `DB_PASSWORD` | `<strong-readonly-db-password>` | كلمة مرور مستخدم القراءة فقط (تُضبط في Railway Variables فقط) |
| `DB_NAME` | `railway` | اسم قاعدة البيانات |
| `AI_AGENT_API_KEY` | `strong-shared-secret` | مطابق تماماً لقيمة الباك إند |
| `PORT` / `CHATBOT_PORT` | `8001` | منفذ تشغيل خدمة بايثون |

### ج) متغيرات الفرونت إند (`frontend/web-dashboard`)
> راجع [frontend/web-dashboard/.env.example](./frontend/web-dashboard/.env.example)

| المتغير | القيمة الموضحة | الوصف |
| :--- | :--- | :--- |
| `VITE_API_URL` | `https://ai-pharmacy-inventory-system-production.up.railway.app/api` | رابط الـ API للباك إند مع `/api` |
| `VITE_USE_MOCK` | `false` | تشغيل البيانات الحقيقية من الباك إند (`Zero-Mock`) |

---

## 4. تصفير وإعادة تهيئة بيانات الديمو (`Demo Seed`)

لضمان بداية نظيفة ومتكررة (**Idempotent**) قبل تصوير الفيديو أو عرض اللجنة (تفعيل الفروع الخمسة + الحسابات الأربعة + سيناريو النقص والفائض والبيع والمشتريات):

```bash
cd backend
ALLOW_DEMO_SEED=true npm run seed:demo
```

> **حماية الإنتاج:** سكربتات الـ Seed محظورة تلقائياً عند `NODE_ENV=production` ولا تعمل محلياً إلا عند تمرير `ALLOW_DEMO_SEED=true` صراحةً.

---

## 5. إعداد الحسابات (بدون تخزين كلمات مرور في التوثيق)

- **حسابات الإنتاج:** يتم إنشاء أول Admin عبر `POST /api/auth/setup-admin` باستخدام `INITIAL_ADMIN_SETUP_SECRET` المخزّن في متغيرات البيئة (ويُقفل المسار تلقائياً بعد أول إنشاء).
- **فصل الديمو عن الإنتاج:** لكل سلسلة صيدليات قاعدة بيانات مستقلة (`Dedicated DB`) وبيانات اعتماد منفصلة تماماً عن بيئة الديمو.
- **حسابات التطوير المحلي:** عند تشغيل `ALLOW_DEMO_SEED=true npm run seed:demo` محلياً فقط، تُنشأ حسابات تجريبية محلية معزولة عن الإنتاج (ولا تُستخدم أبداً على بيئة الإنتاج).
