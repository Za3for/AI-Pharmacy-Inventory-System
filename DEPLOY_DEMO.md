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
CREATE USER IF NOT EXISTS 'ai_agents_ro'@'%' IDENTIFIED BY 'AiReadOnly2026!';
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
| `DB_PASSWORD` | `AiReadOnly2026!` | كلمة مرور مستخدم القراءة فقط |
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
npm run seed:demo
```

**ماذا يجهّز هذا الأمر؟**
- تصفير أي طلبات `pending` قديمة لفرع المعادي (`Maadi Branch`) إلى `cancelled` بدون حذف قيود `stock_movements`.
- **`Augmentin 1g Tablets` (`Min = 20`):** فرع المعادي = `5` (نقص واضح)، الفرع الرئيسي = `100` (فائض جاهز للنقل)، فرع الزمالك = `20`.
- **`Amoxil 500mg Capsules`:** فرع المعادي = `40` (جاهز لاختبار البيع والمرتجع POS).
- **`Cefotax 1g Vial` (`Min = 20`):** فرع المعادي = `3` وبقية الفروع = `5` (لا يوجد فائض — جاهز لاختبار طلب الشراء).

---

## 5. حسابات الدخول للديمو واللجنة

### أ) الحساب الحي المنشور (`Live Demo`)
| الدور (`Role`) | النطاق (`Branch Scope`) | البريد الإلكتروني (`Email`) | كلمة المرور (`Password`) |
| :--- | :--- | :--- | :--- |
| **System Admin** | جميع الفروع (`All Branches`) | `msalah130272@gmail.com` | `Ogb@1ghpwqr#` |

### ب) الحسابات المولّدة محلياً عبر `npm run seed:demo`
| الدور (`Role`) | النطاق (`Branch Scope`) | البريد الإلكتروني (`Email`) | كلمة المرور (`Password`) |
| :--- | :--- | :--- | :--- |
| **System Admin** | جميع الفروع (`All Branches`) | `memo@gmail.com` | `Memo@1234` |
| **Branch Manager** | فرع المعادي (`Maadi Branch #2`) | `test.mg@gmail.com` | `Manager@1234567` |
| **Pharmacist** | فرع المعادي (`Maadi Branch #2`) | `test.pharma@gmail.com` | `Pharma@1234` |
| **Inventory Staff** | فرع المعادي (`Maadi Branch #2`) | `test.staff@gmail.com` | `Staff@1234` |
