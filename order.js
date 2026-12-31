/* order.html: Yehuda opens the link from the customer's WhatsApp message and sees the order
   with photos and totals, downloads the Excel file, and confirms to the customer in one tap. */
'use strict';
const VAT = 0.18; const BUSINESS = 'Parrot Yhuda';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nis = (n) => '₪' + Number(n).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const out = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && f === '') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); out.push(row); }
  return out.slice(1);
}
// 050-1234567 -> 972501234567
const intlPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '972' + d.slice(1); return d; };
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3000); }

/* ---------- "my orders": every order Yehuda opens is kept on this device with its status ---------- */
const OKEY = 'py_orders';
const loadOrders = () => { try { return JSON.parse(localStorage.getItem(OKEY)) || []; } catch { return []; } };
function upsertOrder(rec) {
  const list = loadOrders(); const i = list.findIndex((x) => x.key === rec.key);
  if (i >= 0) list[i] = { ...list[i], ...rec }; else list.unshift(rec);
  try { localStorage.setItem(OKEY, JSON.stringify(list.slice(0, 500))); } catch {}
}
/* customer notes (typed by Yehuda, kept only on this device, keyed by intl phone) */
const NKEY = 'py_cnotes';
const loadNotes = () => { try { return JSON.parse(localStorage.getItem(NKEY)) || {}; } catch { return {}; } };
function setNote(phone, txt) {
  const n = loadNotes(); const k = intlPhone(phone); txt = String(txt || '').trim();
  if (txt) n[k] = txt; else delete n[k];
  try { localStorage.setItem(NKEY, JSON.stringify(n)); } catch {}
}
const noteOf = (phone) => loadNotes()[intlPhone(phone)] || '';

