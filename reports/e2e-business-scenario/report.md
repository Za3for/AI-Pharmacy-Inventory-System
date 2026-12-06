# تقرير اختبار السيناريو المتكامل (End-to-End Business Scenario)

**التاريخ:** 2026-12-06  
**البيئة:** `http://127.0.0.1:5173` + `http://localhost:5000` + MySQL `pharmacy_inventory` (بموافقة المستخدم على قاعدة البيانات التجريبية)  
**الفروع المختبرة:**  
- **فرع A:** `Maadi Branch` (`branch_id = 2`) — مرتبط بحسابات الاختبار (`test.mg@gmail.com`, `test.pharma@gmail.com`, `test.staff@gmail.com`)  
- **فرع B:** `Main Branch - Nasr City` (`branch_id = 1`)  
- **فرع C:** `Zamalek Branch` (`branch_id = 3`)  
- **Admin:** `memo@gmail.com`

---

## 1. قائمة التحقق اليدوية (17 بنداً)

| # | البند | النتيجة | الإثبات من الواجهة وقاعدة البيانات |
| :-: | :--- | :---: | :--- |
| 1 | الصيدلي يرى بيانات فرعه فقط | **ناجح** | حساب `test.pharma@gmail.com` في `/` و `/inventory` يعرض `Maadi Branch` فقط (`1,792` وحدة، `Augmentin 1g Tablets = 5`)، وعند طلب `/inventory?branch_id=3` لا تظهر أي بيانات لفرع الزمالك. |
| 2 | الصيدلي يسجل نقص الدواء | **ناجح** | من `/recommendations` أرسل بلاغ نقص لـ `Augmentin 1g Tablets` (15 وحدة) ← `POST /api/recommendations/report-shortage` (**HTTP `201`**)، وسُجّل في `audit_logs` (`log_id: 76`, `SHORTAGE_REPORTED_TO_ADMIN`, `entity_id: 43`). |
| 3 | الصيدلي لا يستطيع اعتماد الطلب | **ناجح** | صفحة `/recommendations` لا تعرض أي أزرار `Approve`/`Reject` للصيدلي، ومحاولة فتح `/operations` تُظهر `Access Denied` (ويفرض الباك إند `authorizeRoles("admin", "manager")`). |
| 4 | مسؤول المخزون ينشئ طلب نقل | **ناجح** | حساب `test.staff@gmail.com` أنشأ طلب نقل `15` وحدة `Augmentin 1g Tablets` (`batch_id = 1`) من `Main Branch` (`1`) إلى `Maadi Branch` (`2`) ← `POST /api/transfers` (**HTTP `201`**, `transfer_id = 27`, `status = 'pending'`), وحجز الباك إند `reserved_quantity = 15` في فرع `1` مع بقاء `quantity = 5` في فرع `2` و `100` في فرع `1`. |
| 5 | مسؤول المخزون لا يستطيع الاعتماد | **ناجح** | تبويب `Transfers` لا يعرض أزرار `Approve`/`Reject` لـ `test.staff@gmail.com`، ويمنعه الباك إند (`authorizeRoles("admin", "manager")`). |
| 6 | المدير يستقبل إشعار الطلب | **ناجح** | بعد تعديل `transfer.service.js` وإنشاء طلب النقل `#28` من `test.staff@gmail.com`، ظهر إشعار **`New Transfer Request #28`** فوراً في `/notifications` لحساب `test.mg@gmail.com` (`Unread Notifications: 2`) وفي جدول `notifications`. |
| 7 | المدير يعتمد الطلب | **ناجح (للمشتريات) / ملاحظة صلاحية للنقل** | اعتمد `test.mg@gmail.com` طلب الشراء `#15` بنجاح (`HTTP 200`, `audit_log #81 PURCHASE_APPROVED`). أما طلب النقل `#27` (`B → A`) فرفضه الباك إند لمدير فرع المعادي بـ `403` (`Only the source branch or an admin can perform this action.`) لأن الفرع المصدر (`Main Branch`) أو `Admin` فقط يملكان حق الموافقة على إخراج مخزون الفرع المصدر؛ لذا تم اعتماده وشحنه عبر `Admin` (`memo@gmail.com` — `log #82 TRANSFER_APPROVED`، `log #83 TRANSFER_DISPATCHED`). |
| 8 | Admin يرى الفروع كلها | **ناجح** | حساب `memo@gmail.com` يعرض في `/` و `/branches` جميع الفروع الخمسة (`Main`, `Maadi`, `Zamalek`, `Alexandria`, `Giza`) بإجمالي `11,859` وحدة. |
| 9 | AI Monitoring يكتشف النقص والفائض | **ناجح** | في `/ai-monitoring` تم تشغيل `Run Auto-Scan Now` (`POST /api/monitoring/run-now` **HTTP `200`**, `duration_ms: 2155`, `alerts_processed: 60`)، واكتشف `ALT-134650-35` (`Augmentin 1g Tablets` في `Maadi Branch` `5 / 20`, `TRANSFER OPPORTUNITY`) و `SURPLUS INVENTORY` في الفروع الأخرى. |
| 10 | Decision Agent يقترح نقلاً منطقياً | **ناجح** | في `/recommendations` ظهرت توصيات `Decision Agent` لنقل `Augmentin 1g Tablets` من `Main Branch - Nasr City` (فائض `100` وحدة) إلى الفروع المحتاجة بكميات منطقية. |
| 11 | Validation Agent يراجع التوصية | **ناجح** | الوكيل الثالث (`Agent 3: Validation Agent` — `Healthy`) راجع التوصيات وأظهرت البطاقات `"Validated automatically by Validation Agent (read-only)"` مع التحقق من الصلاحيات والمخزون الحي. |
| 12 | مسؤول المخزون يستلم الشحنة | **ناجح** | بعد شحن `#27` (`in_transit`)، قام `test.staff@gmail.com` في `/operations?tab=receiving` بالضغط على `Confirm Receipt` ← `POST /api/transfers/27/complete` (**HTTP `200`**) وتحوّلت الحالة إلى `completed`. |
| 13 | المخزون يتحدث بعد الاستلام (من 5 إلى 20) | **ناجح** | في `/inventory` وفي جدول `inventory` بقاعدة البيانات: ارتفع رصيد `Augmentin 1g Tablets` (`batch_id = 1`) في `Maadi Branch` من `5` إلى **`20`** (`reserved_quantity = 0`)، وانخفض في `Main Branch` من `100` إلى **`85`** (`reserved_quantity = 0`). |
| 14 | Stock Movements يسجل الحركة | **ناجح** | سُجلت الحركات في `stock_movements`: `860` (`transfer_out`, فرع `1`, `-15`), `861` (`transfer_in`, فرع `2`, `+15`), بالإضافة إلى `858` (`sale`), `859` (`return`), `862` (`purchase`). |
| 15 | Audit Logs يسجل العمليات | **ناجح** | سُجلت السلسلة الكاملة في `audit_logs` (`76..85`) وظهرت في `/reports?tab=audit`: `SHORTAGE_REPORTED_TO_ADMIN`, `SALE_RECORDED`, `SALE_RETURN_RECORDED`, `TRANSFER_REQUESTED`, `PURCHASE_CREATED`, `PURCHASE_APPROVED`, `TRANSFER_APPROVED`, `TRANSFER_DISPATCHED`, `TRANSFER_COMPLETED`, `PURCHASE_RECEIVED`. |
| 16 | لا يمكن تكرار الاستلام وإضافة الكمية مرتين | **ناجح** | تم فتح تبويبين قبل الاستلام، وبعد تأكيد الاستلام في التبويب الأول، أرسل التبويب الثاني طلباً مكرراً لـ `/transfers/27/complete` فرفضه الباك إند بـ **HTTP `400`** (`"Only in_transit transfers can be completed."`) دون أي زيادة مكررة في المخزون. |
| 17 | الواجهات الثلاث الأخرى ترى الحالة المحدثة | **ناجح** | الصيدلي يرى `Augmentin = 20` و `Cefotax = 23`؛ المدير يرى `#27 Completed` و `#15 received`؛ والأدمن يرى كامل الحركة في `/reports?tab=audit` مع استمرار عزل الصلاحيات (`Access Denied`). |

