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
/* Phone-order mode ("מצב יהודה"): only entered from Yehuda's link ?po=1&s=&p=&n= (order.html > הלקוחות שלי > ⋯ > ☎️).
   It lives in sessionStorage (this tab only) and keeps the cart / customer / history in separate py_po_* keys,
   so the device's own py_customer, py_cart etc. are never touched. A store visiting normally never gets it. */
const PO_KEYS = ['py_cart', 'py_customer', 'py_mine', 'py_last_order', 'py_history'];
const PO = (() => {
  try {
    const qs = new URLSearchParams(location.search);
    if (qs.get('po') === '1' && (qs.get('s') || qs.get('p'))) {
      const m = { s: (qs.get('s') || '').trim(), p: (qs.get('p') || '').trim(), n: (qs.get('n') || '').trim() };
      sessionStorage.setItem('py_po', JSON.stringify(m));
      for (const k of PO_KEYS) localStorage.removeItem('py_po_' + k.slice(3));
      localStorage.setItem('py_po_customer', JSON.stringify({ biz: m.s, name: m.n, phone: m.p }));
      for (const k of ['po', 's', 'p', 'n']) qs.delete(k);
      history.replaceState(history.state, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash);
    }
    return JSON.parse(sessionStorage.getItem('py_po') || 'null');
  } catch { return null; }
})();
const rk = (k) => (PO && PO_KEYS.includes(k) ? 'py_po_' + k.slice(3) : k);
let cart = load('py_cart', {});   // sku -> units
let activeCat = 'הכל';
let activeDept = '';
let query = '';
let readyFile = null;       // prepared File for sharing

function load(k, d) { try { return JSON.parse(localStorage.getItem(rk(k))) ?? d; } catch { return d; } }
function save(k, v) { try { localStorage.setItem(rk(k), JSON.stringify(v)); } catch {} }

/* category column: "מחלקה · קטגוריה" */
function splitCat(v) {
  const [a, b] = String(v || '').split('·').map((x) => x.trim());
  return b ? { dept: a, cat: b } : { dept: '', cat: a || 'כללי' };
}
const showSku = (p) => !/^X/i.test(p.sku);
const hasPrice = (p) => p.price > 0;
// price + (when on sale) the old price struck through
const priceHTML = (p) => `${p.was > p.price && hasPrice(p) ? `<s class="was">${nis(p.was)}</s> ` : ''}${nis(p.price)} <small>ליח׳ + מע״מ</small>`;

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
      was: parseFloat(String(r[8] || '').replace(/[^\d.]/g, '')) || 0,   // optional "price before sale" (column 9)
      out: /אזל/.test(r[7] || ''),   // temporarily out of stock: shown greyed, cannot be ordered
    };
  }).filter((p) => p.sku && p.name && !p.hidden);
  bySku = new Map(products.map((p) => [p.sku, p]));
  for (const k of Object.keys(cart)) if (!bySku.has(k) || !(cart[k] > 0)) delete cart[k];
}

/* ---------- catalog ---------- */
const PH = 'img/icon-192.png';

