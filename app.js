/* Parrot Yhuda wholesale catalog — no build step, no server.
   Products come from products.csv (editable in Excel). Orders become an .xlsx
   file that the customer sends to the business on WhatsApp. */
'use strict';

const CONFIG = {
  business: 'Parrot Yhuda',
  whatsapp: '972504858559',   // 050-4858559
  vat: 0.18,                  // Israeli VAT
  productsFile: 'products.csv',
  imgDir: 'img/products/',
};

const $ = (s) => document.querySelector(s);
const nis = (n) => '₪' + n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = (n) => Math.round(n * 100) / 100;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let products = [];          // {sku, cat, name, img, price, pack}
let bySku = new Map();
let cart = load('py_cart', {});   // sku -> units
let activeCat = 'הכל';
let activeDept = '';
let query = '';
let readyFile = null;       // prepared File for sharing

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

/* category column: "מחלקה · קטגוריה" */
function splitCat(v) {
  const [a, b] = String(v || '').split('·').map((x) => x.trim());
  return b ? { dept: a, cat: b } : { dept: '', cat: a || 'כללי' };
}
const showSku = (p) => !/^X/i.test(p.sku);
const hasPrice = (p) => p.price > 0;

/* ---------- CSV ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

async function loadProducts() {
  const res = await fetch(CONFIG.productsFile + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-cache' });
  const rows = parseCSV(await res.text());
  rows.shift(); // header
  products = rows.map((r) => {
    const img = (r[3] || '').trim();
    return {
      sku: (r[0] || '').trim(),
      ...splitCat(r[1]),
      name: (r[2] || '').trim(),
      img: img ? (/^https?:|\//.test(img) ? img : CONFIG.imgDir + img) : '',
      price: parseFloat(String(r[4] || '').replace(/[^\d.]/g, '')) || 0,
      pack: Math.max(1, parseInt(r[5], 10) || 1),
      hidden: /^(כן|yes|1|v|x)$/i.test(String(r[6] || '').trim()),
      tag: /מבצע/.test(r[7] || '') ? 'מבצע' : /חדש/.test(r[7] || '') ? 'חדש' : '',
    };
  }).filter((p) => p.sku && p.name && !p.hidden);
  bySku = new Map(products.map((p) => [p.sku, p]));
  for (const k of Object.keys(cart)) if (!bySku.has(k) || !(cart[k] > 0)) delete cart[k];
}

/* ---------- catalog ---------- */
const PH = 'img/icon-192.png';

const HOT = '⭐ מבצעים וחדשים';
function renderCats() {
  const depts = [...new Set(products.map((p) => p.dept))].filter(Boolean);
  if (!depts.includes(activeDept)) activeDept = depts[0] || '';
  $('#depts').hidden = depts.length < 2;
  $('#depts').innerHTML = depts.map((d) =>
    `<button class="dept${d === activeDept ? ' on' : ''}" data-dept="${esc(d)}">${esc(d)}</button>`).join('');
  const hot = products.some((p) => p.tag);
  if (activeCat === HOT && !hot) activeCat = 'הכל';
  const cats = ['הכל', ...(hot ? [HOT] : []), ...new Set(products.filter((p) => p.dept === activeDept).map((p) => p.cat))];
  $('#cats').innerHTML = cats.map((c) =>
    `<button class="chip${c === activeCat ? ' on' : ''}${c === HOT ? ' hot' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
}

function stepHTML(p, qty) {
  return `<div class="step" data-sku="${esc(p.sku)}">
    <button data-act="plus" aria-label="הוספת ${p.pack}">+</button>
    <input data-act="set" type="number" inputmode="numeric" min="0" step="${p.pack}" value="${qty}" aria-label="כמות יחידות">
    <button data-act="minus" aria-label="הפחתת ${p.pack}">−</button>
  </div>`;
}

function cardInner(p) {
  const qty = cart[p.sku] || 0;
  return `<div class="pic">${p.img
      ? `<img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy" decoding="async">`
      : `<img class="ph" src="${PH}" alt="">`}
      ${qty ? `<span class="badge">${qty}</span>` : ''}${p.tag ? `<span class="ptag${p.tag === 'מבצע' ? ' sale' : ''}">${p.tag}</span>` : ''}</div>
    <div class="info">
      <div class="name">${esc(p.name)}</div>
      <div class="meta">${showSku(p) ? `מק״ט ${esc(p.sku)}` : '&nbsp;'}${p.pack > 1 ? ` · ${p.pack} יח׳ באריזה` : ''}</div>
      <div class="price">${hasPrice(p) ? `${nis(p.price)} <small>ליח׳ + מע״מ</small>` : '<span class="ask">מחיר לפי הצעה</span>'}</div>
      ${qty ? stepHTML(p, qty) : `<button class="add" data-act="add" data-sku="${esc(p.sku)}">הוספה${p.pack > 1 ? ` (${p.pack} יח׳)` : ''}</button>`}
    </div>`;
}

/* search ignores quotes/dashes and Hebrew final letters; every word must match */
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const norm = (s) => String(s).toLowerCase().replace(/["'״׳`\-]/g, '').replace(/[ךםןףץ]/g, (c) => FINALS[c]);
function matches(p, words) {
  const hay = norm(p.name + ' ' + p.cat + (showSku(p) ? ' ' + p.sku : ''));
  return words.every((w) => hay.includes(w));
}

