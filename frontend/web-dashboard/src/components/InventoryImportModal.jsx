import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { downloadImportTemplate, importOpeningStockFile } from '../services/inventoryApi';
import { usePreferences } from '../services/preferences';
import { Button, Card } from './ui';

export default function InventoryImportModal({ open, onClose, branches = [], defaultBranchId = '', onCommitted }) {
  const { tr } = usePreferences();
  const [branchId, setBranchId] = useState(defaultBranchId || (branches[0]?.id ? String(branches[0].id) : ''));
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!open) return null;

  const handleDownloadTemplate = async () => {
    setError('');
    try {
      await downloadImportTemplate();
    } catch (err) {
      setError(err.message || tr('Failed to download template.', 'فشل تحميل القالب.'));
    }
  };

  const handlePreview = async () => {
    if (!file) {
      setError(tr('Please select a .csv or .xlsx file first.', 'اختر ملف .csv أو .xlsx أولاً.'));
      return;
    }
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await importOpeningStockFile({ file, branchId: branchId || undefined, mode: 'preview' });
      setPreview(res?.data || res);
    } catch (err) {
      setPreview(null);
      setError(err.message || tr('Failed to preview import file.', 'فشل فحص الملف.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!file || !preview?.can_commit) return;
    setBusy(true);
    setError('');
    try {
      const res = await importOpeningStockFile({
        file,
        branchId: branchId || undefined,
        mode: 'commit',
      });
      const data = res?.data || res;
      setSuccessMsg(
        tr(
          `Committed ${data.rows_committed} row(s) (${data.total_units_added} opening-stock units added).`,
          `تم استيراد ${data.rows_committed} صف بنجاح (إضافة ${data.total_units_added} وحدة كرصيد أول المدة).`,
        ),
      );
      setPreview(null);
      setFile(null);
      if (onCommitted) onCommitted(data);
    } catch (err) {
      setError(err.message || tr('Commit failed.', 'فشل تأكيد الاستيراد.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        zIndex: 95,
      }}
      onClick={() => !busy && onClose()}
    >
      <div
        className="surface-card"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: '780px', maxHeight: '88vh', overflowY: 'auto', padding: '22px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileSpreadsheet size={18} color="var(--forest)" />
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: 'var(--text-primary)' }}>
              {tr('Opening Stock Onboarding Import (Excel / CSV)', 'استيراد رصيد أول المدة (Excel / CSV)')}
            </h3>
          </div>
          <button
            type="button"
            aria-label={tr('Close import dialog', 'إغلاق نافذة الاستيراد')}
            onClick={() => !busy && onClose()}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          {tr(
            'Upload a .csv (UTF-8 BOM supported) or .xlsx file with English or Arabic column headers. Step 1 runs a read-only Dry-Run Preview; Step 2 commits atomically (All-or-Nothing) inside a single InnoDB transaction.',
            'ارفع ملف .csv (يدعم UTF-8 BOM) أو .xlsx بأسماء أعمدة عربي أو إنجليزي. الخطوة 1 تفحص الملف بالكامل بدون تعديل الداتابيز؛ الخطوة 2 تحفظ كل الصفوف الصالحة دفعة واحدة داخل Transaction.',
          )}
        </p>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '14px' }}>
          <Button variant="secondary" onClick={handleDownloadTemplate} disabled={busy}>
            <Download size={14} /> {tr('Download CSV Template', 'تحميل قالب CSV جاهز')}
          </Button>
          {branches.length > 0 && (
            <select
              className="field-input"
              style={{ width: 'auto', minWidth: '180px' }}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              disabled={busy}
            >
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setPreview(null);
              setError('');
              setSuccessMsg('');
            }}
            style={{ fontSize: '12.5px', color: 'var(--text-primary)' }}
          />
          <Button variant="primary" onClick={handlePreview} disabled={busy || !file}>
            <Upload size={14} /> {busy ? tr('Scanning...', 'جاري الفحص...') : tr('Dry-Run Preview', 'معاينة وفحص الملف')}
          </Button>
        </div>

        {error && (
          <Card style={{ marginBottom: '12px', borderColor: 'rgba(244,63,94,0.45)', background: 'rgba(244,63,94,0.08)' }}>
            <div role="alert" style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>
          </Card>
        )}
        {successMsg && (
          <Card style={{ marginBottom: '12px', borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.08)' }}>
            <div role="status" style={{ color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{successMsg}</div>
          </Card>
        )}

        {preview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
              <Card>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{tr('Total Rows', 'إجمالي الصفوف')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800 }}>{preview.total_rows}</div>
              </Card>
              <Card>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{tr('Valid Rows', 'صفوف صالحة')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#34d399' }}>{preview.valid_count}</div>
              </Card>
              <Card>
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{tr('Errors', 'أخطاء')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: preview.error_count > 0 ? '#fb7185' : '#34d399' }}>
                  {preview.error_count}
                </div>
              </Card>
            </div>

            {preview.duplicate_file && (
              <Card style={{ borderColor: 'rgba(245,158,11,0.5)', background: 'rgba(245,158,11,0.1)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#fcd34d', fontSize: '12.5px', fontWeight: 600 }}>
                  <AlertTriangle size={15} />
                  {tr(
                    'Warning: This exact file was already imported previously for this branch.',
                    'تنبيه: هذا الملف تم استيراده مسبقاً لنفس الفرع.',
                  )}
                </div>
              </Card>
            )}

            {preview.errors?.length > 0 && (
              <Card>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#fda4af', marginBottom: '8px' }}>
                  {tr('Row Validation Errors (must be fixed before commit)', 'أخطاء الصفوف (يجب إصلاحها قبل التأكيد)')}
                </div>
                <div className="table-scroll" style={{ maxHeight: '220px' }}>
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Row #', 'صف #')}</th>
                        <th>{tr('Field', 'الحقل')}</th>
                        <th>{tr('Reason', 'سبب الرفض')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.errors.map((e, idx) => (
                        <tr key={`${e.row}-${e.field}-${idx}`}>
                          <td style={{ fontWeight: 700 }}>{e.row}</td>
                          <td><code>{e.field}</code></td>
                          <td style={{ color: '#fda4af' }}>{e.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {preview.valid_rows?.length > 0 && (
              <Card>
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
                  {tr('Valid Rows Preview (first 100)', 'معاينة الصفوف الصالحة (أول 100 صف)')}
                </div>
                <div className="table-scroll" style={{ maxHeight: '200px' }}>
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Medicine', 'الدواء')}</th>
                        <th>{tr('Batch', 'التشغيلة')}</th>
                        <th>{tr('Expiry', 'الصلاحية')}</th>
                        <th>{tr('Qty', 'الكمية')}</th>
                        <th>{tr('Sell Price', 'سعر البيع')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.valid_rows.slice(0, 20).map((r) => (
                        <tr key={`${r.row}-${r.batch_number}`}>
                          <td style={{ fontWeight: 600 }}>{r.medicine_name}</td>
                          <td>{r.batch_number}</td>
                          <td>{r.expiry_date}</td>
                          <td style={{ fontWeight: 700 }}>{r.quantity}</td>
                          <td>EGP {Number(r.selling_price).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="secondary" onClick={onClose} disabled={busy}>
                {tr('Cancel', 'إلغاء')}
              </Button>
              <Button
                variant="primary"
                onClick={handleCommit}
                disabled={busy || !preview.can_commit || preview.duplicate_file}
              >
                <CheckCircle2 size={14} /> {tr('Confirm & Commit Opening Stock', 'تأكيد وحفظ رصيد أول المدة')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
