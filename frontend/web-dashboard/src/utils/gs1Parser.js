/**
 * Parse GS1 DataMatrix / GS1-128 strings from 2D pharmaceutical barcode scanners.
 * Supports:
 * - Parenthesized format: (01)06221000000112(17)271231(10)BATCH1(21)SER99
 * - Raw FNC1 / ASCII-29 (\x1d) format: ]d201062210000001121727123110BATCH1\x1d21SER99
 *
 * Returns null if the input does not look like a GS1 DataMatrix payload.
 */
export function parseGs1DataMatrix(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let str = raw.trim();
  if (!str) return null;

  // Strip common AIM symbology identifiers (]d2 for GS1 DataMatrix, ]C1 for GS1-128, etc.)
  str = str.replace(/^\](d2|C1|Q3|e0)/i, '').replace(/<GS>/gi, '\x1d');

  const result = {
    isGs1: false,
    gtin: null,
    ean13: null,
    expiryDate: null,
    batchNumber: null,
    serialNumber: null,
    raw: raw.trim(),
  };

  // Case 1: Parenthesized format e.g. (01)...(17)...(10)...(21)...
  if (/\((01|10|17|21)\)/.test(str)) {
    const aiRegex = /\((\d{2,4})\)([^()]+)/g;
    let match;
    while ((match = aiRegex.exec(str)) !== null) {
      const ai = match[1];
      const val = match[2].split('\x1d').join('').trim();
      applyAiField(result, ai, val);
    }
  } else if (/^(01\d{14}|17\d{6})/.test(str)) {
    // Case 2: Raw GS1 sequential AI format (no parentheses)
    let idx = 0;
    while (idx < str.length) {
      if (str[idx] === '\x1d') {
        idx += 1;
        continue;
      }
      const ai = str.slice(idx, idx + 2);
      if (ai === '01' && idx + 16 <= str.length) {
        applyAiField(result, '01', str.slice(idx + 2, idx + 16));
        idx += 16;
      } else if (ai === '17' && idx + 8 <= str.length) {
        applyAiField(result, '17', str.slice(idx + 2, idx + 8));
        idx += 8;
      } else if (ai === '10' || ai === '21') {
        const gsPos = str.indexOf('\x1d', idx + 2);
        let endPos = gsPos !== -1 ? gsPos : str.length;
        // Fallback if scanner stripped \x1d: look ahead for next fixed AI boundary (17YYMMDD or 21...)
        if (gsPos === -1 && ai === '10') {
          const nextAi = str.slice(idx + 2).search(/(17\d{6}|21[A-Za-z0-9]{4,})/);
          if (nextAi > 0) endPos = idx + 2 + nextAi;
        }
        applyAiField(result, ai, str.slice(idx + 2, endPos));
        idx = gsPos !== -1 ? gsPos + 1 : endPos;
      } else {
        break;
      }
    }
  }

  if (!result.gtin && !result.batchNumber && !result.expiryDate && !result.serialNumber) {
    return null;
  }
  result.isGs1 = true;
  if (result.gtin && result.gtin.length === 14 && result.gtin.startsWith('0')) {
    result.ean13 = result.gtin.slice(1);
  }
  return result;
}

function applyAiField(target, ai, val) {
  if (!val) return;
  if (ai === '01') {
    target.gtin = val.slice(0, 14);
  } else if (ai === '10') {
    target.batchNumber = val;
  } else if (ai === '21') {
    target.serialNumber = val;
  } else if (ai === '17' && /^\d{6}$/.test(val)) {
    const yy = Number(val.slice(0, 2));
    const mm = val.slice(2, 4);
    let dd = val.slice(4, 6);
    const yyyy = 2000 + yy;
    if (dd === '00') {
      const lastDay = new Date(yyyy, Number(mm), 0).getDate();
      dd = String(lastDay).padStart(2, '0');
    }
    target.expiryDate = `${yyyy}-${mm}-${dd}`;
  }
}