function renderGrid() {
  const q = query.trim();
  const words = norm(q).split(/\s+/).filter(Boolean);
  const list = products.filter((p) => words.length
    ? matches(p, words)
    : activeCat === HOT ? !!p.tag
    : (p.dept === activeDept && (activeCat === 'הכל' || p.cat === activeCat)));
  let html = ''; let lastCat = null;
  const showTitles = activeCat === 'הכל' && !q;
  for (const p of list) {
    if (showTitles && p.cat !== lastCat) { html += `<h2 class="cat-title">${esc(p.cat)}</h2>`; lastCat = p.cat; }
    html += `<article class="card${cart[p.sku] ? ' in' : ''}" data-card="${esc(p.sku)}">${cardInner(p)}</article>`;
  }
  $('#grid').innerHTML = html;
  $('#empty').hidden = list.length > 0;
  if (!list.length) $('#empty').innerHTML = q
    ? `לא מצאנו "${esc(q)}"<br><a class="ask-wa" href="${waLink('שלום, אני מחפש/ת: ' + q)}" target="_blank" rel="noopener">לשאול אותנו בווטסאפ</a>`
    : 'לא נמצאו מוצרים';
}

/* ---------- repeat order ---------- */
function updateReorder() {
  const last = load('py_last_order', null);
  const ok = last && Object.keys(last.cart || {}).some((s) => bySku.has(s));
  $('#reorderBtn').hidden = !ok || Object.keys(cart).length > 0;
  if (ok) $('#reorderBtn').textContent = `↻ הזמנה חוזרת (${last.date})`;
}
function onReorder() {
  const last = load('py_last_order', null); if (!last) return;
  let n = 0;
  for (const [sku, q] of Object.entries(last.cart)) if (bySku.has(sku) && q > 0) { cart[sku] = q; n++; }
  save('py_cart', cart); renderGrid(); updateBar(true);
  toast(n ? `${n} מוצרים מההזמנה הקודמת נוספו. אפשר לשנות כמויות` : 'המוצרים מההזמנה הקודמת כבר לא בקטלוג');
  if (n) { renderSheet(); openSheet('#sheet'); }
}

/* ---------- view: cards / compact list ---------- */
function setView(v) {
  $('#grid').classList.toggle('list', v === 'list');
  $('#vList').classList.toggle('on', v === 'list'); $('#vGrid').classList.toggle('on', v !== 'list');
  save('py_view', v);
}

/* ---------- product link: ?p=SKU ---------- */
function openProductLink() {
  const sku = new URLSearchParams(location.search).get('p');
  const p = sku && bySku.get(sku); if (!p) return;
  activeDept = p.dept; activeCat = p.cat; renderCats(); renderGrid();
  const el = document.querySelector(`[data-card="${CSS.escape(sku)}"]`);
  if (el) { setTimeout(() => { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); }, 50); }
}

