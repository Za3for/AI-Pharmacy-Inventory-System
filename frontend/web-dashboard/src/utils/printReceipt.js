const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function printSaleReceipt({
  receiptId,
  branchName,
  cashierName,
  createdAt,
  notes,
  items = [],
  totalAmount = 0,
  lang = 'en',
}) {
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const win = window.open('', '_blank', 'width=420,height=640');
  if (!win) return false;

  const rowsHtml = items
    .map((it) => {
      const qty = Number(it.quantity || 0);
      const unitPrice = Number(it.unitPrice ?? it.selling_price ?? 0);
      const lineTotal = Number(it.lineTotal ?? qty * unitPrice);
      return `
        <tr>
          <td style="padding:6px 4px;border-bottom:1px dashed #cbd5e1;">
            <div style="font-weight:700;">${escapeHtml(it.medicineName || it.medicine_name || 'Medicine')}</div>
            ${it.batchNumber || it.batch_number ? `<div style="font-size:11px;color:#475569;">Batch: ${escapeHtml(it.batchNumber || it.batch_number)}</div>` : ''}
          </td>
          <td style="padding:6px 4px;text-align:center;border-bottom:1px dashed #cbd5e1;">${qty}</td>
          <td style="padding:6px 4px;text-align:end;border-bottom:1px dashed #cbd5e1;">${lineTotal.toFixed(2)}</td>
        </tr>
      `;
    })
    .join('');

  const html = `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${isAr ? 'فاتورة بيع' : 'Sale Receipt'} #${escapeHtml(receiptId || 'POS')}</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, sans-serif; color: #0f172a; margin: 0; padding: 18px; max-width: 360px; }
    h2 { margin: 0 0 4px; font-size: 18px; text-align: center; }
    .meta { font-size: 12px; color: #475569; text-align: center; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 8px; }
    th { text-align: start; font-size: 11px; text-transform: uppercase; color: #475569; border-bottom: 1.5px solid #0f172a; padding: 6px 4px; }
    .total { display: flex; justify-content: space-between; font-size: 15px; font-weight: 800; margin-top: 12px; padding-top: 10px; border-top: 2px solid #0f172a; }
    .note { margin-top: 10px; font-size: 11.5px; color: #475569; }
    .footer { margin-top: 16px; text-align: center; font-size: 11px; color: #64748b; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <h2>${isAr ? 'نظام صيدلية الذكاء الاصطناعي' : 'AI Pharmacy Inventory'}</h2>
  <div class="meta">
    ${escapeHtml(branchName || (isAr ? 'الفرع الرئيسي' : 'Pharmacy Branch'))}<br/>
    ${isAr ? 'فاتورة' : 'Receipt'} #${escapeHtml(receiptId || 'POS')} · ${escapeHtml(createdAt || new Date().toLocaleString())}<br/>
    ${cashierName ? `${isAr ? 'الصيدلي:' : 'Cashier:'} ${escapeHtml(cashierName)}` : ''}
  </div>
  <table>
    <thead>
      <tr>
        <th>${isAr ? 'الصنف' : 'Item'}</th>
        <th style="text-align:center;">${isAr ? 'الكمية' : 'Qty'}</th>
        <th style="text-align:end;">${isAr ? 'الإجمالي (EGP)' : 'Total (EGP)'}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="total">
    <span>${isAr ? 'الإجمالي المستحق' : 'Grand Total'}</span>
    <span>EGP ${Number(totalAmount || 0).toFixed(2)}</span>
  </div>
  ${notes ? `<div class="note"><strong>${isAr ? 'ملاحظات:' : 'Notes:'}</strong> ${escapeHtml(notes)}</div>` : ''}
  <div class="footer">${isAr ? 'نتمنى لكم دوام الصحة والعافية' : 'Thank you — Wishing you good health'}</div>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    try {
      win.print();
    } catch {
      // ignore if user closed popup before print dialog opened
    }
  }, 150);
  return true;
}

export function printOperationDocument({
  kind = 'transfer',
  id,
  title,
  status,
  metaRows = [],
  items = [],
  notes = '',
  lang = 'en',
}) {
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const win = window.open('', '_blank', 'width=720,height=780');
  if (!win) return false;

  const metaHtml = metaRows
    .map(
      ([k, v]) =>
        `<div><span style="color:#64748b;font-size:12px;">${escapeHtml(k)}:</span> <strong>${escapeHtml(v)}</strong></div>`,
    )
    .join('');

  const rowsHtml = items
    .map(
      (it, idx) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-weight:600;">${escapeHtml(it.name || it.medicineName || '—')}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(it.batch || '—')}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:end;font-weight:700;">${Number(it.quantity || 0)}</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} #${escapeHtml(id)}</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, sans-serif; color: #0f172a; margin: 0; padding: 28px; }
    .hdr { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #0f172a; padding-bottom:12px; margin-bottom:16px; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px 18px; margin-bottom:18px; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th { text-align:start; background:#f1f5f9; padding:8px; border-bottom:1.5px solid #cbd5e1; font-size:12px; }
    .sig { display:grid; grid-template-columns:1fr 1fr; gap:40px; margin-top:44px; font-size:12.5px; color:#475569; }
    .sig-line { border-top:1px solid #94a3b8; padding-top:6px; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h2 style="margin:0;">${escapeHtml(title)} #${escapeHtml(id)}</h2>
      <div style="font-size:12px;color:#475569;margin-top:4px;">${kind === 'transfer' ? (isAr ? 'إذن تحويل مخزني' : 'Stock Transfer Waybill') : (isAr ? 'أمر شراء رسمي' : 'Official Purchase Order')}</div>
    </div>
    <div style="text-align:end;font-size:12px;">
      <strong>${escapeHtml(String(status || '').toUpperCase())}</strong><br/>
      ${escapeHtml(new Date().toLocaleString())}
    </div>
  </div>
  <div class="grid">${metaHtml}</div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>${isAr ? 'الدواء' : 'Medicine'}</th>
        <th>${isAr ? 'التشغيلة / التفاصيل' : 'Batch / Details'}</th>
        <th style="text-align:end;">${isAr ? 'الكمية' : 'Quantity'}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  ${notes ? `<p style="margin-top:16px;font-size:12.5px;"><strong>${isAr ? 'ملاحظات:' : 'Notes:'}</strong> ${escapeHtml(notes)}</p>` : ''}
  <div class="sig">
    <div class="sig-line">${isAr ? 'توقيع المسؤول / المرسل' : 'Prepared / Dispatched By'}</div>
    <div class="sig-line">${isAr ? 'توقيع المستلم' : 'Received / Verified By'}</div>
  </div>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    try {
      win.print();
    } catch {
      // ignore if user closed popup before print dialog opened
    }
  }, 150);
  return true;
}