const HOT = '⭐ מבצעים וחדשים';
const MINE = '🔁 המוצרים שלי';
const mineSet = () => new Set(load('py_mine', []).filter((s) => bySku.has(s)));
function renderCats() {
  const depts = [...new Set(products.map((p) => p.dept))].filter(Boolean);
  if (!depts.includes(activeDept)) activeDept = depts[0] || '';
  $('#depts').hidden = depts.length < 2;
  $('#fPrint').href = 'print.html' + (activeDept ? '?d=' + encodeURIComponent(activeDept) : '');
  $('#depts').innerHTML = depts.map((d) =>
    `<button class="dept${d === activeDept ? ' on' : ''}" data-dept="${esc(d)}">${esc(d)}</button>`).join('');
  const hot = products.some((p) => p.tag);
  if (activeCat === HOT && !hot) activeCat = 'הכל';
  const mine = mineSet().size > 0;
  if (activeCat === MINE && !mine) activeCat = 'הכל';
  const cats = ['הכל', ...(hot ? [HOT] : []), ...(mine ? [MINE] : []), ...new Set(products.filter((p) => p.dept === activeDept).map((p) => p.cat))];
  $('#cats').innerHTML = cats.map((c) =>
    `<button class="chip${c === activeCat ? ' on' : ''}${c === HOT || c === MINE ? ' hot' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
}

function stepHTML(p, qty) {
  return `<div class="step" data-sku="${esc(p.sku)}">
    <button data-act="plus" aria-label="הוספת ${p.pack}">+</button>
    <input data-act="set" type="number" inputmode="numeric" min="0" step="${p.pack}" value="${qty}" aria-label="כמות יחידות">
    <button data-act="minus" aria-label="הפחתת ${p.pack}">−</button>
  </div>`;
}

const askBackLink = (p) => waLink(`שלום, מתי ${prodRef(p)} יחזור למלאי?`);
const backHTML = (p) => `<a class="add back" href="${esc(askBackLink(p))}" target="_blank" rel="noopener">💬 לשאול מתי יחזור</a>`;

function cardInner(p) {
  const qty = p.out ? 0 : (cart[p.sku] || 0);
  return `<div class="pic">${p.img
      ? `<img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy" decoding="async">`
      : `<img class="ph" src="${PH}" alt="">`}
      ${qty ? `<span class="badge">${qty}</span>` : ''}${p.out ? '<span class="ptag out">אזל זמנית</span>' : p.tag ? `<span class="ptag${p.tag === 'מבצע' ? ' sale' : ''}">${p.tag}</span>` : ''}</div>
    <div class="info">
      <div class="name">${esc(p.name)}</div>
      <div class="meta">${showSku(p) ? `מק״ט ${esc(p.sku)}` : '&nbsp;'}${p.pack > 1 ? ` · ${p.pack} יח׳ באריזה` : ''}</div>
      <div class="price">${hasPrice(p) ? priceHTML(p) : askPriceHTML(p)}</div>
      ${p.out ? backHTML(p) : qty ? stepHTML(p, qty) : `<button class="add" data-act="add" data-sku="${esc(p.sku)}">הוספה${p.pack > 1 ? ` (${p.pack} יח׳)` : ''}</button>`}
    </div>`;
}

/* Forgiving search: no niqqud/punctuation, final letters unified, light plural/prefix stripping, a few domain synonyms.
   Every query word must match some product word (prefix match); SKU digits still match as before. */
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const norm = (s) => String(s).toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/["'״׳`\-]/g, '')
  .replace(/[.,;:!?()\[\]{}\/\\_·•|+*=~<>״]/g, ' ').replace(/[ךםןףץ]/g, (c) => FINALS[c]);
function stem(w) {                                   // w is already normalized (final letters unified)
  if (w.length > 3 && 'הולבש'.includes(w[0])) w = w.slice(1);
  const t = w.replace(/(ימ|ות|ה)$/, ''); return t.length >= 2 ? t : w;
}
const SYN_GROUPS = [
  ['חכה', 'חכות', 'מוט', 'מוטות'], ['כלוב', 'כלובים'], ['אוכל', 'מזון'], ['דג', 'דגים'],
  ['פיתיון', 'פתיון', 'פיתיונות', 'פתיונות'], ['כלב', 'כלבים'], ['חתול', 'חתולים'], ['תוכי', 'תוכים', 'ציפור', 'ציפורים'],
];
const SYN = new Map();
SYN_GROUPS.forEach((g, i) => g.forEach((w) => { SYN.set(norm(w), i); SYN.set(stem(norm(w)), i); }));
const variants = (w) => [...new Set([w, stem(w)])];
function wordAlts(w) {                                 // a query word -> everything it may match (itself, stem, synonyms)
  const g = SYN.get(w) ?? SYN.get(stem(w));
  return g == null ? variants(w) : [...new Set(SYN_GROUPS[g].flatMap((x) => variants(norm(x))).concat(variants(w)))];
}
const searchWords = (q) => norm(q).split(/\s+/).filter(Boolean).map((w) => ({ raw: w, alts: wordAlts(w) }));
function matches(p, words) {
  const text = norm(p.name + ' ' + p.cat);
  const toks = text.split(/\s+/).filter(Boolean).flatMap(variants);
  const sku = showSku(p) ? norm(p.sku) : '';
  return words.every((w) => (sku && sku.includes(w.raw)) || (w.raw.length >= 3 && text.includes(w.raw))
    || w.alts.some((a) => toks.some((t) => t.startsWith(a))));
}