/* ---------- big photo ---------- */
let zoomSku = null;
function renderZoom() {
  const p = bySku.get(zoomSku); if (!p) return;
  const qty = cart[p.sku] || 0;
  $('#zoomImg').src = p.img || PH;
  $('#zoomImg').alt = p.name;
  $('#zoomInfo').innerHTML = `<div class="name">${esc(p.name)}</div>
    <div class="meta">${showSku(p) ? `מק״ט ${esc(p.sku)}` : ''}${p.pack > 1 ? `${showSku(p) ? ' · ' : ''}${p.pack} יח׳ באריזה` : ''}</div>
    <div class="price">${hasPrice(p) ? `${nis(p.price)} <small>ליח׳ + מע״מ</small>` : '<span class="ask">מחיר לפי הצעה</span>'}</div>
    ${qty ? stepHTML(p, qty) : `<button class="add" data-act="add" data-sku="${esc(p.sku)}">הוספה להזמנה${p.pack > 1 ? ` (${p.pack} יח׳)` : ''}</button>`}`;
}
function openZoom(sku) { zoomSku = sku; renderZoom(); openSheet('#zoom'); }

function refreshCard(sku) {
  const el = document.querySelector(`[data-card="${CSS.escape(sku)}"]`);
  if (!el) return;
  el.innerHTML = cardInner(bySku.get(sku));
  el.classList.toggle('in', !!cart[sku]);
}

/* ---------- cart ---------- */
function totals() {
  let sub = 0; let units = 0; let lines = 0; let ask = 0;
  for (const [sku, qty] of Object.entries(cart)) {
    const p = bySku.get(sku); if (!p) continue;
    sub += p.price * qty; units += qty; lines++; if (!hasPrice(p)) ask++;
  }
  sub = round2(sub);
  const vat = round2(sub * CONFIG.vat);
  return { sub, vat, total: round2(sub + vat), units, lines, ask };
}

function setQty(sku, qty, { bump = false } = {}) {
  const p = bySku.get(sku); if (!p) return;
  qty = Math.max(0, Math.round(Number(qty) || 0));
  if (qty) cart[sku] = qty; else delete cart[sku];
  save('py_cart', cart);
  refreshCard(sku);
  updateBar(bump);
  if (!$('#sheet').hidden) renderSheet();
  if (!$('#zoom').hidden && sku === zoomSku) renderZoom();
}

function updateBar(bump) {
  const t = totals();
  const bar = $('#cartBar');
  bar.hidden = t.lines === 0;
  updateReorder();
  $('#cbCount').textContent = t.lines;
  $('#cbTotal').textContent = nis(t.sub);
  if (bump) { bar.classList.remove('pop'); void bar.offsetWidth; bar.classList.add('pop'); }
}

function onStepClick(e) {
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT') return;
  const sku = b.dataset.sku || b.closest('[data-sku]')?.dataset.sku;
  const p = bySku.get(sku); if (!p) return;
  const cur = cart[sku] || 0;
  if (b.dataset.act === 'add' || b.dataset.act === 'plus') setQty(sku, cur + p.pack, { bump: true });
  else if (b.dataset.act === 'minus') setQty(sku, cur - p.pack);
  else if (b.dataset.act === 'remove') setQty(sku, 0);
}
function onStepInput(e) {
  const i = e.target; if (i.dataset.act !== 'set') return;
  setQty(i.closest('[data-sku]').dataset.sku, i.value);
}

/* ---------- sheet ---------- */
const FIELDS = { fBiz: 'biz', fName: 'name', fPhone: 'phone', fAddr: 'addr', fNotes: 'notes' };
function customer() {
  const c = {}; for (const [id, k] of Object.entries(FIELDS)) c[k] = $('#' + id).value.trim(); return c;
}

