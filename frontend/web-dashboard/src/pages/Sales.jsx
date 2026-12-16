import { useEffect, useMemo, useRef, useState } from 'react';
import { Barcode, Clock, Lock, Minus, Plus, Printer, RefreshCw, RotateCcw, Search, ShoppingCart, Trash2, Usb, X } from 'lucide-react';
import { getInventory, getMedicineUoms } from '../services/inventoryApi';
import {
  closeShift,
  createSale,
  getCurrentShift,
  getMedicineAlternatives,
  getMedicines,
  getReturnsHistory,
  getSalesAnalytics,
  getSalesHistory,
  logLostSale,
  lookupBarcode,
  openShift,
  returnSale,
} from '../services/pharmacyApi';
import { getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader } from '../components/ui';
import AnalyticsBento from '../components/ui/AnalyticsBento';
import CashierCalculatorBubble from '../components/CashierCalculatorBubble';
import { formatDateTime } from '../utils/dateUtils';
import { printSaleReceipt } from '../utils/printReceipt';
import { parseGs1DataMatrix } from '../utils/gs1Parser';
import {
  enqueueOfflineSale,
  generateIdempotencyKey,
  listOfflineSales,
  syncOfflineSales,
} from '../utils/offlineSalesQueue';

export default function Sales() {
  const { lang, t, tr } = usePreferences();
  const [tab, setTab] = useState('pos'); // 'pos' | 'history' | 'analytics'
  const [analytics, setAnalytics] = useState(null);
  const [salesHistory, setSalesHistory] = useState([]);
  const [returnsHistory, setReturnsHistory] = useState([]);
  const [returnedSessionMap, setReturnedSessionMap] = useState({});
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // POS Sale State (Multi-item Cart + Barcode Scanner)
  const user = getUser();
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeMap, setBarcodeMap] = useState({});
  const [uomBarcodeMap, setUomBarcodeMap] = useState({});
  const [scannerHwStatus, setScannerHwStatus] = useState('unpaired'); // 'unpaired' | 'connected' | 'disconnected'
  const [scannerDeviceName, setScannerDeviceName] = useState('');
  const [lastScanTime, setLastScanTime] = useState(null);
  const [medSearch, setMedSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const searchInputRef = useRef(null);
  const completeSaleRef = useRef(null);
  const lostSalePanelRef = useRef(null);
  const [selectedMedId, setSelectedMedId] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [cart, setCart] = useState([]);
  const [catalogMedicines, setCatalogMedicines] = useState([]);
  const [allBranchInventory, setAllBranchInventory] = useState([]);
  const [remoteAlts, setRemoteAlts] = useState({ branchAlternatives: [], nearbyBranches: [] });
  const [loggingLost, setLoggingLost] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Offline-First POS Queue State (P-15)
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);

  // Blind Shift State (P-24)
  const [activeShift, setActiveShift] = useState(null);
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftCashInput, setShiftCashInput] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');
  const [shiftSubmitting, setShiftSubmitting] = useState(false);
  const [closedShiftSummary, setClosedShiftSummary] = useState(null);

  const loadAll = async () => {
    setError('');
    setLoading(true);
    try {
      const [anRes, histRes, retRes, invRes, medRes, uomRes, shiftRes] = await Promise.all([
        getSalesAnalytics().catch(() => null),
        getSalesHistory(100).catch(() => ({ items: [] })),
        getReturnsHistory(100).catch(() => ({ items: [] })),
        getInventory().catch(() => ({ items: [] })),
        getMedicines({ limit: 500 }).catch(() => ({ items: [] })),
        getMedicineUoms().catch(() => ({ items: [] })),
        getCurrentShift().catch(() => ({ data: null })),
      ]);
      setActiveShift(shiftRes?.data || shiftRes || null);
      const todayIso = new Date().toISOString().slice(0, 10);
      setAnalytics(anRes);
      setSalesHistory(histRes.items || []);
      setReturnsHistory(retRes.items || []);
      setCatalogMedicines(medRes.items || []);
      setAllBranchInventory(invRes.items || []);
      const bcMap = {};
      for (const m of medRes.items || []) {
        if (m.barcode) bcMap[String(m.barcode).trim().toLowerCase()] = Number(m.id);
      }
      setBarcodeMap(bcMap);
      const uMap = {};
      for (const u of uomRes.items || []) {
        if (u.barcode) {
          uMap[String(u.barcode).trim().toLowerCase()] = {
            medicineId: Number(u.medicine_id),
            uomName: u.uom_name,
            factor: Math.max(1, Math.round(Number(u.conversion_factor || 1))),
          };
        }
      }
      setUomBarcodeMap(uMap);
      setInventory(
        (invRes.items || []).filter(
          (i) =>
            i.availableQuantity > 0 &&
            !i.isPastRemovalDate &&
            (!i.expiryDate || String(i.expiryDate).slice(0, 10) > todayIso),
        ),
      );
    } catch (err) {
      setError(err.message || 'Failed to load sales workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const allMedicineOptions = useMemo(() => {
    const map = new Map();
    for (const row of inventory) {
      if (!map.has(row.medicineId)) {
        map.set(row.medicineId, {
          medicineId: row.medicineId,
          medicineName: row.medicineName,
          totalAvailable: 0,
        });
      }
      map.get(row.medicineId).totalAvailable += row.availableQuantity;
    }
    return Array.from(map.values());
  }, [inventory]);

  const medicineOptions = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    const list = q
      ? allMedicineOptions.filter((m) => m.medicineName.toLowerCase().includes(q))
      : allMedicineOptions;
    return list.slice(0, 60);
  }, [allMedicineOptions, medSearch]);

  const outOfStockMatch = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    if (q.length < 2 || medicineOptions.length > 0) return null;
    const hit = catalogMedicines.find((m) => String(m.name || '').toLowerCase().includes(q));
    return hit || { id: null, name: medSearch.trim(), genericName: '' };
  }, [medSearch, medicineOptions.length, catalogMedicines]);

  useEffect(() => {
    if (!outOfStockMatch?.id) {
      setRemoteAlts({ branchAlternatives: [], nearbyBranches: [] });
      return;
    }
    let active = true;
    getMedicineAlternatives(outOfStockMatch.id)
      .then((res) => {
        if (!active) return;
        const d = res?.data || res || {};
        setRemoteAlts({
          branchAlternatives: d.branchAlternatives || d.alternatives || [],
          nearbyBranches: d.nearbyBranches || [],
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [outOfStockMatch?.id]);

  const localAlternatives = useMemo(() => {
    if (!outOfStockMatch) return { sameGeneric: [], nearbyBranches: [] };
    const gen = String(outOfStockMatch.genericName || '').trim().toLowerCase();
    const sameGeneric = gen
      ? allMedicineOptions
          .filter((m) => {
            const cat = catalogMedicines.find((c) => Number(c.id) === Number(m.medicineId));
            return cat && String(cat.genericName || '').trim().toLowerCase() === gen && Number(m.medicineId) !== Number(outOfStockMatch.id);
          })
          .slice(0, 5)
      : [];
    const nearbyMap = new Map();
    if (outOfStockMatch.id) {
      for (const row of allBranchInventory) {
        if (Number(row.medicineId) === Number(outOfStockMatch.id) && Number(row.availableQuantity) > 0 && Number(row.branchId) !== Number(user?.branchId)) {
          const prev = nearbyMap.get(row.branchId) || { branchId: row.branchId, branchName: row.branchName || `Branch #${row.branchId}`, qty: 0 };
          prev.qty += Number(row.availableQuantity || 0);
          nearbyMap.set(row.branchId, prev);
        }
      }
    }
    return {
      sameGeneric: remoteAlts.branchAlternatives.length > 0 ? remoteAlts.branchAlternatives : sameGeneric,
      nearbyBranches: remoteAlts.nearbyBranches.length > 0 ? remoteAlts.nearbyBranches : Array.from(nearbyMap.values()),
    };
  }, [outOfStockMatch, allMedicineOptions, catalogMedicines, allBranchInventory, user?.branchId, remoteAlts]);

  const handleLogLostSale = async () => {
    if (!outOfStockMatch || loggingLost) return;
    setLoggingLost(true);
    try {
      await logLostSale({
        medicine_id: outOfStockMatch.id || undefined,
        medicine_name: outOfStockMatch.name,
        requested_quantity: 1,
        search_query: medSearch.trim(),
      });
      setNotice(
        tr(
          `Lost sale recorded for "${outOfStockMatch.name}".`,
          `تم تسجيل بيع ضائع للصنف "${outOfStockMatch.name}".`,
        ),
      );
      setMedSearch('');
      setSearchOpen(false);
    } catch (err) {
      setError(err.message || 'Failed to log lost sale');
    } finally {
      setLoggingLost(false);
    }
  };

  const batchOptions = useMemo(() => {
    if (!selectedMedId) return [];
    return inventory.filter((i) => String(i.medicineId) === String(selectedMedId));
  }, [inventory, selectedMedId]);

  const selectedBatch = selectedBatchId
    ? batchOptions.find((b) => String(b.batchId) === String(selectedBatchId)) || null
    : null;
  const selectedMedTotalAvailable = batchOptions.reduce(
    (sum, b) => sum + Number(b.availableQuantity || 0),
    0,
  );
  const matchedSaleRow = salesHistory.find((s) => String(s.medicineId) === String(selectedMedId));
  const estimatedUnitPrice = Number((selectedBatch || batchOptions[0])?.sellingPrice || matchedSaleRow?.unitPrice || 0);
  const estimatedTotal = estimatedUnitPrice * Number(quantity || 0);

  const addLineToCart = ({ medId, batchId = '', qty = 1 }) => {
    const mId = Number(medId);
    const bId = batchId ? Number(batchId) : null;
    const medBatches = inventory.filter((i) => Number(i.medicineId) === mId);
    if (medBatches.length === 0) {
      setError(tr('Selected medicine has no available non-expired stock.', 'لا يوجد رصيد متاح صالح لهذا الدواء.'));
      return;
    }
    const chosenBatch = bId ? medBatches.find((b) => Number(b.batchId) === bId) : null;
    const maxAvail = chosenBatch
      ? Number(chosenBatch.availableQuantity || 0)
      : medBatches.reduce((s, b) => s + Number(b.availableQuantity || 0), 0);
    const matchedHist = salesHistory.find((s) => Number(s.medicineId) === mId);
    const unitPrice = Number((chosenBatch || medBatches[0])?.sellingPrice || matchedHist?.unitPrice || 0);
    const medicineName = medBatches[0].medicineName;
    const batchLabel = chosenBatch ? chosenBatch.batchNumber : tr('FEFO Auto', 'تلقائي FEFO');
    const lineKey = `${mId}:${bId || 'fefo'}`;

    setError('');
    setCart((prev) => {
      const existing = prev.find((c) => c.key === lineKey);
      if (existing) {
        const nextQty = Math.min(maxAvail, existing.quantity + Number(qty || 1));
        return prev.map((c) => (c.key === lineKey ? { ...c, quantity: nextQty, maxAvail } : c));
      }
      return [
        ...prev,
        {
          key: lineKey,
          medicineId: mId,
          medicineName,
          batchId: bId,
          batchLabel,
          quantity: Math.min(maxAvail, Math.max(1, Number(qty || 1))),
          maxAvail,
          unitPrice,
        },
      ];
    });
  };

  const handleAddCurrentToCart = () => {
    if (!selectedMedId || Number(quantity) < 1) return;
    addLineToCart({ medId: selectedMedId, batchId: selectedBatchId, qty: Number(quantity) });
    setQuantity(1);
    setSelectedBatchId('');
  };

  const processScannedCode = async (rawValue) => {
    const trimmed = String(rawValue || '').trim();
    if (!trimmed) return;

    let candidates = [trimmed];
    const gs1 = parseGs1DataMatrix(trimmed);
    if (gs1) {
      const gs1Candidates = [gs1.batchNumber, gs1.ean13, gs1.gtin].filter(Boolean);
      if (gs1Candidates.length > 0) candidates = gs1Candidates;
    } else if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        const extracted = [parsed.barcode, parsed.batch_number, parsed.batch, parsed.code, parsed.medicine_name, parsed.name]
          .filter(Boolean)
          .map((v) => String(v).trim());
        if (extracted.length > 0) candidates = extracted;
      } catch {
        // Treat as plain code string
      }
    }

    for (const candidate of candidates) {
      const raw = candidate.toLowerCase();
      const matchedUom = uomBarcodeMap[raw];
      if (matchedUom) {
        const invRow = inventory.find((i) => Number(i.medicineId) === Number(matchedUom.medicineId));
        if (invRow) {
          addLineToCart({ medId: matchedUom.medicineId, qty: matchedUom.factor });
          setBarcodeInput('');
          setLastScanTime(new Date());
          setNotice(
            tr(
              `Scanned ${matchedUom.uomName} (×${matchedUom.factor}) of "${invRow.medicineName}" to cart.`,
              `تمت قراءة ${matchedUom.uomName} (×${matchedUom.factor}) من "${invRow.medicineName}" للسلة.`,
            ),
          );
          return;
        }
      }
      const matchedMedId = barcodeMap[raw];
      if (matchedMedId) {
        const invRow = inventory.find((i) => Number(i.medicineId) === Number(matchedMedId));
        if (invRow) {
          addLineToCart({ medId: matchedMedId, qty: 1 });
          setBarcodeInput('');
          setLastScanTime(new Date());
          setNotice(tr(`Scanned & added "${invRow.medicineName}" to cart.`, `تمت قراءة وإضافة "${invRow.medicineName}" للسلة.`));
          return;
        }
      }

      const invMatch = inventory.find(
        (i) =>
          (i.barcode && String(i.barcode).trim().toLowerCase() === raw) ||
          String(i.batchNumber || '').trim().toLowerCase() === raw ||
          String(i.medicineName || '').trim().toLowerCase() === raw,
      );
      if (invMatch) {
        addLineToCart({
          medId: invMatch.medicineId,
          batchId: String(invMatch.batchNumber || '').trim().toLowerCase() === raw ? invMatch.batchId : '',
          qty: 1,
        });
        setBarcodeInput('');
        setLastScanTime(new Date());
        setNotice(tr(`Scanned & added "${invMatch.medicineName}" to cart.`, `تمت قراءة وإضافة "${invMatch.medicineName}" للسلة.`));
        return;
      }
    }

    // Fallback: query full 27,600+ Egyptian drug catalog via indexed exact barcode API
    for (const candidate of candidates) {
      try {
        const hit = await lookupBarcode(candidate);
        const med = hit?.medicine;
        if (med) {
          const factor = hit.match_type === 'uom' ? Math.max(1, Math.round(Number(hit.uom?.conversion_factor || 1))) : 1;
          const invRow = inventory.find((i) => Number(i.medicineId) === Number(med.medicine_id));
          setBarcodeInput('');
          setLastScanTime(new Date());
          if (invRow) {
            addLineToCart({ medId: med.medicine_id, qty: factor });
            setNotice(
              hit.match_type === 'uom'
                ? tr(`Scanned ${hit.uom.uom_name} (×${factor}) of "${med.medicine_name}" to cart.`, `تمت قراءة ${hit.uom.uom_name} (×${factor}) من "${med.medicine_name}" للسلة.`)
                : tr(`Scanned & added "${med.medicine_name}" to cart.`, `تمت قراءة وإضافة "${med.medicine_name}" للسلة.`),
            );
          } else {
            setError(
              tr(
                `Found "${med.medicine_name}" (${med.barcode || candidate}) in Egyptian Drug Catalog, but currently out of stock in this branch.`,
                `تم التعرف على "${med.medicine_name}" في كتالوج الأدوية المصري، لكنه غير متوفر حالياً في مخزون هذا الفرع.`,
              ),
            );
          }
          return;
        }
      } catch {
        // Not found via exact barcode API
      }
    }

    setError(tr(`No in-stock medicine matched barcode "${trimmed}".`, `لم يتم العثور على دواء متاح مطابق للباركود "${trimmed}".`));
  };

  const scanHandlerRef = useRef(processScannedCode);
  useEffect(() => {
    scanHandlerRef.current = processScannedCode;
  });

  // Real USB / Serial hardware scanner connection monitoring (WebUSB / Web Serial in Chrome & Edge)
  useEffect(() => {
    let mounted = true;
    const usb = typeof navigator !== 'undefined' ? navigator.usb : null;
    const serial = typeof navigator !== 'undefined' ? navigator.serial : null;

    const syncUsbDevices = async () => {
      if (!usb?.getDevices) return false;
      try {
        const devices = await usb.getDevices();
        if (!mounted) return false;
        if (devices.length > 0) {
          setScannerHwStatus('connected');
          setScannerDeviceName(devices[0].productName || devices[0].manufacturerName || 'USB Scanner');
          return true;
        }
      } catch {
        // Ignore permission errors
      }
      return false;
    };

    const syncSerialPorts = async () => {
      if (!serial?.getPorts) return;
      try {
        const ports = await serial.getPorts();
        if (!mounted) return;
        if (ports.length > 0) {
          setScannerHwStatus('connected');
          setScannerDeviceName('Serial Scanner');
        }
      } catch {
        // Ignore
      }
    };

    syncUsbDevices().then((found) => {
      if (!found) syncSerialPorts();
    });

    const onUsbConnect = (e) => {
      const name = e?.device?.productName || e?.device?.manufacturerName || 'USB Scanner';
      setScannerHwStatus('connected');
      setScannerDeviceName(name);
      setError('');
      setNotice(tr(`Scanner connected (${name}).`, `تم توصيل الماسح الضوئي (${name}).`));
    };

    const onUsbDisconnect = (e) => {
      const name = e?.device?.productName || scannerDeviceName || 'USB Scanner';
      setScannerHwStatus('disconnected');
      setNotice('');
      setError(
        tr(
          `Scanner disconnected (${name}) — check USB cable or power.`,
          `تم فصل الماسح الضوئي (${name}) — يرجى التحقق من الكابل أو البطارية.`,
        ),
      );
    };

    const onSerialConnect = () => {
      setScannerHwStatus('connected');
      setScannerDeviceName('Serial Scanner');
      setError('');
      setNotice(tr('Serial scanner connected.', 'تم توصيل الماسح الضوئي (Serial).'));
    };

    const onSerialDisconnect = () => {
      setScannerHwStatus('disconnected');
      setNotice('');
      setError(
        tr(
          'Scanner disconnected — check cable or connection.',
          'تم فصل الماسح الضوئي — يرجى التحقق من الكابل أو التوصيل.',
        ),
      );
    };

    usb?.addEventListener?.('connect', onUsbConnect);
    usb?.addEventListener?.('disconnect', onUsbDisconnect);
    serial?.addEventListener?.('connect', onSerialConnect);
    serial?.addEventListener?.('disconnect', onSerialDisconnect);

    return () => {
      mounted = false;
      usb?.removeEventListener?.('connect', onUsbConnect);
      usb?.removeEventListener?.('disconnect', onUsbDisconnect);
      serial?.removeEventListener?.('connect', onSerialConnect);
      serial?.removeEventListener?.('disconnect', onSerialDisconnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePairHardwareScanner = async () => {
    setError('');
    const usb = typeof navigator !== 'undefined' ? navigator.usb : null;
    const serial = typeof navigator !== 'undefined' ? navigator.serial : null;
    try {
      if (usb?.requestDevice) {
        const device = await usb.requestDevice({ filters: [] });
        if (device) {
          const name = device.productName || device.manufacturerName || 'USB Scanner';
          setScannerHwStatus('connected');
          setScannerDeviceName(name);
          setNotice(tr(`Paired USB scanner "${name}". Disconnect detection is now live.`, `تم ربط الماسح "${name}" — مراقبة الفصل والتوصيل تعمل الآن لحظياً.`));
          return;
        }
      }
      if (serial?.requestPort) {
        const port = await serial.requestPort();
        if (port) {
          setScannerHwStatus('connected');
          setScannerDeviceName('Serial Scanner');
          setNotice(tr('Paired Serial scanner. Disconnect detection is now live.', 'تم ربط الماسح (Serial) — مراقبة الفصل والتوصيل تعمل الآن لحظياً.'));
          return;
        }
      }
      setError(
        tr(
          'Hardware pairing requires Chrome or Edge over HTTPS/localhost. Auto-scan keyboard listening still works.',
          'ربط الهاردوير يتطلب متصفح Chrome أو Edge. الاستقبال التلقائي للماسح ما زال يعمل بشكل طبيعي.',
        ),
      );
    } catch (err) {
      if (err?.name === 'NotFoundError' || err?.name === 'AbortError') return;
      setError(err?.message || tr('Could not pair scanner device.', 'تعذر ربط جهاز الماسح الضوئي.'));
    }
  };

  // Global hands-free Barcode / QR HID Scanner listener (active only on POS tab when not typing in another field)
  useEffect(() => {
    if (tab !== 'pos') return undefined;

    let buffer = '';
    let lastKeyTime = 0;
    let resetTimer = null;

    const clearBuffer = () => {
      buffer = '';
      lastKeyTime = 0;
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
    };

    const onKeyDown = (e) => {
      // Keyboard-First POS shortcuts (work even inside inputs)
      if (e.key === 'F1') {
        e.preventDefault();
        setSearchOpen(true);
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        completeSaleRef.current?.(true);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const active = document.activeElement;
      const tag = active?.tagName?.toUpperCase() || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
        return;
      }

      const now = Date.now();
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (buffer.length >= 3) {
          e.preventDefault();
          const code = buffer;
          clearBuffer();
          scanHandlerRef.current(code);
        } else {
          clearBuffer();
        }
        return;
      }

      if (e.key.length === 1) {
        if (lastKeyTime && now - lastKeyTime > 120) {
          buffer = '';
        }
        buffer += e.key;
        lastKeyTime = now;
        if (resetTimer) clearTimeout(resetTimer);
        resetTimer = setTimeout(clearBuffer, 220);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearBuffer();
    };
  }, [tab]);

  const handleBarcodeSubmit = (e) => {
    e.preventDefault();
    processScannedCode(barcodeInput);
  };

  const updateCartQty = (key, delta) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.key !== key) return c;
          const next = c.quantity + delta;
          if (next < 1) return null;
          return { ...c, quantity: Math.min(c.maxAvail, next) };
        })
        .filter(Boolean),
    );
  };

  const removeCartLine = (key) => setCart((prev) => prev.filter((c) => c.key !== key));

  const cartTotal = cart.reduce((sum, c) => sum + c.quantity * c.unitPrice, 0);

  const handleRegisterSale = async (e, autoPrint = false) => {
    e?.preventDefault?.();
    if (submitting) return;
    const lines =
      cart.length > 0
        ? cart
        : selectedMedId && Number(quantity) >= 1
          ? [
              {
                medicineId: Number(selectedMedId),
                medicineName: batchOptions[0]?.medicineName || 'Medicine',
                batchId: selectedBatchId ? Number(selectedBatchId) : null,
                batchLabel: selectedBatch?.batchNumber || 'FEFO',
                quantity: Number(quantity),
                unitPrice: estimatedUnitPrice,
              },
            ]
          : [];
    if (lines.length === 0) return;

    setSubmitting(true);
    setError('');
    setNotice('');
    const idempotencyKey = generateIdempotencyKey();
    const salePayload = {
      idempotency_key: idempotencyKey,
      notes: notes.trim() || undefined,
      items: lines.map((l) => ({
        medicine_id: Number(l.medicineId),
        quantity: Number(l.quantity),
        ...(l.batchId ? { batch_id: Number(l.batchId) } : {}),
      })),
    };

    const queueLocally = async () => {
      await enqueueOfflineSale(salePayload, {
        itemCount: lines.length,
        totalAmount: lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0), 0),
      });
      const qList = await listOfflineSales();
      setOfflineQueueCount(qList.length);
      const offlineReceipt = {
        receiptId: `OFF-${idempotencyKey.slice(-6).toUpperCase()}`,
        branchName: user?.branchName || user?.branch_name || batchOptions[0]?.branchName || '',
        cashierName: user?.name || '',
        createdAt: new Date().toLocaleString(),
        notes: notes.trim(),
        offlineQueued: true,
        items: lines.map((l) => ({
          medicineName: l.medicineName,
          batchNumber: l.batchLabel,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          lineTotal: l.quantity * l.unitPrice,
        })),
        totalAmount: lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0), 0),
      };
      setLastReceipt(offlineReceipt);
      if (autoPrint) {
        printSaleReceipt(offlineReceipt);
      }
      setCart([]);
      setQuantity(1);
      setNotes('');
      setNotice(
        tr(
          `Offline mode: Sale saved locally in IndexedDB (${qList.length} queued). Will auto-sync when online.`,
          `وضع الأوفلاين: تم حفظ الفاتورة محلياً (${qList.length} في الانتظار) وستتم المزامنة تلقائياً عند عودة الإنترنت.`,
        ),
      );
    };

    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        await queueLocally();
        return;
      }
      const res = await createSale(salePayload);
      const receiptData = res?.data || res || {};
      const receiptItems =
        Array.isArray(receiptData.items) && receiptData.items.length > 0
          ? receiptData.items.map((it) => ({
              medicineName: it.medicine_name || lines.find((l) => l.medicineId === Number(it.medicine_id))?.medicineName || 'Medicine',
              batchNumber: it.batch_number || '',
              quantity: Number(it.quantity || 0),
              unitPrice: Number(it.selling_price || 0),
              lineTotal: Number(it.line_total ?? Number(it.quantity || 0) * Number(it.selling_price || 0)),
            }))
          : lines.map((l) => ({
              medicineName: l.medicineName,
              batchNumber: l.batchLabel,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              lineTotal: l.quantity * l.unitPrice,
            }));

      const finalReceipt = {
        receiptId: receiptData.sale_id || Date.now().toString().slice(-6),
        branchName: user?.branchName || user?.branch_name || batchOptions[0]?.branchName || '',
        cashierName: user?.name || '',
        createdAt: new Date().toLocaleString(),
        notes: notes.trim(),
        items: receiptItems,
        totalAmount: Number(receiptData.total_amount ?? receiptItems.reduce((s, i) => s + i.lineTotal, 0)),
      };
      setLastReceipt(finalReceipt);
      if (autoPrint) {
        printSaleReceipt(finalReceipt);
      }
      setNotice(
        tr(
          `Sale completed (${lines.length} ${lines.length === 1 ? 'item' : 'items'}) and stock deducted via FEFO.`,
          `تم إتمام البيع (${lines.length} أصناف) وخصم المخزون بنظام FEFO.`,
        ),
      );
      setCart([]);
      setSelectedMedId('');
      setSelectedBatchId('');
      setQuantity(1);
      setNotes('');
      await loadAll();
    } catch (err) {
      const isNetworkErr = !err?.status && (err?.name === 'TypeError' || /fetch|network|offline/i.test(String(err?.message || '')));
      if (isNetworkErr) {
        await queueLocally();
      } else {
        setError(err.message || 'Failed to register sale');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickReturn = async (sale) => {
    if (!sale.batchId || submitting) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      await returnSale({
        ...(sale.branchId ? { branch_id: Number(sale.branchId) } : {}),
        batch_id: Number(sale.batchId),
        quantity: 1,
        notes: `UI Return #${sale.id} (${sale.medicineName})`,
      });
      setReturnedSessionMap((prev) => ({
        ...prev,
        [sale.id]: (prev[sale.id] || 0) + 1,
      }));
      setNotice(tr(`Returned 1 unit of ${sale.medicineName} to stock.`, `تم إرجاع وحدة واحدة من ${sale.medicineName} للمخزون.`));
      await loadAll();
    } catch (err) {
      setError(err.message || 'Return failed');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    completeSaleRef.current = (autoPrint) => handleRegisterSale(null, autoPrint);
  });

  const handleSyncOfflineQueue = async () => {
    if (syncingQueue) return;
    setSyncingQueue(true);
    try {
      const res = await syncOfflineSales((payload) => createSale(payload));
      setOfflineQueueCount(res.remaining);
      if (res.synced > 0) {
        setNotice(
          tr(
            `Synced ${res.synced} offline sale(s) with Idempotency-Key protection.`,
            `تمت مزامنة ${res.synced} فاتورة أوفلاين بنجاح بدون تكرار.`,
          ),
        );
        await loadAll();
      }
    } finally {
      setSyncingQueue(false);
    }
  };

  useEffect(() => {
    listOfflineSales().then((list) => {
      setOfflineQueueCount(list.length);
      if (list.length > 0 && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        handleSyncOfflineQueue();
      }
    });
    const onOnline = () => {
      setIsOnline(true);
      handleSyncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onShiftShortcut = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const active = document.activeElement;
      const tag = active?.tagName?.toUpperCase() || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
        return;
      }
      if (e.key === 'o' || e.key === 'O' || e.key === 'خ') {
        if (shiftModalOpen) return;
        e.preventDefault();
        setClosedShiftSummary(null);
        setShiftCashInput('');
        setShiftNotes('');
        setShiftModalOpen(true);
      }
    };
    window.addEventListener('keydown', onShiftShortcut);
    return () => window.removeEventListener('keydown', onShiftShortcut);
  }, [shiftModalOpen]);

  return (
    <div>
      <PageHeader
        title={tr('Sales & Returns', 'المبيعات والمرتجعات')}
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant={tab === 'pos' ? 'primary' : 'secondary'} onClick={() => setTab('pos')}>
              <ShoppingCart size={14} /> {tr('Register Sale (POS)', 'تسجيل بيع')}
            </Button>
            <Button variant={tab === 'history' ? 'primary' : 'secondary'} onClick={() => setTab('history')}>
              <RotateCcw size={14} /> {tr('History & Returns', 'السجل والمرتجعات')} ({salesHistory.length})
            </Button>
            <Button variant={tab === 'analytics' ? 'primary' : 'secondary'} onClick={() => setTab('analytics')}>
              {t('salesAnalytics')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setClosedShiftSummary(null);
                setShiftCashInput('');
                setShiftNotes('');
                setShiftModalOpen(true);
              }}
              style={{
                borderColor: activeShift ? 'rgba(34, 197, 94, 0.45)' : 'rgba(245, 158, 11, 0.45)',
              }}
            >
              <Clock size={14} />
              <span>{activeShift ? tr('Close Shift (Blind) (O)', 'تقفيل الوردية (O)') : tr('Open Shift (O)', 'فتح وردية (O)')}</span>
            </Button>
            {(!isOnline || offlineQueueCount > 0) && (
              <Button
                variant="secondary"
                disabled={!isOnline || syncingQueue}
                onClick={handleSyncOfflineQueue}
                style={{
                  borderColor: !isOnline ? 'rgba(244, 63, 94, 0.55)' : 'rgba(245, 158, 11, 0.55)',
                  color: !isOnline ? '#fda4af' : '#fcd34d',
                }}
              >
                <span>
                  {!isOnline
                    ? tr(`Offline — ${offlineQueueCount} queued`, `أوفلاين — ${offlineQueueCount} بالانتظار`)
                    : syncingQueue
                      ? tr('Syncing queue...', 'جاري المزامنة...')
                      : tr(`Sync ${offlineQueueCount} queued`, `مزامنة ${offlineQueueCount} فاتورة`)}
                </span>
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={loadAll}
              disabled={loading}
              aria-label={tr('Refresh sales data', 'تحديث بيانات المبيعات')}
              title={tr('Refresh', 'تحديث')}
            >
              <RefreshCw size={14} />
            </Button>
          </div>
        }
      />

      {notice && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.08)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div role="status" style={{ color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{notice}</div>
            {lastReceipt && (
              <Button
                variant="secondary"
                style={{ padding: '5px 12px', fontSize: '12px' }}
                onClick={() => printSaleReceipt({ ...lastReceipt, lang })}
              >
                <Printer size={13} /> {tr('Print Receipt', 'طباعة الفاتورة')}
              </Button>
            )}
          </div>
        </Card>
      )}
      {error && (
        <Card style={{ marginBottom: '14px', borderColor: 'rgba(244,63,94,0.45)', background: 'rgba(244,63,94,0.08)' }}>
          <div role="alert" style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>
        </Card>
      )}

      {tab === 'pos' && (
        <Card style={{ marginBottom: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
              {tr('Point of Sale — Multi-Item Cart & Barcode', 'نقطة البيع — سلة متعددة الأصناف وباركود')}
            </h3>
            <form onSubmit={handleBarcodeSubmit} style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: '1 1 460px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {scannerHwStatus === 'connected' ? (
                <span
                  title={tr(`Hardware verified via USB/Serial: ${scannerDeviceName}`, `تم التحقق من توصيل الجهاز فعلياً: ${scannerDeviceName}`)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 700,
                    background: 'rgba(16, 185, 129, 0.14)',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    color: '#6ee7b7',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#34d399', boxShadow: '0 0 8px #34d399' }} />
                  {tr(`Connected: ${scannerDeviceName}`, `متصل: ${scannerDeviceName}`)}
                </span>
              ) : scannerHwStatus === 'disconnected' ? (
                <span
                  role="alert"
                  title={tr('USB/Serial scanner was unplugged or turned off', 'تم فصل الماسح الضوئي أو إغلاقه')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 700,
                    background: 'rgba(244, 63, 94, 0.16)',
                    border: '1px solid rgba(244, 63, 94, 0.45)',
                    color: '#fda4af',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#fb7185', boxShadow: '0 0 8px #fb7185' }} />
                  {tr('Scanner Disconnected', 'الماسح غير متصل')}
                </span>
              ) : (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span
                    title={tr('Hands-free keyboard listener is active. Pair USB to detect cable disconnects.', 'الاستقبال التلقائي نشط. اربط جهاز USB لاكتشاف فصل الكابل لحظياً.')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      fontWeight: 600,
                      background: 'rgba(56, 189, 248, 0.12)',
                      border: '1px solid rgba(56, 189, 248, 0.28)',
                      color: '#7dd3fc',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: lastScanTime ? '#34d399' : '#38bdf8' }} />
                    {lastScanTime
                      ? tr(`Auto-Scan · ${lastScanTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, `مسح تلقائي · ${lastScanTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)
                      : tr('Auto-Scan (Unpaired)', 'مسح تلقائي (غير مربوط)')}
                  </span>
                  <button
                    type="button"
                    onClick={handlePairHardwareScanner}
                    className="btn-pill btn-pill-soft"
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                    title={tr('Pair USB/Serial scanner to monitor live connect/disconnect status', 'اربط الماسح الضوئي لمراقبة حالة التوصيل والفصل لحظياً')}
                  >
                    <Usb size={12} /> {tr('Pair USB', 'ربط الماسح')}
                  </button>
                </div>
              )}
              <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: '280px' }}>
                <Barcode size={15} aria-hidden="true" style={{ position: 'absolute', top: '50%', insetInlineStart: '11px', transform: 'translateY(-50%)', color: 'var(--forest)' }} />
                <input
                  type="text"
                  aria-label={tr('Scan barcode or batch', 'قراءة الباركود أو الدفعة')}
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder={tr('Scan barcode / batch + Enter...', 'امسح الباركود أو الدفعة + Enter...')}
                  className="field-input"
                  style={{ paddingInlineStart: '34px', paddingBlock: '8px' }}
                />
              </div>
              <Button type="submit" variant="secondary" style={{ padding: '8px 12px', fontSize: '12px' }}>
                <Plus size={14} /> {tr('Scan', 'إضافة')}
              </Button>
            </form>

          {/* P-07 / P-08: Zero-Stock Alternatives + Nearby Branches + 1-Click Lost Sale */}
          {outOfStockMatch && (
            <div
              ref={lostSalePanelRef}
              style={{
                marginTop: '14px',
                padding: '14px 16px',
                borderRadius: '14px',
                backgroundColor: 'var(--bg-soft)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: '13.5px', color: '#fbbf24' }}>
                    {tr(`Out of Stock: ${outOfStockMatch.name}`, `رصيد صفر: ${outOfStockMatch.name}`)}
                  </strong>
                  {outOfStockMatch.genericName && (
                    <span style={{ marginInlineStart: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                      ({outOfStockMatch.genericName})
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loggingLost}
                  onClick={handleLogLostSale}
                  style={{ padding: '5px 12px', fontSize: '12px', borderColor: 'rgba(244, 63, 94, 0.4)', color: 'var(--text-danger)' }}
                >
                  {loggingLost ? tr('Saving...', 'جاري التسجيل...') : tr('Record Lost Sale', 'تسجيل بيع ضائع')}
                </Button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {tr('1. Same Active Ingredient (In Stock)', '1. مثائل بنفس المادة الفعالة بالفرع')}
                  </div>
                  {localAlternatives.sameGeneric.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {tr('No in-stock alternative found.', 'لا توجد مثائل متاحة حالياً.')}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {localAlternatives.sameGeneric.map((alt) => (
                        <div key={alt.medicineId || alt.medicine_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{alt.medicineName || alt.medicine_name}</span>
                          <Button
                            type="button"
                            style={{ padding: '3px 9px', fontSize: '11px' }}
                            onClick={() => {
                              addLineToCart({ medId: alt.medicineId || alt.medicine_id, qty: 1 });
                              setMedSearch('');
                            }}
                          >
                            + {tr('Add', 'إضافة')}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {tr('2. Available in Nearby Branches', '2. متاح في الفروع المجاورة')}
                  </div>
                  {localAlternatives.nearbyBranches.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {tr('No nearby branch stock reported.', 'لا يوجد رصيد متاح بفروع أخرى.')}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {localAlternatives.nearbyBranches.map((br) => (
                        <div key={br.branchId || br.branch_id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                          <span style={{ color: 'var(--text-primary)' }}>{br.branchName || br.branch_name}</span>
                          <span style={{ color: 'var(--text-success)', fontWeight: 700 }}>{br.qty || br.quantity} {tr('units', 'وحدة')}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          </div>

          {/* Keyboard-First POS Shortcut Hints */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '12px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
            {[
              { key: 'F1', label: tr('Focus Search', 'تركيز البحث') },
              { key: '↑/↓ + Enter', label: tr('Add Top Match to Cart', 'إضافة الصنف للسلة') },
              { key: 'F10', label: tr('Complete & Print', 'إتمام البيع والطباعة') },
            ].map((s) => (
              <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '3px 8px', borderRadius: '8px', backgroundColor: 'var(--bg-soft)', border: '1px solid var(--border-soft)' }}>
                <kbd style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 700, color: 'var(--forest)' }}>{s.key}</kbd>
                <span>{s.label}</span>
              </span>
            ))}
          </div>

          <form onSubmit={handleRegisterSale}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              <div style={{ position: 'relative' }}>
                <label htmlFor="pos-med-search" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {tr('Search Medicine (F1)', 'بحث عن دواء (F1)')}
                </label>
                <div style={{ position: 'relative' }}>
                  <Search size={14} aria-hidden="true" style={{ position: 'absolute', top: '50%', insetInlineStart: '12px', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input
                    ref={searchInputRef}
                    id="pos-med-search"
                    type="text"
                    value={medSearch}
                    onFocus={() => setSearchOpen(true)}
                    onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                    onChange={(e) => {
                      setMedSearch(e.target.value);
                      setHighlightIdx(0);
                      setSearchOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setHighlightIdx((i) => Math.min(Math.max(0, medicineOptions.length - 1), i + 1));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setHighlightIdx((i) => Math.max(0, i - 1));
                      } else if (e.key === 'Escape') {
                        setSearchOpen(false);
                      } else if (e.key === 'Enter' && medSearch.trim()) {
                        e.preventDefault();
                        const hit = medicineOptions[highlightIdx] || medicineOptions[0];
                        if (hit) {
                          addLineToCart({ medId: hit.medicineId, qty: 1 });
                          setMedSearch('');
                          setHighlightIdx(0);
                          setSearchOpen(false);
                        }
                      }
                    }}
                    placeholder={tr('Type medicine + Enter...', 'اكتب اسم الدواء + Enter...')}
                    className="field-input"
                    style={{ paddingInlineStart: '34px' }}
                  />
                </div>
                {searchOpen && medSearch.trim() && (
                  <div
                    role="listbox"
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      marginTop: '4px',
                      maxHeight: '220px',
                      overflowY: 'auto',
                      borderRadius: '12px',
                      backgroundColor: 'var(--bg-shell)',
                      border: '1px solid var(--border-soft)',
                      boxShadow: '0 14px 36px rgba(0, 0, 0, 0.6)',
                      zIndex: 40,
                      padding: '6px',
                    }}
                  >
                    {medicineOptions.length === 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '6px' }}>
                        <div style={{ fontSize: '12px', color: '#fbbf24', fontWeight: 600 }}>
                          {tr('Out of stock in current branch', 'الرصيد صفر في هذا الفرع')}
                        </div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onMouseDown={(ev) => {
                              ev.preventDefault();
                              setSearchOpen(false);
                              lostSalePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }}
                            className="btn-pill btn-pill-soft"
                            style={{ padding: '5px 10px', fontSize: '11.5px' }}
                          >
                            {tr('View Alternatives', 'عرض البدائل والفروع')}
                          </button>
                          <button
                            type="button"
                            onMouseDown={(ev) => {
                              ev.preventDefault();
                              handleLogLostSale();
                            }}
                            className="btn-pill"
                            style={{
                              padding: '5px 10px',
                              fontSize: '11.5px',
                              backgroundColor: 'rgba(244, 63, 94, 0.16)',
                              borderColor: 'rgba(244, 63, 94, 0.4)',
                              color: '#fb7185',
                            }}
                          >
                            {tr('Record Lost Sale', 'تسجيل بيع ضائع')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      medicineOptions.slice(0, 12).map((m, idx) => {
                        const active = idx === highlightIdx;
                        return (
                          <button
                            key={m.medicineId}
                            type="button"
                            onMouseDown={(ev) => {
                              ev.preventDefault();
                              addLineToCart({ medId: m.medicineId, qty: 1 });
                              setMedSearch('');
                              setHighlightIdx(0);
                              setSearchOpen(false);
                              searchInputRef.current?.focus();
                            }}
                            style={{
                              width: '100%',
                              textAlign: 'start',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '8px 10px',
                              borderRadius: '8px',
                              border: 'none',
                              cursor: 'pointer',
                              backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                              color: 'var(--text-primary)',
                              fontSize: '12.5px',
                            }}
                          >
                            <span style={{ fontWeight: active ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.medicineName}
                            </span>
                            <span style={{ fontSize: '11px', color: 'var(--text-success)', fontWeight: 700, flexShrink: 0 }}>
                              {m.totalAvailable} {tr('avail', 'متاح')}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="pos-med-select" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {tr('Select Medicine', 'اختر الدواء')}
                </label>
                <select
                  id="pos-med-select"
                  required={cart.length === 0}
                  value={selectedMedId}
                  onChange={(e) => {
                    setSelectedMedId(e.target.value);
                    setSelectedBatchId('');
                  }}
                  className="field-input"
                >
                  <option value="">{tr('Choose medicine...', 'اختر الدواء...')}</option>
                  {medicineOptions.map((m) => (
                    <option key={m.medicineId} value={m.medicineId}>
                      {m.medicineName} ({m.totalAvailable} {tr('avail', 'متاح')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="pos-batch-select" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {tr('Batch (FEFO Auto if blank)', 'الدفعة (تلقائي FEFO)')}
                </label>
                <select
                  id="pos-batch-select"
                  value={selectedBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                  className="field-input"
                  disabled={!selectedMedId}
                >
                  <option value="">{tr('Auto-allocate FEFO', 'تخصيص تلقائي للأقرب انتهاءً')}</option>
                  {batchOptions.map((b) => (
                    <option key={`${b.batchId}-${b.branchId || ''}`} value={b.batchId}>
                      {b.batchNumber} · {b.branchName ? `${b.branchName} · ` : ''}{b.availableQuantity} {tr('units', 'وحدة')} · {b.expiryDate}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="pos-quantity" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {tr('Quantity', 'الكمية')}
                </label>
                <input
                  id="pos-quantity"
                  type="number"
                  min="1"
                  max={selectedBatch ? selectedBatch.availableQuantity : (selectedMedTotalAvailable || undefined)}
                  required={cart.length === 0}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value === '' ? '' : Number(e.target.value))}
                  className="field-input"
                />
              </div>

              <div>
                <label htmlFor="pos-notes" style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {tr('Notes (Optional)', 'ملاحظات (اختياري)')}
                </label>
                <input
                  id="pos-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={tr('Prescription / POS note', 'ملاحظة الفاتورة')}
                  className="field-input"
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: '6px' }}>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!selectedMedId || Number(quantity) < 1}
                  onClick={handleAddCurrentToCart}
                >
                  <Plus size={15} /> {tr('Add to Cart', 'إضافة للسلة')}
                </Button>
              </div>
            </div>

            {cart.length > 0 && (
              <div style={{ marginTop: '16px', padding: '14px', borderRadius: '14px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <strong style={{ fontSize: '13.5px', color: '#f8fafc' }}>
                    {tr(`POS Cart (${cart.length} ${cart.length === 1 ? 'item' : 'items'})`, `سلة البيع (${cart.length} أصناف)`)}
                  </strong>
                  <Button type="button" variant="secondary" style={{ padding: '4px 10px', fontSize: '11.5px' }} onClick={() => setCart([])}>
                    {tr('Clear Cart', 'إفراغ السلة')}
                  </Button>
                </div>
                <div className="table-scroll">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Medicine', 'الدواء')}</th>
                        <th>{tr('Batch', 'الدفعة')}</th>
                        <th>{tr('Qty', 'الكمية')}</th>
                        <th>{tr('Unit Price', 'سعر الوحدة')}</th>
                        <th>{tr('Subtotal', 'الإجمالي')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {cart.map((line) => (
                        <tr key={line.key}>
                          <td style={{ fontWeight: 600 }}>{line.medicineName}</td>
                          <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{line.batchLabel}</td>
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <button type="button" aria-label={tr('Decrease quantity', 'تقليل الكمية')} className="btn-pill btn-pill-soft" style={{ padding: '3px 7px' }} onClick={() => updateCartQty(line.key, -1)}>
                                <Minus size={12} />
                              </button>
                              <strong style={{ minWidth: '22px', textAlign: 'center' }}>{line.quantity}</strong>
                              <button type="button" aria-label={tr('Increase quantity', 'زيادة الكمية')} className="btn-pill btn-pill-soft" style={{ padding: '3px 7px' }} disabled={line.quantity >= line.maxAvail} onClick={() => updateCartQty(line.key, 1)}>
                                <Plus size={12} />
                              </button>
                            </div>
                          </td>
                          <td>EGP {line.unitPrice.toLocaleString()}</td>
                          <td style={{ fontWeight: 700, color: '#34d399' }}>EGP {(line.quantity * line.unitPrice).toLocaleString()}</td>
                          <td>
                            <button type="button" aria-label={tr('Remove item', 'حذف الصنف')} className="btn-pill btn-pill-soft" style={{ padding: '4px 8px', color: '#fda4af' }} onClick={() => removeCartLine(line.key)}>
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border-soft)' }}>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#34d399' }}>
                {tr('Checkout Total:', 'إجمالي الفاتورة:')}{' '}
                EGP {Number(cart.length > 0 ? cartTotal : estimatedTotal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <Button type="submit" disabled={submitting || (cart.length === 0 && !selectedMedId)}>
                <ShoppingCart size={15} />{' '}
                {submitting
                  ? tr('Processing...', 'جاري التنفيذ...')
                  : cart.length > 0
                    ? tr(`Complete Sale (${cart.length})`, `إتمام البيع (${cart.length})`)
                    : tr('Complete Sale', 'إتمام البيع')}
              </Button>
            </div>
          </form>

          {/* P-07 / P-08: Zero-Stock Alternatives + Nearby Branches + 1-Click Lost Sale */}
          {outOfStockMatch && (
            <div
              ref={lostSalePanelRef}
              style={{
                marginTop: '14px',
                padding: '14px 16px',
                borderRadius: '14px',
                backgroundColor: 'var(--bg-soft)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: '13.5px', color: '#fbbf24' }}>
                    {tr(`Out of Stock: ${outOfStockMatch.name}`, `رصيد صفر: ${outOfStockMatch.name}`)}
                  </strong>
                  {outOfStockMatch.genericName && (
                    <span style={{ marginInlineStart: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                      ({outOfStockMatch.genericName})
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loggingLost}
                  onClick={handleLogLostSale}
                  style={{ padding: '5px 12px', fontSize: '12px', borderColor: 'rgba(244, 63, 94, 0.4)', color: 'var(--text-danger)' }}
                >
                  {loggingLost ? tr('Saving...', 'جاري التسجيل...') : tr('Record Lost Sale', 'تسجيل بيع ضائع')}
                </Button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {tr('1. Same Active Ingredient (In Stock)', '1. مثائل بنفس المادة الفعالة بالفرع')}
                  </div>
                  {localAlternatives.sameGeneric.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {tr('No in-stock alternative found.', 'لا توجد مثائل متاحة حالياً.')}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {localAlternatives.sameGeneric.map((alt) => (
                        <div key={alt.medicineId || alt.medicine_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{alt.medicineName || alt.medicine_name}</span>
                          <Button
                            type="button"
                            style={{ padding: '3px 9px', fontSize: '11px' }}
                            onClick={() => {
                              addLineToCart({ medId: alt.medicineId || alt.medicine_id, qty: 1 });
                              setMedSearch('');
                            }}
                          >
                            + {tr('Add', 'إضافة')}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {tr('2. Available in Nearby Branches', '2. متاح في الفروع المجاورة')}
                  </div>
                  {localAlternatives.nearbyBranches.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {tr('No nearby branch stock reported.', 'لا يوجد رصيد متاح بفروع أخرى.')}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {localAlternatives.nearbyBranches.map((br) => (
                        <div key={br.branchId || br.branch_id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                          <span style={{ color: 'var(--text-primary)' }}>{br.branchName || br.branch_name}</span>
                          <span style={{ color: 'var(--text-success)', fontWeight: 700 }}>{br.qty || br.quantity} {tr('units', 'وحدة')}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card style={{ marginBottom: '18px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tr('Sales History & Returns Management', 'سجل المبيعات وإدارة المرتجعات')}
          </h3>
          <AsyncState loading={loading} error={error} empty={!loading && salesHistory.length === 0}>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Time', 'الوقت')}</th>
                    <th>{tr('Medicine', 'الدواء')}</th>
                    <th>{tr('Branch', 'الفرع')}</th>
                    <th>{tr('Batch', 'الدفعة')}</th>
                    <th>{tr('Qty', 'الكمية')}</th>
                    <th>{tr('Total', 'الإجمالي')}</th>
                    <th>{tr('Action', 'إجراء')}</th>
                  </tr>
                </thead>
                <tbody>
                  {salesHistory.slice(0, 40).map((s) => {
                    const returnedInSession = returnedSessionMap[s.id] || 0;
                    const saleIdPattern = new RegExp(`#${s.id}(?:\\D|$)`);
                    const persistedReturns = returnsHistory.filter(
                      (r) => r.notes && saleIdPattern.test(r.notes),
                    ).reduce((sum, r) => sum + r.quantity, 0);
                    const totalReturned = Math.max(returnedInSession, persistedReturns);
                    const remainingQty = Math.max(0, s.quantity - totalReturned);
                    return (
                    <tr key={s.id}>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(s.createdAt)}</td>
                      <td style={{ fontWeight: 600 }}>{s.medicineName}</td>
                      <td>{s.branchName}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{s.batchNumber}</td>
                      <td>
                        <span>{s.quantity}</span>
                        {totalReturned > 0 && (
                          <span
                            style={{
                              marginInlineStart: '6px',
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: 'rgba(16, 185, 129, 0.16)',
                              color: '#34d399',
                            }}
                          >
                            {tr(`Returned ${totalReturned}`, `مرتجع ${totalReturned}`)}
                          </span>
                        )}
                      </td>
                      <td style={{ fontWeight: 700 }}>EGP {s.totalPrice.toLocaleString()}</td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                          {remainingQty === 0 ? (
                            <span
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 700,
                                padding: '4px 10px',
                                borderRadius: '999px',
                                background: 'rgba(16, 185, 129, 0.14)',
                                color: '#34d399',
                                border: '1px solid rgba(16, 185, 129, 0.3)',
                              }}
                            >
                              {tr('Fully Returned', 'تم الإرجاع بالكامل')}
                            </span>
                          ) : (
                            <Button
                              variant="secondary"
                              disabled={submitting}
                              style={{ padding: '4px 10px', fontSize: '11.5px' }}
                              onClick={() => handleQuickReturn(s)}
                            >
                              <RotateCcw size={12} /> {tr('Return 1', 'إرجاع 1')}
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            style={{ padding: '4px 8px', fontSize: '11.5px' }}
                            aria-label={tr(`Print receipt #${s.saleId}`, `طباعة فاتورة #${s.saleId}`)}
                            onClick={() =>
                              printSaleReceipt({
                                receiptId: s.saleId || s.id,
                                branchName: s.branchName,
                                cashierName: s.soldBy,
                                createdAt: formatDateTime(s.createdAt),
                                notes: s.notes,
                                items: [
                                  {
                                    medicineName: s.medicineName,
                                    batchNumber: s.batchNumber,
                                    quantity: s.quantity,
                                    unitPrice: s.unitPrice,
                                    lineTotal: s.totalPrice,
                                  },
                                ],
                                totalAmount: s.totalPrice,
                                lang,
                              })
                            }
                          >
                            <Printer size={12} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AsyncState>
        </Card>
      )}

      {tab === 'history' && (
        <Card style={{ marginBottom: '18px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
            {tr(`Processed Returns (${returnsHistory.length})`, `المرتجعات المنفذة (${returnsHistory.length})`)}
          </h3>
          {returnsHistory.length === 0 ? (
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
              {tr('No returns recorded yet.', 'لا توجد مرتجعات مسجلة بعد.')}
            </p>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>{tr('Time', 'الوقت')}</th>
                    <th>{tr('Medicine', 'الدواء')}</th>
                    <th>{tr('Batch', 'الدفعة')}</th>
                    <th>{tr('Returned Qty', 'الكمية المرتجعة')}</th>
                    <th>{tr('Refund', 'قيمة الاسترداد')}</th>
                    <th>{tr('Notes', 'ملاحظات')}</th>
                  </tr>
                </thead>
                <tbody>
                  {returnsHistory.slice(0, 25).map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(r.createdAt)}</td>
                      <td style={{ fontWeight: 600 }}>{r.medicineName}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{r.batchNumber}</td>
                      <td style={{ color: '#34d399', fontWeight: 700 }}>+{r.quantity}</td>
                      <td style={{ fontWeight: 700 }}>EGP {r.totalPrice.toLocaleString()}</td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{r.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'analytics' && (
        <AsyncState loading={loading} error={error}>
          {analytics && <AnalyticsBento analytics={analytics} lang={lang} />}
        </AsyncState>
      )}

      <CashierCalculatorBubble />

      {/* P-24: Blind Shift Open / Close Modal */}
      {shiftModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 90,
          }}
          onClick={() => !shiftSubmitting && setShiftModalOpen(false)}
        >
          <div
            className="surface-card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '460px', padding: '22px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Lock size={16} color="var(--forest)" />
                <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {closedShiftSummary
                    ? tr('Shift Closed — Z-Report', 'تم إغلاق الوردية')
                    : activeShift
                      ? tr('Blind Shift Close', 'تقفيل الوردية الأعمى')
                      : tr('Open Cashier Shift', 'فتح وردية الكاشير')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !shiftSubmitting && setShiftModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {closedShiftSummary ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {user?.role === 'admin' || user?.role === 'manager' ? (
                  <div style={{ padding: '14px', borderRadius: '12px', backgroundColor: 'var(--bg-soft)', border: '1px solid var(--border-soft)', display: 'grid', gap: '8px', fontSize: '13px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{tr('Expected Cash:', 'الكاش المتوقع:')}</span>
                      <strong>EGP {Number(closedShiftSummary.expected_cash || 0).toLocaleString()}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{tr('Actual Counted:', 'الكاش الفعلي:')}</span>
                      <strong>EGP {Number(closedShiftSummary.actual_cash || 0).toLocaleString()}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid var(--border-soft)' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{tr('Variance:', 'العجز / الزيادة:')}</span>
                      <strong style={{ color: Number(closedShiftSummary.variance || 0) < 0 ? 'var(--text-danger)' : 'var(--text-success)' }}>
                        EGP {Number(closedShiftSummary.variance || 0).toLocaleString()}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div style={{ padding: '12px 14px', borderRadius: '12px', backgroundColor: 'var(--bg-soft)', border: '1px solid var(--border-soft)', fontSize: '13px', color: 'var(--text-secondary)' }}>
                    {tr('Shift closed blindly and submitted for Branch Manager / Admin review.', 'تم تسليم الوردية بنجاح وإرسال التقرير لمدير الفرع والأدمن للمراجعة.')}
                  </div>
                )}
                <Button onClick={() => setShiftModalOpen(false)} style={{ justifyContent: 'center' }}>
                  {tr('Done', 'تم')}
                </Button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (shiftSubmitting) return;
                  setShiftSubmitting(true);
                  setError('');
                  try {
                    if (activeShift) {
                      const res = await closeShift({
                        shift_id: activeShift.shift_id || activeShift.id,
                        actual_cash: Number(shiftCashInput || 0),
                        notes: shiftNotes.trim() || undefined,
                      });
                      const closed = res?.data || res;
                      setActiveShift(null);
                      setClosedShiftSummary(closed);
                      setNotice(tr('Shift closed successfully.', 'تم تقفيل الوردية بنجاح.'));
                    } else {
                      const res = await openShift({ opening_cash: Number(shiftCashInput || 0) });
                      setActiveShift(res?.data || res);
                      setShiftModalOpen(false);
                      setNotice(tr('Cashier shift opened.', 'تم فتح الوردية بنجاح.'));
                    }
                  } catch (err) {
                    setError(err.message || 'Shift operation failed');
                  } finally {
                    setShiftSubmitting(false);
                  }
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                {activeShift && (
                  <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: 'var(--bg-soft)', border: '1px solid rgba(245, 158, 11, 0.3)', fontSize: '12px', color: '#fbbf24' }}>
                    {tr('Blind Count: Expected drawer cash is hidden. Enter only the physical cash you counted.', 'جرد أعمى: الكاش المتوقع مخفي. أدخل المبلغ الفعلي الموجود في الدرج فقط.')}
                  </div>
                )}
                <div>
                  <label htmlFor="shift-cash-input" style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {activeShift ? tr('Actual Cash Counted (EGP) *', 'الكاش الفعلي في الدرج (ج.م) *') : tr('Opening Drawer Cash (EGP) *', 'رصيد بداية الدرج (ج.م) *')}
                  </label>
                  <input
                    id="shift-cash-input"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={shiftCashInput}
                    onChange={(e) => setShiftCashInput(e.target.value)}
                    placeholder="0.00"
                    className="field-input"
                  />
                </div>
                {activeShift && (
                  <div>
                    <label htmlFor="shift-notes" style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {tr('Notes (Optional)', 'ملاحظات (اختياري)')}
                    </label>
                    <input
                      id="shift-notes"
                      type="text"
                      value={shiftNotes}
                      onChange={(e) => setShiftNotes(e.target.value)}
                      className="field-input"
                    />
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                  <Button type="button" variant="secondary" disabled={shiftSubmitting} onClick={() => setShiftModalOpen(false)}>
                    {t('cancel')}
                  </Button>
                  <Button type="submit" disabled={shiftSubmitting}>
                    {shiftSubmitting
                      ? tr('Saving...', 'جاري الحفظ...')
                      : activeShift
                        ? tr('Submit Blind Close', 'تأكيد تقفيل الوردية')
                        : tr('Open Shift', 'فتح الوردية')}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
