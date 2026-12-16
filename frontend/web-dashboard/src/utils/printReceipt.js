const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const buildQrSvg = (seedText = '') => {
  const size = 21;
  const cells = [];
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
  const finderOn = (r, c) => {
    const lr = r >= size - 7 ? r - (size - 7) : r;
    const lc = c >= size - 7 ? c - (size - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      let on = false;
      if (isFinder(r, c)) {
        on = finderOn(r, c);
      } else {
        h ^= (r * 31 + c * 17) & 0xff;
        h = Math.imul(h, 16777619);
        on = (h >>> 3) % 2 === 0;
      }
      if (on) {
        cells.push(`<rect x="${c * 4}" y="${r * 4}" width="4" height="4" fill="#0f172a"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="84" height="84" viewBox="0 0 ${size * 4} ${size * 4}" shape-rendering="crispEdges">${cells.join('')}</svg>`;
};

const buildBarcodeSvg = (codeText = '') => {
  const s = String(codeText || '000000');
  const bars = [];
  let x = 4;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    for (let b = 0; b < 4; b += 1) {
      const w = ((ch >> b) & 1) ? 2 : 1;
      if (b % 2 === 0) {
        bars.push(`<rect x="${x}" y="0" width="${w}" height="28" fill="#0f172a"/>`);
      }
      x += w + 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="30" viewBox="0 0 ${Math.max(120, x + 4)} 30" preserveAspectRatio="none">${bars.join('')}</svg>`;
};

export function printSaleReceipt({
  receiptId,
  etaUuid,
  branchName,
  cashierName,
  createdAt,
  notes,
  offlineQueued = false,
  items = [],
  totalAmount = 0,
  lang = 'en',
}) {
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const win = window.open('', '_blank', 'width=360,height=680');
  if (!win) return false;
  const qrPayload = etaUuid || `ETA-${receiptId || 'POS'}-${Number(totalAmount || 0).toFixed(2)}`;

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
    @page { size: 80mm auto; margin: 3mm; }
    body { font-family: 'Segoe UI', Tahoma, sans-serif; color: #0f172a; margin: 0 auto; padding: 8px; width: 74mm; max-width: 74mm; }
    h2 { margin: 0 0 4px; font-size: 16px; text-align: center; }
    .meta { font-size: 11px; color: #475569; text-align: center; margin-bottom: 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 6px; }
    th { text-align: start; font-size: 10.5px; text-transform: uppercase; color: #475569; border-bottom: 1.5px solid #0f172a; padding: 5px 3px; }
    .total { display: flex; justify-content: space-between; font-size: 14px; font-weight: 800; margin-top: 10px; padding-top: 8px; border-top: 2px solid #0f172a; }
    .note { margin-top: 8px; font-size: 11px; color: #475569; }
    .qr-box { margin-top: 12px; padding-top: 10px; border-top: 1px dashed #94a3b8; text-align: center; }
    .qr-id { font-family: monospace; font-size: 10px; color: #475569; margin-top: 4px; word-break: break-all; }
    .footer { margin-top: 10px; text-align: center; font-size: 10.5px; color: #64748b; }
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
  <div class="qr-box">
    ${buildQrSvg(qrPayload)}
    <div class="qr-id">${offlineQueued ? (isAr ? 'قيد المزامنة الضريبية (أوفلاين)' : 'Queued for ETA Sync (Offline)') : 'ETA e-Receipt'} · ${escapeHtml(qrPayload)}</div>
  </div>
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
        <th>${isAr ? 'الدفعة / التفاصيل' : 'Batch / Details'}</th>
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

export function printBarcodeSticker({
  medicineName,
  batchNumber,
  barcode,
  expiryDate,
  sellingPrice,
  lang = 'en',
}) {
  const isAr = lang === 'ar';
  const win = window.open('', '_blank', 'width=320,height=240');
  if (!win) return false;
  const code = barcode || batchNumber || '000000';
  const html = `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(medicineName || 'Barcode Sticker')}</title>
  <style>
    @page { size: 50mm 25mm; margin: 1.5mm; }
    body { font-family: 'Segoe UI', Tahoma, sans-serif; color: #0f172a; margin: 0; padding: 3px 5px; width: 47mm; }
    .name { font-size: 9.5px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row { display: flex; justify-content: space-between; font-size: 8px; color: #334155; margin: 2px 0; }
    .code { font-family: monospace; font-size: 8.5px; text-align: center; letter-spacing: 0.5px; }
  </style>
</head>
<body>
  <div class="name">${escapeHtml(medicineName || 'Medicine')}</div>
  <div class="row">
    <span>B: ${escapeHtml(batchNumber || '-')}</span>
    <span>EXP: ${escapeHtml(String(expiryDate || '-').slice(0, 10))}</span>
    ${sellingPrice ? `<strong>${Number(sellingPrice).toFixed(2)} EGP</strong>` : ''}
  </div>
  ${buildBarcodeSvg(code)}
  <div class="code">${escapeHtml(code)}</div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