function renderSheet() {
  const items = Object.entries(cart).map(([sku, qty]) => [bySku.get(sku), qty]).filter(([p]) => p);
  $('#lines').innerHTML = items.length ? items.map(([p, qty]) => `
    <div class="line">
      <img class="thumb" src="${esc(p.img || PH)}" alt="" loading="lazy">
      <div><div class="ln-name">${esc(p.name)}</div>
        <div class="ln-sub">${hasPrice(p) ? nis(p.price) + ' ליח׳' : 'מחיר לפי הצעה'}${showSku(p) ? ' · מק״ט ' + esc(p.sku) : ''}</div>
        <button class="link-btn" style="padding:4px 0" data-act="remove" data-sku="${esc(p.sku)}">הסרה</button></div>
      <div class="ln-right"><span class="ln-total">${hasPrice(p) ? nis(round2(p.price * qty)) : '—'}</span>${stepHTML(p, qty)}</div>
    </div>`).join('') : '<p class="empty">העגלה ריקה</p>';
  const t = totals();
  $('#totals').innerHTML = items.length ? `
    <div><span>סה״כ יחידות</span><span>${t.units.toLocaleString('he-IL')}</span></div>
    <div><span>סה״כ לפני מע״מ</span><span>${nis(t.sub)}</span></div>
    <div><span>מע״מ ${Math.round(CONFIG.vat * 100)}%</span><span>${nis(t.vat)}</span></div>
    <div class="grand"><span>סה״כ כולל מע״מ</span><span>${nis(t.total)}</span></div>
    ${t.ask ? `<p class="ask-note">${t.ask === 1 ? 'מוצר אחד' : t.ask + ' מוצרים'} במחיר לפי הצעה. המחיר יימסר בנפרד.</p>` : ''}` : '';
  $('#sendBtn').disabled = !items.length;
}

function openSheet(id) {
  $(id).hidden = false; document.body.classList.add('no-scroll');
  if (!history.state?.sheet) history.pushState({ sheet: id }, '');
}
function closeSheets() {
  $('#sheet').hidden = true; $('#ready').hidden = true; $('#zoom').hidden = true; document.body.classList.remove('no-scroll');
}

/* ---------- Excel ---------- */
let excelLib = null;
function loadExcel() {
  return excelLib ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/exceljs.min.js'; s.onload = () => ok(window.ExcelJS); s.onerror = fail;
    document.head.appendChild(s);
  });
}

