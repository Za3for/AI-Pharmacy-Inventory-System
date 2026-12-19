# Local Pharmacy Deployment Guide (Docker + Optional Cloudflare Tunnel)

هذا الدليل يشرح كيفية تشغيل السيستم بالكامل **Local داخل الصيدلية** (بدون إنترنت للكاشير) مع إمكانية فتحه للأدمن من أي مكان عبر **Cloudflare Tunnel**.

---

## 1. المتطلبات على جهاز السيرفر في الصيدلية
- تثبيت **Docker Desktop** (على Windows أو Linux).
- عمل Static Local IP للجهاز من الراوتر (مثلاً `192.168.1.50`).

## 2. التشغيل في 3 خطوات
1. انسخ ملف الإعدادات وعدّل الباسوردات والـ LAN IP:
   ```bash
   cp .env.local.example .env
   ```
2. شغّل السيستم بالكامل (MySQL + Backend + Python AI + Frontend Nginx):
   ```bash
   docker compose up -d --build
   ```
3. افتح السيستم من أي جهاز كاشير في نفس الصيدلية عبر Chrome:
   - على جهاز السيرفر: `http://localhost`
   - على باقي أجهزة الكاشير: `http://192.168.1.50`
   - **شغال 100% حتى لو الإنترنت مقطوع تماماً.**

## 3. فتح السيستم للأدمن من الموبايل/البيت (اختياري — مجاني)
1. أنشئ Tunnel من لوحة **Cloudflare Zero Trust** ووجّه الدومين (مثلاً `alshifa.yourdomain.com`) إلى `http://frontend:80`.
2. ضع الـ `CLOUDFLARE_TUNNEL_TOKEN` في ملف `.env` (وأضف الدومين في `CORS_ORIGIN`).
3. شغّل السيستم مع الـ Tunnel:
   ```bash
   docker compose --profile tunnel up -d
   ```

## 4. النسخ الاحتياطي اليومي (Backup)
لأخذ نسخة احتياطية فورية من الداتابيز:
```bash
docker exec pharmacy_mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" pharmacy_inventory > backup_$(date +%F).sql
```