function renderGrid() {
  const q = query.trim();
  const words = searchWords(q);
  const mine = mineSet();
  const list = products.filter((p) => words.length
    ? matches(p, words)
    : activeCat === HOT ? !!p.tag
    : activeCat === MINE ? mine.has(p.sku)
    : (p.dept === activeDept && (activeCat === 'הכל' || p.cat === activeCat)));
  let html = ''; let lastCat = null;
  const showTitles = activeCat === 'הכל' && !q;
  for (const p of list) {
    if (showTitles && p.cat !== lastCat) { html += `<h2 class="cat-title">${esc(p.cat)}</h2>`; lastCat = p.cat; }
    html += `<article class="card${cart[p.sku] && !p.out ? ' in' : ''}${p.out ? ' out' : ''}" data-card="${esc(p.sku)}">${cardInner(p)}</article>`;
  }
  $('#grid').innerHTML = html;
  $('#empty').hidden = list.length > 0;
  if (!list.length) $('#empty').innerHTML = q
    ? `לא מצאנו — <a class="ask-wa" href="${waLink('שלום, אני מחפש/ת: ' + q)}" target="_blank" rel="noopener">💬 לשאול את יהודה</a>`
    : 'לא נמצאו מוצרים';
}

/* ---------- repeat order ---------- */
function updateReorder() {
  const last = load('py_last_order', null);
  const ok = last && Object.keys(last.cart || {}).some((s) => bySku.has(s) && !bySku.get(s).out);
  $('#reorderBtn').hidden = !ok || Object.keys(cart).length > 0;
  if (ok) $('#reorderBtn').textContent = `↻ הזמנה חוזרת (${last.date})`;
}
// fills the cart from a saved order, skipping products that are hidden / gone / out of stock
function reorderFrom(saved) {
  let n = 0; let skipped = 0;
  for (const [sku, q] of Object.entries(saved.cart || {})) {
    if (bySku.has(sku) && !bySku.get(sku).out && q > 0) { cart[sku] = q; n++; } else skipped++;
  }
  save('py_cart', cart); renderGrid(); updateBar(true);
  toast(n ? `${n} מוצרים מההזמנה הקודמת נוספו${skipped ? ` (${skipped} לא זמינים, דולגו)` : ''}. אפשר לשנות כמויות` : 'המוצרים מההזמנה הקודמת כבר לא בקטלוג');
  if (n) { renderSheet(); openSheet('#sheet'); }
}
function onReorder() { const last = load('py_last_order', null); if (last) reorderFrom(last); }

/* ---------- my past orders (sent from this device): last 5, each with "order again" ---------- */
const loadHistory = () => load('py_history', []);
function renderHistory() {
  const h = loadHistory().slice(0, 5); const box = $('#history');
  box.hidden = !h.length; if (!h.length) return;
  box.innerHTML = `<summary>📋 ההזמנות האחרונות שלי (${h.length})</summary>` + h.map((o, i) => `
    <div class="hrow"><span><b>${esc(new Date(o.date).toLocaleDateString('he-IL'))}</b> · ${o.lines} מוצרים · ${nis(o.total)}</span>
      <button class="hbtn" data-hist="${i}">🔁 להזמין שוב</button></div>`).join('');
}

/* ---------- quick add by SKU: lines like "1205 10" or "1205x10" ---------- */
function onQuickAdd() {
  const ta = $('#qaText'); const bad = []; let added = 0;
  for (const raw of ta.value.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const m = line.match(/^(.+?)\s*[xX×*]\s*(\d+)$/) || line.match(/^(\S+)\s+(\d+)$/) || line.match(/^(\S+)$/);
    const sku = m ? m[1].trim() : line; const p = bySku.get(sku);
    if (!p) { bad.push(`${sku} (לא קיים)`); continue; }
    if (p.out) { bad.push(`${sku} (אזל)`); continue; }
    const q = m && m[2] ? parseInt(m[2], 10) : p.pack;
    if (!(q > 0)) continue;
    cart[sku] = (cart[sku] || 0) + q; added++;
  }
  save('py_cart', cart); renderGrid(); updateBar(true); renderSheet();
  const r = $('#qaMsg'); r.hidden = false;
  r.textContent = `${added ? `נוספו ${added} מוצרים. ` : ''}${bad.length ? `לא נוספו: ${bad.join(', ')}` : ''}`.trim() || 'לא נמצאו שורות להוספה';
  r.classList.toggle('bad', !!bad.length);
  ta.value = bad.length ? bad.map((b) => b.split(' ')[0]).join('\n') : '';
}