async function imageAsPng(url) {
  // returns {base64, w, h} as PNG (Excel needs png/jpeg); null on failure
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

function orderId() {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}${p(d.getMonth() + 1)}${String(d.getFullYear()).slice(2)}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function buildExcel(c) {
  const ExcelJS = await loadExcel();
  const items = Object.entries(cart).map(([sku, qty]) => [bySku.get(sku), qty]).filter(([p]) => p);
  const t = totals();
  const id = orderId();
  const wb = new ExcelJS.Workbook(); wb.creator = CONFIG.business;
  const ws = wb.addWorksheet('הזמנה', { views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 5 }, { width: 14 }, { width: 11 }, { width: 38 }, { width: 12 }, { width: 13 }, { width: 14 }];
  const BLUE = 'FF1596DC'; const NAVY = 'FF0A1A6F';
  const thin = { style: 'thin', color: { argb: 'FFD5DCE5' } };
  const box = { top: thin, bottom: thin, left: thin, right: thin };

  ws.mergeCells('A1:G1');
  Object.assign(ws.getCell('A1'), { value: `הזמנה חדשה - ${CONFIG.business}` });
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: NAVY } };
  ws.getRow(1).height = 26;
  const info = [
    ['מספר הזמנה', id], ['תאריך', new Date().toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })],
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
  const head = ['#', 'תמונה', 'מק"ט', 'שם מוצר', 'כמות יחידות', 'מחיר ליחידה', 'סה"כ'];
  const hr = ws.getRow(r); hr.values = head; hr.height = 22;
  hr.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' }; cell.border = box;
  });
  const first = r + 1;
  const imgs = await Promise.all(items.map(([p]) => p.img ? imageAsPng(p.img) : null));
  items.forEach(([p, qty], i) => {
    const row = ws.getRow(first + i);
    const rn = first + i;
    row.values = hasPrice(p)
      ? [i + 1, '', showSku(p) ? p.sku : '', p.name, qty, p.price, { formula: `E${rn}*F${rn}`, result: round2(qty * p.price) }]
      : [i + 1, '', showSku(p) ? p.sku : '', p.name, qty, 'לפי הצעה', 0];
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
  const last = first + items.length - 1;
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
  const vatR = tr; sumRow(`מע"מ ${Math.round(CONFIG.vat * 100)}%`, `ROUND(G${subR}*${CONFIG.vat},2)`, t.vat);
  sumRow('סה"כ כולל מע"מ', `G${subR}+G${vatR}`, t.total, true);

  const buf = await wb.xlsx.writeBuffer();
  const safe = (c.biz || 'לקוח').replace(/[\\/:*?"<>|]/g, '').slice(0, 30);
  const name = `הזמנה ${safe} ${id}.xlsx`;
  return { file: new File([buf], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), id };
}

function orderText(c, id) {
  const t = totals();
  const lines = Object.entries(cart).map(([sku, qty]) => {
    const p = bySku.get(sku); if (!p) return '';
    return `• ${p.name}${showSku(p) ? ` (מק"ט ${p.sku})` : ''} × ${qty} = ${hasPrice(p) ? nis(round2(p.price * qty)) : 'מחיר לפי הצעה'}`;
  }).filter(Boolean);
  return [
    `*הזמנה חדשה - ${CONFIG.business}*`, `מספר הזמנה: ${id}`,
    `שם העסק: ${c.biz}`, c.name ? `איש קשר: ${c.name}` : null, `טלפון: ${c.phone}`,
    c.addr ? `כתובת: ${c.addr}` : null, c.notes ? `הערות: ${c.notes}` : null, '',
    ...lines, '',
    `סה"כ לפני מע"מ: ${nis(t.sub)}`, `מע"מ ${Math.round(CONFIG.vat * 100)}%: ${nis(t.vat)}`,
    `*סה"כ כולל מע"מ: ${nis(t.total)}*`,
  ].filter((x) => x !== null).join('\n');
}

const waLink = (text) => `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(text)}`;
const canShareFiles = (f) => !!(navigator.canShare && navigator.share && navigator.canShare({ files: [f] }));

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2600);
}

let lastOrder = null;
async function onSend() {
  const c = customer();
  const err = $('#err'); err.hidden = true;
  $('#fBiz').classList.toggle('bad', !c.biz); $('#fPhone').classList.toggle('bad', !c.phone);
  if (!c.biz || !c.phone) {
    err.textContent = 'נא למלא שם עסק וטלפון'; err.hidden = false;
    (c.biz ? $('#fPhone') : $('#fBiz')).focus(); return;
  }
  save('py_customer', c);
  const btn = $('#sendBtn'); btn.disabled = true; const old = btn.innerHTML; btn.textContent = 'מכין את קובץ ההזמנה...';
  try {
    const { file, id } = await buildExcel(c);
    readyFile = file; lastOrder = { c, id };
    save('py_last_order', { cart: { ...cart }, date: new Date().toLocaleDateString('he-IL') });
    const t = totals();
    $('#readyFile').textContent = file.name;
    $('#readySum').textContent = `${t.lines} מוצרים · ${nis(t.total)} כולל מע״מ`;
    const share = canShareFiles(file);
    $('#shareBtn').textContent = share ? 'שליחת קובץ האקסל בווטסאפ' : 'הורדת הקובץ ופתיחת ווטסאפ';
    $('#readySteps').innerHTML = share
      ? '<li>לוחצים על הכפתור הירוק</li><li>בוחרים <b>WhatsApp</b></li><li>בוחרים את <b>Parrot Yhuda</b> ושולחים</li>'
      : '<li>הקובץ יורד למחשב</li><li>נפתח צ׳אט ווטסאפ עם Parrot Yhuda</li><li>מצרפים את הקובץ (📎) ושולחים</li>';
    $('#sheet').hidden = true; $('#ready').hidden = false;
  } catch (e) {
    console.error(e); err.textContent = 'משהו השתבש. אפשר לשלוח כהודעת טקסט.'; err.hidden = false;
    window.open(waLink(orderText(c, orderId())), '_blank');
  } finally { btn.disabled = false; btn.innerHTML = old; }
}

async function onShare() {
  if (!readyFile || !lastOrder) return;
  const msg = `הזמנה ${lastOrder.id} מ-${lastOrder.c.biz}`;
  if (canShareFiles(readyFile)) {
    try { await navigator.share({ files: [readyFile], text: msg }); }
    catch (e) { if (e.name !== 'AbortError') toast('השיתוף לא הצליח, אפשר לשלוח כהודעת טקסט'); }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(readyFile); a.download = readyFile.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  window.open(waLink(msg + ' (קובץ אקסל מצורף)'), '_blank');
}

/* ---------- init ---------- */
async function init() {
  const saved = load('py_customer', {});
  for (const [id, k] of Object.entries(FIELDS)) if (saved[k]) $('#' + id).value = saved[k];

  $('#grid').addEventListener('click', (e) => {
    const pic = e.target.closest('.pic');
    if (pic) { openZoom(pic.closest('[data-card]').dataset.card); return; }
    onStepClick(e);
  });
  $('#zoomInfo').addEventListener('click', onStepClick);
  $('#zoomInfo').addEventListener('change', onStepInput);
  $('#zoom').addEventListener('click', (e) => { if (e.target.id === 'zoom' || e.target.id === 'zoomImg') history.back(); });
  $('#zoomClose').addEventListener('click', () => history.back());
  $('#grid').addEventListener('change', onStepInput);
  $('#lines').addEventListener('click', onStepClick);
  $('#lines').addEventListener('change', onStepInput);
  $('#depts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dept]'); if (!b) return;
    activeDept = b.dataset.dept; activeCat = 'הכל'; save('py_dept', activeDept); renderCats(); renderGrid(); window.scrollTo({ top: 0 });
  });
  $('#cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    activeCat = b.dataset.cat; renderCats(); renderGrid(); window.scrollTo({ top: 0 });
  });
  let qt; $('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { query = e.target.value; renderGrid(); }, 120); });
  $('#cartBar').addEventListener('click', () => { renderSheet(); openSheet('#sheet'); loadExcel().catch(() => {}); });
  $('#sheetClose').addEventListener('click', () => history.back());
  $('#readyClose').addEventListener('click', () => { $('#ready').hidden = true; $('#sheet').hidden = false; });
  let clearArmed = 0;
  $('#clearCart').addEventListener('click', () => {
    if (!Object.keys(cart).length) return;
    if (Date.now() - clearArmed > 3000) { clearArmed = Date.now(); toast('ללחוץ שוב על "ניקוי" כדי לרוקן את העגלה'); return; }
    cart = {}; save('py_cart', cart); renderGrid(); updateBar(); renderSheet(); toast('העגלה נוקתה');
  });
  $('#sendBtn').addEventListener('click', onSend);
  $('#shareBtn').addEventListener('click', onShare);
  $('#textBtn').addEventListener('click', () => lastOrder && window.open(waLink(orderText(lastOrder.c, lastOrder.id)), '_blank'));
  $('#doneBtn').addEventListener('click', () => {
    cart = {}; save('py_cart', cart); readyFile = null; closeSheets();
    if (history.state?.sheet) history.back();
    renderGrid(); updateBar(); toast('תודה! ההזמנה התקבלה אצלנו בווטסאפ');
  });
  window.addEventListener('popstate', closeSheets);
  $('#reorderBtn').addEventListener('click', onReorder);
  $('#vGrid').addEventListener('click', () => setView('grid'));
  $('#vList').addEventListener('click', () => setView('list'));
  setView(load('py_view', 'grid'));

  // install as an app (Android / desktop Chrome show the button; iPhone uses Share → Add to Home Screen)
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#installBtn').hidden = false; });
  $('#installBtn').addEventListener('click', async () => {
    if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $('#installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  try { await loadProducts(); }
  catch { $('#empty').textContent = 'לא ניתן לטעון את הקטלוג. נסו לרענן.'; $('#empty').hidden = false; return; }
  // a link like ?d=דייג opens that department and the store's phone remembers it; ?c=hot opens sales & new
  const qs = new URLSearchParams(location.search);
  if (qs.get('d')) save('py_dept', qs.get('d'));
  activeDept = load('py_dept', '') || activeDept;
  if (qs.get('c') === 'hot') activeCat = HOT;
  renderCats(); renderGrid(); updateBar(); openProductLink();
}
init();