/* backup / restore: everything lives only in this device, so one tap saves it to a file (never goes to the repo) */
const BKEY = 'py_last_backup';
function buildBackup() {
  const picks = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('py_pick_')) picks[k] = localStorage.getItem(k); }
  return { py_backup: 1, date: new Date().toISOString(), orders: loadOrders(), picks, notes: loadNotes() };
}
async function doBackup() {
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const f = new File([JSON.stringify(buildBackup())], `גיבוי פארוט יהודה ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.share && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: 'גיבוי פארוט יהודה' }); }
    catch (e) { if (e.name === 'AbortError') return; toast('השיתוף לא הצליח'); return; }
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  try { localStorage.setItem(BKEY, String(Date.now())); } catch {}
  toast('הגיבוי נשמר ✓');
}
const RANK = { new: 0, ok: 1, sent: 2 };
const jparse = (t) => { try { return JSON.parse(t); } catch { return null; } };
// merge a backup into this device: adds what is missing, never deletes or overwrites newer local work
function mergeBackup(d) {
  const map = new Map(loadOrders().map((x) => [x.key, x])); let added = 0;
  for (const b of d.orders || []) {
    if (!b || !b.key) continue; const m = map.get(b.key);
    if (!m) { map.set(b.key, b); added++; continue; }
    m.paid = !!(m.paid || b.paid);
    if (!m.edits && b.edits) Object.assign(m, { edits: b.edits, total: b.total, sub: b.sub, lines: b.lines, items: b.items });
    if ((RANK[b.status] || 0) > (RANK[m.status] || 0)) m.status = b.status;
  }
  try { localStorage.setItem(OKEY, JSON.stringify([...map.values()].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 500))); } catch {}
  for (const [k, v] of Object.entries(d.picks || {})) {
    if (!k.startsWith('py_pick_')) continue;
    const a = jparse(v) || { done: [], miss: [] }; const l = jparse(localStorage.getItem(k));
    const u = (x, y) => [...new Set([...(x || []), ...(y || [])])];
    try { localStorage.setItem(k, JSON.stringify(l ? { done: u(l.done, a.done), miss: u(l.miss, a.miss) } : a)); } catch {}
  }
  const notes = loadNotes(); for (const [k, v] of Object.entries(d.notes || {})) if (!notes[k] && v) notes[k] = v;
  try { localStorage.setItem(NKEY, JSON.stringify(notes)); } catch {}
  return added;
}
async function doRestore(file) {
  try {
    const d = JSON.parse(await file.text());
    if (!d || !d.py_backup || !Array.isArray(d.orders)) throw new Error('bad');
    const n = mergeBackup(d); toast(n ? `שוחזרו ${n} הזמנות ✓` : 'הכל כבר היה במכשיר. לא נמחק כלום ✓'); return true;
  } catch { toast('זה לא קובץ גיבוי של הקטלוג'); return false; }
}
/* monthly report for the accountant: one xlsx, one row per order of the chosen month + totals row */
const monthOpts = () => {
  const now = new Date(); let h = '';
  for (let i = -1; i < 12; i++) {
    const dd = new Date(now.getFullYear(), now.getMonth() - 1 - i, 1);
    const v = dd.getFullYear() + '-' + String(dd.getMonth() + 1).padStart(2, '0');
    h += `<option value="${v}"${i === 0 ? ' selected' : ''}>${String(dd.getMonth() + 1).padStart(2, '0')}/${dd.getFullYear()}${i === 0 ? ' (חודש שעבר)' : ''}</option>`; }
  return h;
};
async function doReport(ym) {
  const [Y, M] = ym.split('-').map(Number);
  const rows = loadOrders().filter((x) => { const d = new Date(x.date); return d.getFullYear() === Y && d.getMonth() + 1 === M; }).sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!rows.length) { toast('אין הזמנות בחודש הזה'); return; }
  const btn = $('#rpDo'); btn.disabled = true;
  try {
    const ExcelJS = await loadExcel();
    const wb = new ExcelJS.Workbook(); wb.creator = BUSINESS;
    const ws = wb.addWorksheet(`${String(M).padStart(2, '0')}-${Y}`, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    ws.columns = [{ header: 'מס׳ הזמנה', width: 16 }, { header: 'תאריך', width: 12 }, { header: 'חנות', width: 26 }, { header: 'טלפון', width: 15 },
      { header: 'לפני מע״מ', width: 14 }, { header: 'מע״מ', width: 12 }, { header: 'סה״כ כולל מע״מ', width: 16 }, { header: 'שולם', width: 8 }];
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A1A6F' } }; c.alignment = { horizontal: 'center' }; });
    let S = 0; let V = 0; let T = 0;
    for (const x of rows) {
      const total = r2s(x.total || 0); const sub = x.sub != null ? r2s(x.sub) : r2s(total / (1 + VAT)); const vat = r2s(total - sub);
      S += sub; V += vat; T += total;
      ws.addRow([x.id, new Date(x.date).toLocaleDateString('he-IL'), x.biz, x.phone, sub, vat, total, x.paid ? 'כן' : 'לא']);
    }
    const tr = ws.addRow(['סה״כ', '', `${rows.length} הזמנות`, '', r2s(S), r2s(V), r2s(T), '']); tr.font = { bold: true };
    ws.eachRow((r, n) => { if (n > 1) for (const k of [5, 6, 7]) r.getCell(k).numFmt = '#,##0.00'; });
    const buf = await wb.xlsx.writeBuffer();
    const f = new File([buf], `דוח הזמנות ${Y}-${String(M).padStart(2, '0')}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (navigator.canShare && navigator.share && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: f.name }); } catch (e) { if (e.name === 'AbortError') return; toast('השיתוף לא הצליח'); return; }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    toast('הדוח נשמר ✓');
  } catch { toast('לא הצלחתי להכין את הדוח'); } finally { btn.disabled = false; }
}
function backupBar(withReport) {
  const list = loadOrders(); const last = +localStorage.getItem(BKEY) || 0;
  const since = last || Math.min(...list.map((x) => new Date(x.date).getTime() || Date.now()));
  const nag = list.length && Date.now() - since > 30 * DAY;
  return `${nag ? '<p class="chint bknag">💾 לא גיבית 30 יום. כדאי לגבות את ההזמנות והלקוחות</p>' : ''}
    <details class="bkmore"${nag ? ' open' : ''}><summary>⋯ עוד: גיבוי ושחזור</summary><div class="bkbar"><button class="cbtn" id="bkDo">⬇ גיבוי</button><label class="cbtn" for="bkFile">⬆ שחזור</label><input type="file" id="bkFile" accept=".json,application/json" hidden></div>${withReport ? `<div class="bkbar rpbar"><select id="rpMonth" aria-label="חודש">${monthOpts()}</select><button class="cbtn" id="rpDo">📊 דוח חודשי לרואה חשבון</button></div>` : ''}</details>`;
}
// puts html in the page and wires the backup buttons and customer notes
function setMain(html, again) {
  $('#oMain').innerHTML = html;
  const b = $('#bkDo'); if (b) b.onclick = doBackup;
  const rp = $('#rpDo'); if (rp) rp.onclick = () => doReport($('#rpMonth').value);
  const f = $('#bkFile'); if (f) f.onchange = async () => { const x = f.files[0]; f.value = ''; if (x && await doRestore(x)) again(); };
  document.querySelectorAll('[data-cmore]').forEach((bt) => { bt.onclick = () => { const x = bt.closest('.crow').querySelector('.cxtra'); x.hidden = !x.hidden; }; });
  document.querySelectorAll('[data-nedit]').forEach((bt) => { bt.onclick = () => { const ed = bt.closest('.crow').querySelector('.cned'); ed.hidden = !ed.hidden; if (!ed.hidden) ed.querySelector('textarea').focus(); }; });
  document.querySelectorAll('[data-nsave]').forEach((bt) => { bt.onclick = () => { setNote(bt.dataset.nsave, bt.closest('.cned').querySelector('textarea').value); toast('ההערה נשמרה ✓'); again(); }; });
}
const STATUS = { new: ['חדשה', 's-new'], ok: ['אושרה ללקוח', 's-ok'], sent: ['יצאה 🚚', 's-sent'] };
const tabs0 = (on) => `<nav class="otabs"><a href="order.html" class="${on === 'o' ? 'on' : ''}">📦 הזמנות</a><a href="order.html#customers" class="${on === 'c' ? 'on' : ''}">👥 הלקוחות שלי</a></nav>`;
const tabs = (on) => tabs0(on) + '<a class="guidelink" href="guide.html">📖 איך משתמשים? מדריך קצר</a>' + backupBar(on === 'o');
const CATALOG = location.origin + location.pathname.replace(/order\.html$/, '');
const DAY = 864e5;
function showCustomers() {
  document.title = 'הלקוחות שלי | Parrot Yhuda';
  $('#oTitle').innerHTML = 'הלקוחות שלי';
  const by = new Map();
  for (const o of loadOrders()) {
    const k = intlPhone(o.phone); if (!k) continue;
    const c = by.get(k) || { phone: o.phone, biz: o.biz, name: o.name || '', n: 0, sum: 0, last: 0, bal: 0, unpaid: [] };
    c.n++; c.sum += o.total || 0; if (!o.paid) { c.bal = r2s(c.bal + (o.total || 0)); c.unpaid.push(o); } const t = new Date(o.date).getTime();
    if (t > c.last) { c.last = t; c.biz = o.biz; if (o.name) c.name = o.name; }
    by.set(k, c);
  }
  const list = [...by.values()].sort((a, b) => b.last - a.last);
  if (!list.length) { setMain(tabs('c') + '<p class="empty">עוד אין לקוחות.<br>כל חנות שתזמין תופיע כאן אוטומטית.</p>', showCustomers); return; }
  const ago = (t) => { const d = Math.floor((Date.now() - t) / DAY); return d <= 0 ? 'היום' : d === 1 ? 'אתמול' : `לפני ${d} ימים`; };
  const msgCat = (c) => `שלום${c.name ? ' ' + c.name : ''}! הקטלוג המעודכן של ${BUSINESS}, להזמנה בכמה לחיצות:\n${CATALOG}`;
  const msgMiss = (c) => `שלום${c.name ? ' ' + c.name : ''}, מזמן לא שמענו ממך 🙂\nיש לנו מוצרים חדשים ומבצעים. להזמנה מהקטלוג:\n${CATALOG}?c=hot\n${BUSINESS}`;
  const msgPers = (c) => `שלום${c.name ? ' ' + c.name : ''}! זה הקישור האישי שלך לקטלוג של ${BUSINESS}. הפרטים שלך כבר מולאו, נשאר רק לבחור מוצרים:\n${CATALOG}?s=${encodeURIComponent(c.biz)}&p=${encodeURIComponent(c.phone)}`;
  const msgPay = (c) => `שלום${c.name ? ' ' + c.name : ''}, תזכורת ידידותית על תשלום פתוח ל-${BUSINESS} 🙏\n` +
    c.unpaid.slice().reverse().map((o) => `• הזמנה ${o.id} מתאריך ${new Date(o.date).toLocaleDateString('he-IL')} - ${nis(o.total)}`).join('\n') + `\n\nסה"כ לתשלום: ${nis(c.bal)}\nתודה רבה! ${BUSINESS}`;
  const row = (c) => { const late = Date.now() - c.last > 30 * DAY; const wa = (m) => `https://wa.me/${intlPhone(c.phone)}?text=${encodeURIComponent(m)}`;
    return `<div class="crow${late ? ' late' : ''}">
      <div class="cinfo"><b>${esc(c.biz)}</b><small>${c.name ? esc(c.name) + ' · ' : ''}${c.n === 1 ? 'הזמנה אחת' : c.n + ' הזמנות'} · ${nis(c.sum)}</small>${c.bal > 0 ? `<small class="danger cbal">יתרה פתוחה ${nis(c.bal)}</small>` : ''}<small>הזמנה אחרונה: ${ago(c.last)}${late ? ' · <span class="danger">מזמן לא הזמין</span>' : ''}</small></div>
      ${noteOf(c.phone) ? `<p class="cnotetxt">📝 ${esc(noteOf(c.phone))}</p>` : ''}
      <div class="cned" hidden><textarea rows="2" maxlength="300" placeholder="למשל: משלם בצ'קים, משלוח רק בבוקר">${esc(noteOf(c.phone))}</textarea><button class="cbtn remind" data-nsave="${esc(c.phone)}">שמירה</button></div>
      <div class="cbtns">
        ${c.bal > 0 ? `<a class="cbtn pay" href="${esc(wa(msgPay(c)))}" target="_blank">💬 תזכורת תשלום</a>` : ''}
        ${late ? `<a class="cbtn remind" href="${esc(wa(msgMiss(c)))}" target="_blank">🔔 תזכורת</a>` : `<a class="cbtn" href="${esc(wa(msgCat(c)))}" target="_blank">💬 קטלוג</a>`}
        <a class="cbtn call" href="tel:${esc(c.phone)}">📞</a>
        <button class="cbtn" data-cmore="1" aria-label="עוד">⋯</button>
      </div>
      <div class="cxtra" hidden><button class="cbtn" data-nedit="1">📝 הערה</button><a class="cbtn" href="${esc(wa(msgPers(c)))}" target="_blank">🔗 קישור אישי לחנות</a><a class="cbtn" data-po="1" href="${esc(`${CATALOG}?po=1&s=${encodeURIComponent(c.biz)}&p=${encodeURIComponent(c.phone)}&n=${encodeURIComponent(c.name || '')}`)}" target="_blank">☎️ הזמנה טלפונית</a></div></div>`; };
  const late = list.filter((c) => Date.now() - c.last > 30 * DAY);
  setMain(tabs('c') + (late.length ? `<p class="chint">🔔 ${late.length === 1 ? 'חנות אחת לא הזמינה' : late.length + ' חנויות לא הזמינו'} יותר מחודש. לחיצה על "תזכורת" שולחת להן הודעה מוכנה.</p>` : '') +
    `<div class="ollist">${list.map(row).join('')}</div>`, showCustomers);
}
const r2s = (n) => Math.round(n * 100) / 100;
function salesSummary(list) {
  const now = new Date(); const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const wk0 = day0 - now.getDay() * DAY;                     // week starts on Sunday
  const mo0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const sub = (x) => (x.sub != null ? x.sub : r2s((x.total || 0) / (1 + VAT)));
  const tile = (label, from) => { const xs = list.filter((x) => new Date(x.date).getTime() >= from);
    return `<div class="stile"><span>${label}</span><b>${xs.length}</b><small>${xs.length === 1 ? 'הזמנה' : 'הזמנות'}</small><em>${nis(r2s(xs.reduce((s, x) => s + sub(x), 0)))}</em></div>`; };
  const by = new Map();
  for (const x of list) for (const [sku, name, qty] of x.items || []) { const b = by.get(sku) || { name, qty: 0 }; b.qty += qty; by.set(sku, b); }
  const top = [...by.values()].sort((a, b) => b.qty - a.qty).slice(0, 10);
  return `<div class="stiles">${tile('היום', day0)}${tile('השבוע', wk0)}${tile('החודש', mo0)}</div><p class="snote">סכומים לפני מע״מ</p>` +
    `<details class="best" id="bestBox"><summary>🏆 הכי מוזמנים</summary>${top.length
      ? '<ol>' + top.map((b) => `<li><span>${esc(b.name)}</span><b>${b.qty}</b></li>`).join('') + '</ol>'
      : '<p class="empty">יופיע אחרי שייפתחו הזמנות חדשות</p>'}</details>`;
}
function showList() {
  document.title = 'ההזמנות שלי | Parrot Yhuda';
  $('#oTitle').innerHTML = 'ההזמנות שלי';
  const list = loadOrders();
  if (!list.length) { setMain(tabs('o') + '<p class="empty">עוד אין הזמנות.<br>כל הזמנה שנפתחת מהקישור בווטסאפ תישמר כאן.</p>', showList); return; }
  const open = list.filter((x) => x.status !== 'sent'); const done = list.filter((x) => x.status === 'sent');
  const row = (x) => `<a class="olrow" href="${esc(x.link)}">
      <div><b>${esc(x.biz)}</b><small>${esc(new Date(x.date).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }))} · ${x.lines} מוצרים · ${nis(x.total)}</small></div>
      <div class="olst"><span class="sbadge ${STATUS[x.status || 'new'][1]}">${STATUS[x.status || 'new'][0]}</span><span class="sbadge ${x.paid ? 's-paid' : 's-unpaid'}">${x.paid ? '💰 שולם' : 'לא שולם'}</span>${x.miss ? `<span class="sbadge s-miss">חסרים ${x.miss}</span>` : ''}${x.picked && x.status !== 'sent' ? `<small>נאספו ${x.picked}/${x.lines}</small>` : ''}</div>
    </a>`;
  setMain(tabs('o') + salesSummary(list) + `<h2 class="olh">בטיפול (${open.length})</h2><div class="ollist">${open.map(row).join('') || '<p class="empty">אין הזמנות פתוחות 👍</p>'}</div>` +
    (done.length ? `<h2 class="olh">יצאו (${done.length})</h2><div class="ollist">${done.slice(0, 50).map(row).join('')}</div>` : ''), showList);
}

