/* Order Excel file, shared by the catalog (customer) and order.html (Yehuda).
   order = { id, date, business, vat, c: {biz, name, phone, addr, notes},
             items: [{ sku, name, img, qty, price, showSku }] }  (price 0 = price on request) */
'use strict';

let excelLib = null;
function loadExcel() {
  return excelLib ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/exceljs.min.js'; s.onload = () => ok(window.ExcelJS); s.onerror = fail;
    document.head.appendChild(s);
  });
}

async function imageAsPng(url) {
  // PNG data URL for Excel (it needs png/jpeg); null on failure
  try {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url;
    await img.decode();
    const S = 120; const r = Math.min(S / img.naturalWidth, S / img.naturalHeight);
    const w = Math.round(img.naturalWidth * r); const h = Math.round(img.naturalHeight * r);
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
    g.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
    return c.toDataURL('image/png');
  } catch { return null; }
}

const r2 = (n) => Math.round(n * 100) / 100;
function orderTotals(o) {
  let sub = 0; let units = 0;
  for (const it of o.items) { units += it.qty; if (it.price > 0) sub += it.price * it.qty; }
  sub = r2(sub); const vat = r2(sub * o.vat);
  return { sub, vat, total: r2(sub + vat), units, lines: o.items.length, ask: o.items.filter((i) => !(i.price > 0)).length };
}

async function makeOrderXlsx(o) {
  const ExcelJS = await loadExcel();
  const t = orderTotals(o);
  const wb = new ExcelJS.Workbook(); wb.creator = o.business;
  const ws = wb.addWorksheet('הזמנה', { views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 5 }, { width: 14 }, { width: 11 }, { width: 38 }, { width: 12 }, { width: 13 }, { width: 14 }];
  const BLUE = 'FF1596DC'; const NAVY = 'FF0A1A6F';
  const thin = { style: 'thin', color: { argb: 'FFD5DCE5' } };
  const box = { top: thin, bottom: thin, left: thin, right: thin };

  ws.mergeCells('A1:G1');
  ws.getCell('A1').value = `הזמנה - ${o.business}`;
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: NAVY } };
  ws.getRow(1).height = 26;
  const c = o.c;
  const info = [
    ['מספר הזמנה', o.id], ['תאריך', new Date(o.date).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })],
    ['שם העסק', c.biz], ['איש קשר', c.name], ['טלפון', c.phone], ['כתובת', c.addr], ['הערות', c.notes],
  ].filter(([, v]) => v);
  let r = 3;
  for (const [k, v] of info) {
    ws.getCell(`A${r}`).value = k; ws.mergeCells(`A${r}:B${r}`);
    ws.getCell(`A${r}`).font = { bold: true };
    ws.getCell(`C${r}`).value = v; ws.mergeCells(`C${r}:G${r}`);
    r++;
  }
  r++;
  const hr = ws.getRow(r); hr.values = ['#', 'תמונה', 'מק"ט', 'שם מוצר', 'כמות יחידות', 'מחיר ליחידה', 'סה"כ']; hr.height = 22;
  hr.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' }; cell.border = box;
  });
  const first = r + 1;
  const imgs = await Promise.all(o.items.map((p) => (p.img ? imageAsPng(p.img) : null)));
  o.items.forEach((p, i) => {
    const rn = first + i; const row = ws.getRow(rn);
    row.values = p.price > 0
      ? [i + 1, '', p.showSku ? p.sku : '', p.name, p.qty, p.price, { formula: `E${rn}*F${rn}`, result: r2(p.qty * p.price) }]
      : [i + 1, '', p.showSku ? p.sku : '', p.name, p.qty, 'לפי הצעה', 0];
    row.height = imgs[i] ? 62 : 22;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = box;
      cell.alignment = { vertical: 'middle', horizontal: col === 4 ? 'right' : 'center', wrapText: col === 4 };
    });
    row.getCell(6).numFmt = '₪#,##0.00'; row.getCell(7).numFmt = '₪#,##0.00';
    if (imgs[i]) {
      const imageId = wb.addImage({ base64: imgs[i], extension: 'png' });
      ws.addImage(imageId, { tl: { col: 1.15, row: rn - 1 + 0.06 }, ext: { width: 78, height: 78 } });
    }
  });
  const last = first + o.items.length - 1;
  let tr = last + 2;
  const sumRow = (label, formula, result, bold) => {
    ws.mergeCells(`D${tr}:F${tr}`);
    const l = ws.getCell(`D${tr}`); l.value = label; l.alignment = { horizontal: 'left' }; l.font = { bold };
    const v = ws.getCell(`G${tr}`); v.value = { formula, result }; v.numFmt = '₪#,##0.00';
    v.font = { bold, color: bold ? { argb: NAVY } : undefined, size: bold ? 13 : 11 };
    v.alignment = { horizontal: 'center' }; tr++;
  };
  ws.getCell(`D${tr}`).value = 'סה"כ יחידות'; ws.mergeCells(`D${tr}:F${tr}`);
  ws.getCell(`D${tr}`).alignment = { horizontal: 'left' };
  ws.getCell(`G${tr}`).value = { formula: `SUM(E${first}:E${last})`, result: t.units };
  ws.getCell(`G${tr}`).alignment = { horizontal: 'center' }; tr++;
  const subR = tr; sumRow('סה"כ לפני מע"מ', `SUM(G${first}:G${last})`, t.sub);
  const vatR = tr; sumRow(`מע"מ ${Math.round(o.vat * 100)}%`, `ROUND(G${subR}*${o.vat},2)`, t.vat);
  sumRow('סה"כ כולל מע"מ', `G${subR}+G${vatR}`, t.total, true);

  const buf = await wb.xlsx.writeBuffer();
  const safe = (c.biz || 'לקוח').replace(/[\\/:*?"<>|]/g, '').slice(0, 30);
  return new File([buf], `הזמנה ${safe} ${o.id}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/* The order travels inside the WhatsApp link: order.html#o=<base64url(JSON)> (no server needed) */
function encodeOrder(o) {
  const j = JSON.stringify({ i: o.id, d: o.date, c: [o.c.biz, o.c.name, o.c.phone, o.c.addr, o.c.notes], x: o.items.map((p) => [p.sku, p.qty, p.price]) });
  const bytes = new TextEncoder().encode(j); let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeOrder(str) {
  const b = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (ch) => ch.charCodeAt(0))));
  const [biz, name, phone, addr, notes] = j.c;
  return { id: j.i, date: j.d, c: { biz, name, phone, addr, notes }, x: j.x };
}