/* ---------- notice from Yehuda (notice.txt, edited in the management screen) ---------- */
async function loadNotice() {
  try {
    const t = (await (await fetch('notice.txt?t=' + Math.floor(Date.now() / 60000), { cache: 'no-cache' })).text()).trim();
    if (!t || t.startsWith('<') || load('py_notice_seen', '') === t) return;
    $('#noticeTxt').textContent = '📢 ' + t; $('#notice').hidden = false;
    $('#noticeX').onclick = () => { save('py_notice_seen', t); $('#notice').hidden = true; };
  } catch {}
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
// one-tap questions to Yehuda on WhatsApp, with the product already written
const prodRef = (p) => `${p.name}${showSku(p) ? ` (מק"ט ${p.sku})` : ''}`;
const askPriceLink = (p) => waLink(`שלום, אשמח לקבל מחיר עבור: ${prodRef(p)}`);
const askAboutLink = (p) => waLink(`שלום, יש לי שאלה על: ${prodRef(p)}\n`);
const askPriceHTML = (p) => `<a class="ask" href="${esc(askPriceLink(p))}" target="_blank" rel="noopener">מחיר לפי הצעה · <u>לבקש מחיר</u></a>`;

function renderZoom() {
  const p = bySku.get(zoomSku); if (!p) return;
  const qty = p.out ? 0 : (cart[p.sku] || 0);
  $('#zoomImg').src = p.img || PH;
  $('#zoomImg').alt = p.name;
  $('#zoomInfo').innerHTML = `<div class="name">${esc(p.name)}</div>
    <div class="meta">${showSku(p) ? `מק״ט ${esc(p.sku)}` : ''}${p.pack > 1 ? `${showSku(p) ? ' · ' : ''}${p.pack} יח׳ באריזה` : ''}</div>
    <div class="price">${hasPrice(p) ? priceHTML(p) : askPriceHTML(p)}</div>
    ${p.out ? `<p class="out-note">אזל זמנית מהמלאי</p>${backHTML(p)}` : qty ? stepHTML(p, qty) : `<button class="add" data-act="add" data-sku="${esc(p.sku)}">הוספה להזמנה${p.pack > 1 ? ` (${p.pack} יח׳)` : ''}</button>`}
    <a class="ask-prod" href="${esc(askAboutLink(p))}" target="_blank" rel="noopener">💬 שאלה על המוצר בווטסאפ</a>`;
}
function openZoom(sku) { zoomSku = sku; renderZoom(); openSheet('#zoom'); }

function refreshCard(sku) {
  const el = document.querySelector(`[data-card="${CSS.escape(sku)}"]`);
  if (!el) return;
  el.innerHTML = cardInner(bySku.get(sku));
  el.classList.toggle('in', !!cart[sku] && !bySku.get(sku).out);
}

/* ---------- cart ---------- */
function totals() {
  let sub = 0; let units = 0; let lines = 0; let ask = 0;
  for (const [sku, qty] of Object.entries(cart)) {
    const p = bySku.get(sku); if (!p || p.out) continue;
    sub += p.price * qty; units += qty; lines++; if (!hasPrice(p)) ask++;
  }
  sub = round2(sub);
  const vat = round2(sub * CONFIG.vat);
  return { sub, vat, total: round2(sub + vat), units, lines, ask };
}

function setQty(sku, qty, { bump = false } = {}) {
  const p = bySku.get(sku); if (!p) return;
  qty = Math.max(0, Math.round(Number(qty) || 0));
  if (p.out && qty > (cart[sku] || 0)) { toast('המוצר אזל זמנית'); return; }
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
  bar.hidden = !Object.keys(cart).length;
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

/* ---------- minimum order (settings.json, set by Yehuda) ---------- */
let MIN = 0; let DELIV = '';
const minGap = (t) => (MIN > 0 && t.sub < MIN ? round2(MIN - t.sub) : 0);
async function loadSettings() {
  try { const j = await (await fetch('settings.json?t=' + Math.floor(Date.now() / 60000), { cache: 'no-cache' })).json(); MIN = Math.max(0, +j.minOrder || 0); DELIV = String(j.delivery || '').trim(); } catch {}
  const fd = $('#fDeliv'); fd.textContent = DELIV ? '🚚 ' + DELIV : ''; fd.hidden = !DELIV;
  if (!$('#sheet').hidden) renderSheet();
}

/* ---------- footer: contact card, share, price list ---------- */
function saveContact() {
  const v = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${CONFIG.business} - סיטונאות`, `ORG:${CONFIG.business}`, `TEL;TYPE=CELL:+${CONFIG.whatsapp}`,
    `URL:${location.origin + location.pathname}`, 'END:VCARD'].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([v], { type: 'text/vcard' })); a.download = 'Parrot Yhuda.vcf';
  document.body.appendChild(a); a.click(); a.remove();
}
async function shareCatalog() {
  const url = location.origin + location.pathname; const text = `הקטלוג הסיטונאי של ${CONFIG.business}: ציוד לחיות מחמד ולדייג. מזמינים בכמה לחיצות:`;
  if (navigator.share) { try { await navigator.share({ title: CONFIG.business, text, url }); } catch {} return; }
  window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank');
}
async function downloadPriceList() {
  const btn = $('#fPrice'); btn.disabled = true; btn.textContent = 'מכין...';
  try {
    const ExcelJS = await loadExcel(); const wb = new ExcelJS.Workbook();
    const depts = [...new Set(products.map((p) => p.dept))];
    for (const d of depts) {
      const ws = wb.addWorksheet(d || 'מוצרים', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }] });
      ws.columns = [12, 20, 46, 18, 12, 10].map((width) => ({ width }));
      ws.mergeCells('A1:F1'); ws.getCell('A1').value = `מחירון ${CONFIG.business} · ${d} · ${new Date().toLocaleDateString('he-IL')} · המחירים ליחידה לפני מע״מ`;
      ws.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0A1A6F' } };
      ws.getRow(2).values = ['מק״ט', 'קטגוריה', 'שם מוצר', 'מחיר ליחידה', 'באריזה', 'תגית'];
      ws.getRow(2).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1596DC' } }; });
      for (const p of products.filter((x) => x.dept === d)) {
        const r = ws.addRow([showSku(p) ? p.sku : '', p.cat, p.name, hasPrice(p) ? p.price : 'לפי הצעה', p.pack, p.tag]);
        r.getCell(4).numFmt = '₪#,##0.00';
      }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]));
    a.download = `מחירון ${CONFIG.business} ${new Date().toLocaleDateString('he-IL').replace(/\./g, '-')}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove(); toast('המחירון ירד ✓');
  } catch (e) { console.error(e); toast('לא הצלחתי להכין את המחירון'); }
  finally { btn.disabled = false; btn.textContent = '⬇ מחירון לאקסל'; }
}

function renderSheet() {
  const items = Object.entries(cart).map(([sku, qty]) => [bySku.get(sku), qty]).filter(([p]) => p);
  $('#lines').innerHTML = items.length ? items.map(([p, qty]) => p.out ? `
    <div class="line outline">
      <img class="thumb" src="${esc(p.img || PH)}" alt="" loading="lazy">
      <div><div class="ln-name">${esc(p.name)}</div><div class="ln-sub out-flag">⛔ אזל זמנית, לא ייכלל בהזמנה</div>
        <button class="link-btn" style="padding:4px 0" data-act="remove" data-sku="${esc(p.sku)}">הסרה</button></div>
      <div class="ln-right"><span class="ln-total">—</span></div>
    </div>` : `
    <div class="line">
      <img class="thumb" src="${esc(p.img || PH)}" alt="" loading="lazy">
      <div><div class="ln-name">${esc(p.name)}</div>
        <div class="ln-sub">${hasPrice(p) ? nis(p.price) + ' ליח׳' : 'מחיר לפי הצעה'}${showSku(p) ? ' · מק״ט ' + esc(p.sku) : ''}</div>
        <button class="link-btn" style="padding:4px 0" data-act="remove" data-sku="${esc(p.sku)}">הסרה</button></div>
      <div class="ln-right"><span class="ln-total">${hasPrice(p) ? nis(round2(p.price * qty)) : '—'}</span>${stepHTML(p, qty)}</div>
    </div>`).join('') : '<p class="empty">העגלה ריקה</p>';
  const t = totals();
  const gap = minGap(t);
  $('#totals').innerHTML = items.length ? `
    ${MIN > 0 ? `<div class="minbar${gap ? '' : ' ok'}"><span>${gap ? `עוד <b>${nis(gap)}</b> למינימום הזמנה (${nis(MIN)} לפני מע״מ)` : `✓ עברתם את מינימום ההזמנה`}</span><i style="width:${Math.min(100, Math.round(t.sub / MIN * 100))}%"></i></div>` : ''}
    <div><span>סה״כ יחידות</span><span>${t.units.toLocaleString('he-IL')}</span></div>
    <div><span>סה״כ לפני מע״מ</span><span>${nis(t.sub)}</span></div>
    <div><span>מע״מ ${Math.round(CONFIG.vat * 100)}%</span><span>${nis(t.vat)}</span></div>
    <div class="grand"><span>סה״כ כולל מע״מ</span><span>${nis(t.total)}</span></div>
    ${DELIV ? `<p class="deliv">🚚 ${esc(DELIV)}</p>` : ''}
    ${t.ask ? `<p class="ask-note">${t.ask === 1 ? 'מוצר אחד' : t.ask + ' מוצרים'} במחיר לפי הצעה. המחיר יימסר בנפרד.</p>` : ''}` : '';
  $('#sendBtn').disabled = !items.some(([p]) => !p.out);
}

function openSheet(id) {
  $(id).hidden = false; document.body.classList.add('no-scroll');
  if (!history.state?.sheet) history.pushState({ sheet: id }, '');
}
function closeSheets() {
  $('#sheet').hidden = true; $('#ready').hidden = true; $('#zoom').hidden = true; document.body.classList.remove('no-scroll');
}

/* ---------- order (Excel builder lives in excel.js) ---------- */
function orderId() {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}${p(d.getMonth() + 1)}${String(d.getFullYear()).slice(2)}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function currentOrder(c, id) {
  const items = Object.entries(cart).map(([sku, qty]) => [bySku.get(sku), qty]).filter(([p]) => p)
    .map(([p, qty]) => ({ sku: p.sku, name: p.name, img: p.img, qty, price: hasPrice(p) ? p.price : 0, showSku: showSku(p) }));
  return { id, date: new Date().toISOString(), business: CONFIG.business, vat: CONFIG.vat, c, items };
}
const orderUrl = (o) => location.origin + location.pathname.replace(/index\.html$/, '') + 'order.html#o=' + encodeOrder(o);

function orderText(c, id, link) {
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
    link ? `\n📥 לחיצה כאן מורידה את קובץ האקסל של ההזמנה:\n${link}` : null,
  ].filter((x) => x !== null).join('\n');
}

const waLink = (text) => `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(text)}`;
// phones/tablets only: on a PC the Windows share box is confusing, a download + 📎 is clearer
const canShareFiles = (f) => !!(matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.share && navigator.canShare({ files: [f] }));

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2600);
}

