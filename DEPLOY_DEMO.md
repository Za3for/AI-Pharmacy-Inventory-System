# 🚀 دليل رفع وتشغيل الديمو الحي — AI Pharmacy Inventory System

هذا الدليل يوضح خطوات رفع وتشغيل النظام كـ **Demo حي** على منصات الاستضافة السحابية (مثل **Render / Railway** للباك إند + **Vercel / Netlify** للفرونت إند + **MySQL** مُدارة مثل Aiven / Railway / PlanetScale) بدون أي تعديلات برمجية إضافية.

---

## 1. أوامر الـ Build والـ Start

### أ) الباك إند (`backend/`)
- **Root Directory:** `backend`
- **Build Command:** `npm ci` (أو `npm install`)
- **Start Command:** `npm start` (`node src/server.js`)
- **Health Check Path:** `/api/health` و `/api/health/db`

### ب) الفرونت إند (`frontend/web-dashboard/`)
- **Root Directory:** `frontend/web-dashboard`
- **Build Command:** `npm ci && npm run build`
- **Output Directory:** `dist`
- **SPA Routing:** مفعّل تلقائياً عبر:
  - [vercel.json](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/vercel.json) (لـ Vercel)
  - [public/_redirects](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/public/_redirects) (لـ Netlify / Render Static Site)

---

## 2. متغيرات البيئة المطلوبة على الاستضافة (Environment Variables)

### أ) متغيرات الباك إند (`backend`)
> راجع [backend/.env.example](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/backend/.env.example)

| المتغير | القيمة الموضحة | الوصف |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | وضع التشغيل الإنتاجي |
| `PORT` | `5000` (أو يُضبط تلقائياً من الاستضافة) | منفذ تشغيل السيرفر (`process.env.PORT`) |
| `CORS_ORIGIN` | `https://your-demo.vercel.app,http://localhost:5173` | روابط الفرونت إند المسموح بها (مفصولة بفاصلة بدون `/` في النهاية) |
| `DB_HOST` | `your-mysql-host` | عنوان خادم MySQL |
| `DB_PORT` | `3306` | منفذ MySQL |
| `DB_USER` | `your_db_user` | اسم مستخدم قاعدة البيانات |
| `DB_PASSWORD` | `your_db_password` | كلمة مرور قاعدة البيانات |
| `DB_NAME` | `pharmacy_inventory` | اسم قاعدة البيانات |
| `JWT_SECRET` | `strong-random-64-char-secret` | مفتاح توقيع التوكن (إلزامي) |
| `JWT_EXPIRES_IN` | `1h` | مدة صلاحية الجلسة |
| `AI_AGENT_API_KEY` | `(اختياري)` | مفتاح خدمة الـ AI Agents |
| `AI_CHATBOT_URL` | `https://your-ai-service/chatbot/ask` | رابط خدمة الشات بوت (يعمل المساعد المدمج تلقائياً إذا تُرك فارغاً) |
| `ADMIN_SETUP_SECRET` | `(اختياري)` | مطلوب فقط عند إعداد أول Admin من الصفر |

### ب) متغيرات الفرونت إند (`frontend/web-dashboard`)
> راجع [frontend/web-dashboard/.env.example](file:///e:/AI-PROJ/AI-Pharmacy-Inventory-System/frontend/web-dashboard/.env.example)

| المتغير | القيمة الموضحة | الوصف |
| :--- | :--- | :--- |
| `VITE_API_URL` | `https://your-backend.onrender.com/api` | رابط الـ API للباك إند مع `/api` |
| `VITE_USE_MOCK` | `false` | تشغيل البيانات الحقيقية من الباك إند |

---

## 3. تصفير وإعادة تهيئة بيانات الديمو (`Demo Seed`)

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

## 4. حسابات الدخول الجاهزة للديمو واللجنة

| الدور (`Role`) | النطاق (`Branch Scope`) | البريد الإلكتروني (`Email`) | كلمة المرور (`Password`) |
| :--- | :--- | :--- | :--- |
| **System Admin** | جميع الفروع (`All Branches`) | `memo@gmail.com` | `Memo@1234` |
| **Branch Manager** | فرع المعادي (`Maadi Branch #2`) | `test.mg@gmail.com` | `Manager@1234567` |
| **Pharmacist** | فرع المعادي (`Maadi Branch #2`) | `test.pharma@gmail.com` | `Pharma@1234` |
| **Inventory Staff** | فرع المعادي (`Maadi Branch #2`) | `test.staff@gmail.com` | `Staff@1234` |