---

## 2. نتيجة اختبار البيع والمرتجع + سيناريو الشراء الإضافي
- **اختبار البيع والمرتجع (`test.pharma@gmail.com` على `/sales`):** **ناجح** — بيع وحدة من `Amoxil 500mg Capsules` (`sale_id = 224`, **HTTP `201`**)، ثم `Return 1` (**HTTP `201`**)، وظهور `Returned 1` / `Fully Returned` و `Processed Returns (1)`، وتحديث `stock_movements` (`858`, `859`) وعودة الرصيد في فرع المعادي إلى `35`.
- **سيناريو الشراء الإضافي (`Cefotax 1g Vial`, `purchase_id = 15`):** **ناجح** — إنشاء أمر شراء لـ `20` وحدة من `test.staff` (**HTTP `201`**) ← اعتماده من مدير الفرع `test.mg` (**HTTP `200`**) ← استلامه من `test.staff` عبر `Confirm Delivery` (**HTTP `200`**) ← إضافة تشغيلة `PO15-M5-2561` بـ `20` وحدة ليصبح إجمالي فرع المعادي `23` (`3 + 20`)، مع تسجيل `stock_movements #862` و `audit_logs #80, #81, #85`.

---

## 3. الأخطاء والملاحظات المكتشفة وتم إصلاحها
1. **تم إصلاحه — إظهار أزرار اعتماد النقل للفرع المستلم (`Operations.jsx`):** تم تقييد ظهور `Approve`/`Reject` بـ `isAdmin || user.branchId === t.fromBranchId`.
2. **تم إصلاحه — غياب أزرار `Dispatch` و `Confirm PO Delivery` (`Operations.jsx` + `pharmacyApi.js`):** تمت إضافة زر `Dispatch` على التحويلات المعتمدة وزر `Confirm Delivery` على أوامر الشراء المعتمدة وتصحيح اسم الحقل إلى `received_quantity`.
3. **تم إصلاحه — إشعار مدير الفرع عند إنشاء طلب نقل (`transfer.service.js`):** تم إرسال إشعارات تلقائية لمدير الفرع المصدر، مدير الفرع المستلم، والأدمن في جدول `notifications`، وتم التحقق من ظهوره في `/notifications` على طلب `#28`.
4. **تم إصلاحه — عرض `Purchase #15` / `Qty: 0` و `Current Qty: 0` (`purchase.repository.js` + `pharmacyApi.js`):** أرجع `GET /api/purchases` أسماء الأدوية و `total_quantity` المجمعة (`#15: Cefotax 1g Vial · 20`)، وتمت قراءة `usable_available_quantity` في `getAlerts` لتظهر الكميات الحقيقية (`Voltaren: 9`, `Amaryl: 17`, `Augmentin: 20`).
5. **تم إصلاحه — أداء صفحة `/recommendations` (`Recommendations.jsx`):** تمت إضافة Pagination (10 بطاقات في الصفحة) مع أزرار `Previous`/`Next`، وتم التحقق من عملها على `Page 1 of 2 (16 recommendations)` و `Page 2 of 2`.

---

## 4. نتائج التحقق البرمجي النهائية
- **Backend Tests (`cd backend; npm test`):** `70` اختبار في `16` suite (`70 pass`, `0 fail`, `0 skipped`).
- **Frontend Production Build (`cd frontend\web-dashboard; npm run build`):** `PASS` (`exit code 0`).
- **Browser Console & Network:** `0` أخطاء console و `0` أخطاء شبكة `>=400`.