let lastOrder = null; let excelReady = null;
function onSend() {
  // must stay synchronous: WhatsApp has to open straight from the tap
  const c = customer();
  const err = $('#err'); err.hidden = true;
  $('#fBiz').classList.toggle('bad', !c.biz); $('#fPhone').classList.toggle('bad', !c.phone);
  if (!c.biz || !c.phone) {
    err.textContent = 'נא למלא שם עסק וטלפון'; err.hidden = false;
    (c.biz ? $('#fPhone') : $('#fBiz')).focus(); return;
  }
  const outs = Object.keys(cart).filter((s) => bySku.get(s)?.out);
  if (outs.length) { err.textContent = 'יש בהזמנה מוצר שאזל זמנית. נא להסיר אותו ולשלוח שוב'; err.hidden = false; return; }
  if (PO) { sendPhoneOrder(c); return; }
  save('py_customer', c);
  const gap = minGap(totals());
  if (gap) { err.textContent = `מינימום הזמנה ${nis(MIN)} לפני מע״מ. חסרים עוד ${nis(gap)}`; err.hidden = false; return; }
  const id = orderId(); const o = currentOrder(c, id);
  lastOrder = { c, id, o, text: orderText(c, id, orderUrl(o) + '&x=1') };   // x=1: the link downloads the Excel for Yehuda
  window.open(waLink(lastOrder.text), '_blank');
  save('py_mine', [...new Set([...load('py_mine', []), ...Object.keys(cart)])]);
  save('py_last_order', { cart: { ...cart }, date: new Date().toLocaleDateString('he-IL') });
  const t = totals();
  save('py_history', [{ id, date: new Date().toISOString(), cart: { ...cart }, lines: t.lines, units: t.units, total: t.total }, ...loadHistory()].slice(0, 20));
  renderHistory();
  $('#readySum').textContent = `${t.lines} מוצרים · ${nis(t.total)} כולל מע״מ · הזמנה ${id}`;
  $('#sheet').hidden = true; $('#ready').hidden = false; fileSent(false);
  readyFile = null; excelReady = makeOrderXlsx(o).then((f) => (readyFile = f)).catch(() => null); // ready for "also send the Excel file"
}