const QUICK = ['ההזמנה תגיע מחר', 'ההזמנה מוכנה לאיסוף', 'נא לאשר תשלום / העברה', 'יש לנו שאלה על ההזמנה'];
let order = null;
async function start() {
  const code = (location.hash.match(/o=([^&]+)/) || [])[1];
  if (!code) { location.hash.includes('customers') ? showCustomers() : showList(); return; }
  try { order = decodeOrder(code); }
  catch { $('#oMsg').textContent = 'הקישור להזמנה לא תקין או לא שלם.'; return; }
  const bySku = new Map();
  try {
    const rows = parseCSV(await (await fetch('products.csv?t=' + Date.now())).text());
    for (const r of rows) if (r[0]) bySku.set(r[0].trim(), { name: (r[2] || '').trim(), img: r[3] ? (/^https?:|\//.test(r[3]) ? r[3] : 'img/products/' + r[3].trim()) : '' });
  } catch {}
  const o = order;
  o.business = BUSINESS; o.vat = VAT;
  const KEYO = code.slice(0, 400);
  const saved = loadOrders().find((x) => x.key === KEYO) || {};
  o.items = o.x.map(([sku, qty, price]) => { const p = bySku.get(sku) || {}; return { sku, qty, orig: qty, price, name: p.name || `מוצר ${sku}`, img: p.img || '', showSku: !/^X/i.test(sku) }; });
  // quantities Yehuda changed earlier are kept with the order
  for (const it of o.items) if (saved.edits && saved.edits[it.sku] != null) it.qty = Math.max(0, +saved.edits[it.sku] || 0);
  const act = () => o.items.filter((p) => p.qty > 0);          // lines that still count
  const view = () => ({ ...o, items: act() });                  // what totals / Excel / messages use
  const tot = () => orderTotals(view());
  const lineTotal = (p) => (p.price > 0 ? nis(Math.round(p.qty * p.price * 100) / 100) : '—');
  const when = new Date(o.date).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
  document.title = `הזמנה ${o.id} · ${o.c.biz}`;
  $('#oTitle').innerHTML = `הזמנה ${esc(o.id)}<br><small>${esc(when)}</small>`;
  const c = o.c;
  const note = noteOf(c.phone);
  $('#oMain').innerHTML = `
    <section class="ocust">
      <h1>${esc(c.biz)}</h1>
      ${c.name ? `<p>👤 ${esc(c.name)}</p>` : ''}
      <p>📞 <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></p>
      ${c.addr ? `<p>📍 ${esc(c.addr)}</p>` : ''}
      ${c.notes ? `<p class="onote">📝 ${esc(c.notes)}</p>` : ''}
      ${note ? `<p class="onote cnote">📝 הערה שלי על הלקוח: ${esc(note)}</p>` : ''}
    </section>
    <div class="oprog" id="oProg"></div>
    <section class="olines" id="oLines"></section>
    <p class="ohint" id="oHint"></p>
    <section class="totals ototals" id="oTot"></section>
    <section class="opaid"><button class="paidbtn" id="oPaid"></button><small>לחיצה מחליפה בין "שולם" ל"לא שולם"</small></section>
    <section class="oquick">
      <button class="secondary wide upd" id="oUpd" hidden>📲 שליחת ההזמנה המעודכנת ללקוח</button>
      <details class="omore" id="oMoreBox"><summary>⋯ עוד פעולות</summary>
        <button class="secondary wide" id="oEdit">✏️ עדכון כמויות</button>
        <button class="secondary wide" id="oWh">📦 העברה למחסן/נהג</button>
        <button class="secondary wide" id="oExcel">⬇ הורדת אקסל</button>
        <button class="secondary wide" id="oPrint">🖨 הדפסה</button>
        <button class="secondary wide" id="oDn">🧾 תעודת משלוח</button>
        <label class="dnopt"><input type="checkbox" id="dnPrices"> להדפיס עם מחירים וסכומים</label>
        <h3>💬 הודעה מהירה ללקוח</h3>
        <div class="qgrid">${QUICK.map((q, i) => `<button class="qbtn" data-q="${i}">${esc(q)}</button>`).join('')}</div>
      </details>
    </section>`;
  $('#oCall').href = 'tel:' + c.phone;
  $('#oActions').hidden = false;
  let editMode = false;
  const lineHTML = (p, i) => `
        <div class="oline${p.qty <= 0 ? ' zero' : ''}" data-i="${i}">
          <span class="on">${i + 1}</span>
          <img src="${esc(p.img || 'img/icon-192.png')}" alt="" loading="lazy">
          <div><div class="oname">${esc(p.name)}</div><div class="osub">${p.showSku ? 'מק״ט ' + esc(p.sku) + ' · ' : ''}${p.price > 0 ? nis(p.price) + ' ליח׳' : 'מחיר לפי הצעה'}${p.qty !== p.orig ? ` · <span class="danger">במקור ${p.orig}</span>` : ''}</div></div>
          <div class="oq">${editMode ? `<input class="oqin" type="number" min="0" inputmode="numeric" data-qi="${i}" value="${p.qty}" aria-label="כמות">` : `<b>× ${p.qty}</b>`}<span>${lineTotal(p)}</span></div>
          <button class="omiss" data-miss="${i}">חסר</button>
        </div>`;
  const paintLines = () => {
    $('#oLines').innerHTML = o.items.map(lineHTML).join('');
    $('#oHint').textContent = editMode ? 'משנים כמות בכל שורה. 0 = מוציאים את המוצר מההזמנה. הסכום מתעדכן מיד.' : 'במחסן: לוחצים על מוצר כשהוא נאסף ✓ · "חסר" אם אין במלאי';
    $('#oEdit').textContent = editMode ? '✔ סיום עדכון כמויות' : '✏️ עדכון כמויות';
    paint();
  };
  const changed = () => o.items.filter((p) => p.qty !== p.orig);
  const paintTotals = () => {
    const t = tot();
    $('#oTot').innerHTML = `
      <div><span>מוצרים / יחידות</span><span>${t.lines} / ${t.units}</span></div>
      <div><span>סה״כ לפני מע״מ</span><span>${nis(t.sub)}</span></div>
      <div><span>מע״מ ${Math.round(VAT * 100)}%</span><span>${nis(t.vat)}</span></div>
      <div class="grand"><span>סה״כ כולל מע״מ</span><span>${nis(t.total)}</span></div>
      ${t.ask ? `<p class="ask-note">${t.ask} מוצרים במחיר לפי הצעה (לא כלולים בסכום).</p>` : ''}`;
    $('#oUpd').hidden = !changed().length;
  };
  // keep the edited quantities and fresh totals with the order on this device
  const persist2 = () => {
    const t = tot(); const edits = {}; for (const p of changed()) edits[p.sku] = p.qty;
    upsertOrder({ key: KEYO, edits, lines: t.lines, total: t.total, sub: t.sub, items: act().map((i) => [i.sku, i.name, i.qty]) });
  };
  const t0 = tot();
  const rec = { key: KEYO, id: o.id, phone: c.phone, name: c.name, biz: c.biz, date: o.date, lines: t0.lines, total: t0.total, sub: t0.sub, link: location.href, items: act().map((i) => [i.sku, i.name, i.qty]) };
  if (!saved.key) rec.status = 'new';
  upsertOrder(rec);
  $('#oList').hidden = false;
  // paid / not paid, saved with the order
  const paintPaid = () => {
    const paid = !!(loadOrders().find((x) => x.key === KEYO) || {}).paid;
    const b = $('#oPaid'); b.textContent = paid ? '💰 שולם' : 'לא שולם'; b.classList.toggle('on', paid);
  };
  $('#oPaid').onclick = () => { const paid = !(loadOrders().find((x) => x.key === KEYO) || {}).paid; upsertOrder({ key: KEYO, paid }); paintPaid(); toast(paid ? 'סומן כשולם ✓' : 'סומן כלא שולם'); };
  paintPaid();
  // picking checklist, remembered on this device per order
  const KEY = 'py_pick_' + o.id + '_' + intlPhone(c.phone);
  const st = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || { done: [], miss: [] }; } catch { return { done: [], miss: [] }; } })();
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  function paint() {
    document.querySelectorAll('.oline').forEach((el) => {
      const i = +el.dataset.i; el.classList.toggle('done', st.done.includes(i)); el.classList.toggle('miss', st.miss.includes(i));
    });
    const n = o.items.length; const d = st.done.length; const m = st.miss.length;
    upsertOrder({ key: KEYO, picked: d, miss: m });
    $('#oProg').innerHTML = d || m ? `נאספו <b>${d}</b> מתוך ${n}${m ? ` · <span class="danger">חסרים ${m}</span>` : ''}${d + m === n ? ' · <b>מוכן ✓</b>' : ''}` : '';
  }
  const toggle = (arr, i) => { const k = st[arr].indexOf(i); if (k >= 0) st[arr].splice(k, 1); else st[arr].push(i); };
  $('#oLines').addEventListener('click', (e) => {
    if (editMode) return;
    const mb = e.target.closest('[data-miss]');
    if (mb) { const i = +mb.dataset.miss; toggle('miss', i); st.done = st.done.filter((x) => x !== i); }
    else { const el = e.target.closest('.oline'); if (!el) return; const i = +el.dataset.i; toggle('done', i); st.miss = st.miss.filter((x) => x !== i); }
    persist(); paint();
  });
  $('#oLines').addEventListener('input', (e) => {
    const inp = e.target.closest('[data-qi]'); if (!inp) return;
    const p = o.items[+inp.dataset.qi]; p.qty = Math.max(0, Math.round(+inp.value || 0));
    const row = inp.closest('.oline'); row.classList.toggle('zero', p.qty <= 0); row.querySelector('.oq span').textContent = lineTotal(p);
    row.querySelector('.osub').innerHTML = row.querySelector('.osub').innerHTML.replace(/ · <span class="danger">.*?<\/span>/, '') + (p.qty !== p.orig ? ` · <span class="danger">במקור ${p.orig}</span>` : '');
    paintTotals(); persist2();
  });
  $('#oEdit').onclick = () => { editMode = !editMode; paintLines(); };
  paintLines(); paintTotals();
  const wa = (msg) => window.open(`https://wa.me/${intlPhone(c.phone)}?text=${encodeURIComponent(msg)}`, '_blank');
  const hi = `שלום${c.name ? ' ' + c.name : ''}`;
  $('#oUpd').onclick = () => {
    const t = tot();
    const lines = changed().map((p) => p.qty > 0 ? `• ${p.name}: ${p.orig} ← ${p.qty}` : `• ${p.name}: הוסר מההזמנה`);
    wa(`${hi}, עדכנו את הזמנה מס׳ ${o.id}:\n${lines.join('\n')}\n\nסה"כ לפני מע"מ: ${nis(t.sub)}\n*סה"כ כולל מע"מ: ${nis(t.total)}*\nתודה! ${BUSINESS}`);
  };
  $('#oConfirm').onclick = () => {
    const cur = loadOrders().find((x) => x.key === KEYO);
    if (!cur || cur.status !== 'sent') upsertOrder({ key: KEYO, status: 'ok' });
    const missing = st.miss.map((i) => '• ' + o.items[i].name);
    wa(`${hi}, קיבלנו את ההזמנה מס׳ ${o.id} (${tot().lines} מוצרים). תודה!` +
      (missing.length ? `\n\nחסר כרגע במלאי:\n${missing.join('\n')}\nשאר ההזמנה בטיפול.` : '\nנעדכן כשהיא יוצאת אליכם.') + `\n${BUSINESS}`);
  };
  $('#oWh').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(['*רשימת ליקוט - הזמנה ' + o.id + '*', 'חנות: ' + c.biz, c.addr ? 'כתובת: ' + c.addr : null, 'טלפון: ' + c.phone, c.notes ? 'הערות: ' + c.notes : null, note ? 'הערה על הלקוח: ' + note : null, '',
    ...act().map((p) => `• ${p.qty} × ${p.name}${p.showSku ? ` (מק"ט ${p.sku})` : ''}`)].filter((x) => x !== null).join('\n')), '_blank');
  document.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => wa(`${hi}, לגבי הזמנה מס׳ ${o.id}: ${QUICK[+b.dataset.q]}.\n${BUSINESS}`); });
  $('#oShipped').onclick = () => upsertOrder({ key: KEYO, status: 'sent' }) || wa(`${hi}, ההזמנה מס׳ ${o.id} יצאה אליכם 🚚\nתודה ויום טוב! ${BUSINESS}`);
  $('#oExcel').onclick = async () => {
    const btn = $('#oExcel'); btn.disabled = true; btn.textContent = 'מכין...';
    try {
      const f = await makeOrderXlsx(view());
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      toast('קובץ האקסל ירד ✓');
    } catch { toast('לא הצלחתי להכין את הקובץ'); }
    finally { btn.disabled = false; btn.textContent = '⬇ הורדת אקסל'; }
  };
  $('#oPrint').onclick = () => window.print();
  // delivery note: a clean A4 page built on demand (current quantities, zeros skipped), shown only when printing it
  $('#oDn').onclick = () => {
    const withP = $('#dnPrices').checked; const t = tot(); const day = new Date(o.date).toLocaleDateString('he-IL');
    let el = document.getElementById('dnote'); if (!el) { el = document.createElement('section'); el.id = 'dnote'; el.className = 'dnote'; document.body.appendChild(el); }
    el.innerHTML = `<div class="dn-head"><img src="img/logo.png" alt="" width="120"><div><h1>תעודת משלוח</h1><p><b>${esc(BUSINESS)}</b> · טלפון 050-4858559</p></div>
        <div class="dn-meta"><p>מס׳ תעודה: <b>${esc(o.id)}</b></p><p>תאריך: <b>${esc(day)}</b></p></div></div>
      <div class="dn-to"><b>לכבוד: ${esc(c.biz)}</b>${c.addr ? `<span>כתובת: ${esc(c.addr)}</span>` : ''}<span>טלפון: ${esc(c.phone)}</span></div>
      <table><thead><tr><th>מק״ט</th><th>שם המוצר</th><th>כמות</th>${withP ? '<th>מחיר ליח׳</th><th>סה״כ</th>' : ''}</tr></thead><tbody>
      ${act().map((p) => `<tr><td>${p.showSku ? esc(p.sku) : ''}</td><td>${esc(p.name)}</td><td>${p.qty}</td>${withP ? `<td>${p.price > 0 ? nis(p.price) : '—'}</td><td>${lineTotal(p)}</td>` : ''}</tr>`).join('')}
      </tbody></table>
      ${withP ? `<table class="dn-tot"><tr><td>סה״כ לפני מע״מ</td><td>${nis(t.sub)}</td></tr><tr><td>מע״מ ${Math.round(VAT * 100)}%</td><td>${nis(t.vat)}</td></tr><tr class="g"><td>סה״כ כולל מע״מ</td><td>${nis(t.total)}</td></tr></table>` : ''}
      <div class="dn-sign">שם המקבל / חתימה: ______________________________</div>`;
    document.body.classList.add('dn-print');
    const done = () => document.body.classList.remove('dn-print');
    window.addEventListener('afterprint', done, { once: true });
    window.print(); setTimeout(done, 1500);
  };
  $('#oMoreBtn').onclick = () => { const d = $('#oMoreBox'); d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  // link from the customer's WhatsApp message (&x=1): the Excel downloads by itself, once per order
  if (/[#&]x=1/.test(location.hash)) {
    history.replaceState(null, '', location.pathname + location.hash.replace(/&x=1/, ''));
    const k = 'py_xl_' + o.id;
    if (!localStorage.getItem(k)) { try { localStorage.setItem(k, '1'); } catch {} $('#oExcel').click(); }
  }
}
window.addEventListener('hashchange', () => { if (!/o=/.test(location.hash)) start(); });
start();