/* phone order: wa.me to the CUSTOMER with the order + link, and the order is recorded in Yehuda's py_orders (same shape order.js writes) */
function sendPhoneOrder(c) {
  const id = orderId(); const o = currentOrder(c, id); const t = totals(); const link = orderUrl(o);
  const lines = Object.entries(cart).map(([sku, qty]) => { const p = bySku.get(sku); return p ? `• ${p.name}${showSku(p) ? ` (מק"ט ${p.sku})` : ''} × ${qty} = ${hasPrice(p) ? nis(round2(p.price * qty)) : 'מחיר לפי הצעה'}` : ''; }).filter(Boolean);
  const text = [`שלום${c.name ? ' ' + c.name : ''}, זו ההזמנה שסיכמנו בטלפון (מס׳ ${id}). נא לבדוק ולאשר:`, '', ...lines, '',
    `סה"כ לפני מע"מ: ${nis(t.sub)}`, `מע"מ ${Math.round(CONFIG.vat * 100)}%: ${nis(t.vat)}`, `*סה"כ כולל מע"מ: ${nis(t.total)}*`, `\n📋 ההזמנה המלאה:\n${link}`, CONFIG.business].join('\n');
  const to = String(c.phone).replace(/\D/g, '').replace(/^0/, '972');
  window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, '_blank');
  try {
    const list = JSON.parse(localStorage.getItem('py_orders')) || []; const key = encodeOrder(o).slice(0, 400);
    if (!list.some((x) => x.key === key)) list.unshift({ key, id, phone: c.phone, name: c.name, biz: c.biz, date: o.date, lines: t.lines, total: t.total, sub: t.sub, link, status: 'new',
      items: o.items.filter((i) => i.qty > 0).map((i) => [i.sku, i.name, i.qty]) });
    localStorage.setItem('py_orders', JSON.stringify(list.slice(0, 500)));
  } catch {}
  cart = {}; save('py_cart', cart); closeSheets(); if (history.state?.sheet) history.back();
  renderGrid(); updateBar(); renderSheet(); toast('נשמרה ונשלחה ללקוח ✓ היא ב"הזמנות שלי"');
}
function exitPhoneOrder() {
  try { sessionStorage.removeItem('py_po'); for (const k of PO_KEYS) localStorage.removeItem('py_po_' + k.slice(3)); } catch {}
  location.replace(location.pathname);
}

// after the Excel is shared, "סיימתי" becomes the main button
function fileSent(done) {
  $('#step2').classList.toggle('done', done);
  $('#shareBtn').className = done ? 'secondary' : 'primary';
  $('#shareBtn').textContent = done ? '📎 לשלוח את הקובץ שוב' : '📎 שליחת קובץ האקסל ליהודה';
  $('#doneBtn').className = done ? 'primary' : 'secondary';
}
async function onShare() {
  if (!lastOrder) return;
  let f = readyFile;
  if (!f) {   // still being prepared: wait, but a share long after the tap is refused, so then ask for one more tap
    const btn = $('#shareBtn'); btn.disabled = true; btn.textContent = 'מכין את הקובץ...';
    const t0 = Date.now(); f = await excelReady; btn.disabled = false;
    if (!f) { fileSent(false); toast('לא הצלחתי להכין את הקובץ'); return; }
    if (Date.now() - t0 > 3000 && canShareFiles(f)) { btn.textContent = '📎 הקובץ מוכן, ללחוץ לשליחה'; return; }
    fileSent(false);
  }
  const msg = `הזמנה ${lastOrder.id} מ-${lastOrder.c.biz} (קובץ אקסל)`;
  if (canShareFiles(f)) {
    try { await navigator.share({ files: [f], text: msg }); fileSent(true); }
    catch (e) { if (e.name !== 'AbortError') toast('השיתוף לא הצליח. נסו שוב'); }
    return;
  }
  fileSent(true);
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('הקובץ ירד למחשב. בצ׳אט עם יהודה לוחצים 📎 ומצרפים אותו');
}

/* ---------- init ---------- */
/* ---------- personal store link: ?s=<store>&p=<phone>, read once, then cleaned from the address ---------- */
function readPersonalLink() {
  if (PO) return;
  const qs = new URLSearchParams(location.search); const phone = qs.get('p') || '';
  if (!(qs.has('s') || /^\+?[\d\- ]{9,}$/.test(phone))) return;
  const isPhone = /^\+?[\d\- ]{9,}$/.test(phone); const cur = load('py_customer', {});
  if (!cur.biz && !cur.phone) save('py_customer', { ...cur, ...(qs.get('s') ? { biz: qs.get('s').trim() } : {}), ...(isPhone ? { phone: phone.trim() } : {}) });
  qs.delete('s'); if (isPhone) qs.delete('p');
  history.replaceState(history.state, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash);
}

async function init() {
  readPersonalLink();
  if (PO) { $('#poTxt').textContent = 'מצב הזמנה טלפונית ל-' + (load('py_customer', {}).biz || 'לקוח'); $('#poBanner').hidden = false; $('#poX').onclick = exitPhoneOrder; $('#sendTxt').textContent = 'שמירה ושליחה ללקוח לאישור'; }
  if (!PO && !localStorage.getItem('py_mine')) { const lo = load('py_last_order', null); if (lo?.cart) save('py_mine', Object.keys(lo.cart)); }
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
  // אחרי בחירה: תחילת התוצאות, בלי להחזיר את הלוגו אם כבר גללו מעבר לו
  const headEnd = () => $('#head').offsetHeight;
  const toResults = () => { if (window.scrollY > headEnd()) window.scrollTo({ top: headEnd() }); };
  $('#toTop').onclick = () => window.scrollTo({ top: 0 });
  new IntersectionObserver(([x]) => { $('#toTop').hidden = x.isIntersecting; }).observe($('#head'));
  $('#depts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dept]'); if (!b) return;
    activeDept = b.dataset.dept; activeCat = 'הכל'; save('py_dept', activeDept); renderCats(); renderGrid(); toResults();
  });
  $('#cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    activeCat = b.dataset.cat; renderCats(); renderGrid(); toResults();
  });
  let qt; $('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { query = e.target.value; renderGrid(); toResults(); }, 120); });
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
  $('#textBtn').addEventListener('click', () => lastOrder && window.open(waLink(lastOrder.text), '_blank'));
  $('#doneBtn').addEventListener('click', () => {
    cart = {}; save('py_cart', cart); readyFile = null; closeSheets();
    if (history.state?.sheet) history.back();
    renderGrid(); updateBar(); toast('תודה! ההזמנה נשלחה ל-Parrot Yhuda');
  });
  window.addEventListener('popstate', closeSheets);
  $('#reorderBtn').addEventListener('click', onReorder);
  $('#history').addEventListener('click', (e) => { const b = e.target.closest('[data-hist]'); if (b) reorderFrom(loadHistory()[+b.dataset.hist]); });
  $('#qaBtn').addEventListener('click', onQuickAdd);
  $('#qaOpen').addEventListener('click', () => { $('#quick').open = true; renderSheet(); openSheet('#sheet'); loadExcel().catch(() => {}); });
  $('#askBtn').href = waLink('שלום, יש לי שאלה:\n');
  $('#moreBtn').addEventListener('click', () => { const m = $('#toolsMore'); m.hidden = !m.hidden; $('#moreBtn').setAttribute('aria-expanded', String(!m.hidden)); });
  // first visit only: 3 simple steps, dismissed once and remembered
  if (!localStorage.getItem('py_howto')) { $('#howto').hidden = false; $('#howtoX').onclick = () => { save('py_howto', 1); $('#howto').hidden = true; }; }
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

  loadNotice(); loadSettings();
  $('#fWa').href = waLink('שלום, ');
  $('#fSave').addEventListener('click', saveContact);
  $('#fShare').addEventListener('click', shareCatalog);
  $('#fPrice').addEventListener('click', downloadPriceList);
  try { await loadProducts(); }
  catch { $('#empty').textContent = 'לא ניתן לטעון את הקטלוג. נסו לרענן.'; $('#empty').hidden = false; return; }
  // a link like ?d=דייג opens that department and the store's phone remembers it; ?c=hot opens sales & new
  const qs = new URLSearchParams(location.search);
  if (qs.get('d')) save('py_dept', qs.get('d'));
  activeDept = load('py_dept', '') || activeDept;
  if (qs.get('c') === 'hot') activeCat = HOT;
  renderCats(); renderGrid(); updateBar(); renderHistory(); openProductLink();
}
init();

