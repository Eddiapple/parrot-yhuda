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
  try { localStorage.setItem(OKEY, JSON.stringify(list.slice(0, 200))); } catch {}
}
const STATUS = { new: ['חדשה', 's-new'], ok: ['אושרה ללקוח', 's-ok'], sent: ['יצאה 🚚', 's-sent'] };
const tabs = (on) => `<nav class="otabs"><a href="order.html" class="${on === 'o' ? 'on' : ''}">📦 הזמנות</a><a href="order.html#customers" class="${on === 'c' ? 'on' : ''}">👥 הלקוחות שלי</a></nav>`;
const CATALOG = location.origin + location.pathname.replace(/order\.html$/, '');
const DAY = 864e5;
function showCustomers() {
  document.title = 'הלקוחות שלי | Parrot Yhuda';
  $('#oTitle').innerHTML = 'הלקוחות שלי';
  const by = new Map();
  for (const o of loadOrders()) {
    const k = intlPhone(o.phone); if (!k) continue;
    const c = by.get(k) || { phone: o.phone, biz: o.biz, name: o.name || '', n: 0, sum: 0, last: 0 };
    c.n++; c.sum += o.total || 0; const t = new Date(o.date).getTime();
    if (t > c.last) { c.last = t; c.biz = o.biz; if (o.name) c.name = o.name; }
    by.set(k, c);
  }
  const list = [...by.values()].sort((a, b) => b.last - a.last);
  if (!list.length) { $('#oMain').innerHTML = tabs('c') + '<p class="empty">עוד אין לקוחות.<br>כל חנות שתזמין תופיע כאן אוטומטית.</p>'; return; }
  const ago = (t) => { const d = Math.floor((Date.now() - t) / DAY); return d <= 0 ? 'היום' : d === 1 ? 'אתמול' : `לפני ${d} ימים`; };
  const msgCat = (c) => `שלום${c.name ? ' ' + c.name : ''}! הקטלוג המעודכן של ${BUSINESS}, להזמנה בכמה לחיצות:\n${CATALOG}`;
  const msgMiss = (c) => `שלום${c.name ? ' ' + c.name : ''}, מזמן לא שמענו ממך 🙂\nיש לנו מוצרים חדשים ומבצעים. להזמנה מהקטלוג:\n${CATALOG}?c=hot\n${BUSINESS}`;
  const msgPers = (c) => `שלום${c.name ? ' ' + c.name : ''}! זה הקישור האישי שלך לקטלוג של ${BUSINESS}. הפרטים שלך כבר מולאו, נשאר רק לבחור מוצרים:\n${CATALOG}?s=${encodeURIComponent(c.biz)}&p=${encodeURIComponent(c.phone)}`;
  const row = (c) => { const late = Date.now() - c.last > 30 * DAY; const wa = (m) => `https://wa.me/${intlPhone(c.phone)}?text=${encodeURIComponent(m)}`;
    return `<div class="crow${late ? ' late' : ''}">
      <div class="cinfo"><b>${esc(c.biz)}</b><small>${c.name ? esc(c.name) + ' · ' : ''}${c.n === 1 ? 'הזמנה אחת' : c.n + ' הזמנות'} · ${nis(c.sum)}</small><small>הזמנה אחרונה: ${ago(c.last)}${late ? ' · <span class="danger">מזמן לא הזמין</span>' : ''}</small></div>
      <div class="cbtns">
        ${late ? `<a class="cbtn remind" href="${esc(wa(msgMiss(c)))}" target="_blank">🔔 תזכורת</a>` : `<a class="cbtn" href="${esc(wa(msgCat(c)))}" target="_blank">💬 קטלוג</a>`}
        <a class="cbtn" href="${esc(wa(msgPers(c)))}" target="_blank">🔗 קישור אישי</a>
        <a class="cbtn call" href="tel:${esc(c.phone)}">📞</a>
      </div></div>`; };
  const late = list.filter((c) => Date.now() - c.last > 30 * DAY);
  $('#oMain').innerHTML = tabs('c') + (late.length ? `<p class="chint">🔔 ${late.length === 1 ? 'חנות אחת לא הזמינה' : late.length + ' חנויות לא הזמינו'} יותר מחודש. לחיצה על "תזכורת" שולחת להן הודעה מוכנה.</p>` : '') +
    `<div class="ollist">${list.map(row).join('')}</div>`;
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
  if (!list.length) { $('#oMain').innerHTML = tabs('o') + '<p class="empty">עוד אין הזמנות.<br>כל הזמנה שנפתחת מהקישור בווטסאפ תישמר כאן.</p>'; return; }
  const open = list.filter((x) => x.status !== 'sent'); const done = list.filter((x) => x.status === 'sent');
  const row = (x) => `<a class="olrow" href="${esc(x.link)}">
      <div><b>${esc(x.biz)}</b><small>${esc(new Date(x.date).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }))} · ${x.lines} מוצרים · ${nis(x.total)}</small></div>
      <div class="olst"><span class="sbadge ${STATUS[x.status || 'new'][1]}">${STATUS[x.status || 'new'][0]}</span>${x.miss ? `<span class="sbadge s-miss">חסרים ${x.miss}</span>` : ''}${x.picked && x.status !== 'sent' ? `<small>נאספו ${x.picked}/${x.lines}</small>` : ''}</div>
    </a>`;
  $('#oMain').innerHTML = tabs('o') + salesSummary(list) + `<h2 class="olh">בטיפול (${open.length})</h2><div class="ollist">${open.map(row).join('') || '<p class="empty">אין הזמנות פתוחות 👍</p>'}</div>` +
    (done.length ? `<h2 class="olh">יצאו (${done.length})</h2><div class="ollist">${done.slice(0, 50).map(row).join('')}</div>` : '');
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
  o.items = o.x.map(([sku, qty, price]) => { const p = bySku.get(sku) || {}; return { sku, qty, price, name: p.name || `מוצר ${sku}`, img: p.img || '', showSku: !/^X/i.test(sku) }; });
  const t = orderTotals(o);
  const when = new Date(o.date).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
  document.title = `הזמנה ${o.id} · ${o.c.biz}`;
  $('#oTitle').innerHTML = `הזמנה ${esc(o.id)}<br><small>${esc(when)}</small>`;
  const c = o.c;
  $('#oMain').innerHTML = `
    <section class="ocust">
      <h1>${esc(c.biz)}</h1>
      ${c.name ? `<p>👤 ${esc(c.name)}</p>` : ''}
      <p>📞 <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></p>
      ${c.addr ? `<p>📍 ${esc(c.addr)}</p>` : ''}
      ${c.notes ? `<p class="onote">📝 ${esc(c.notes)}</p>` : ''}
    </section>
    <div class="oprog" id="oProg"></div>
    <section class="olines">
      ${o.items.map((p, i) => `
        <div class="oline" data-i="${i}">
          <span class="on">${i + 1}</span>
          <img src="${esc(p.img || 'img/icon-192.png')}" alt="" loading="lazy">
          <div><div class="oname">${esc(p.name)}</div><div class="osub">${p.showSku ? 'מק״ט ' + esc(p.sku) + ' · ' : ''}${p.price > 0 ? nis(p.price) + ' ליח׳' : 'מחיר לפי הצעה'}</div></div>
          <div class="oq"><b>× ${p.qty}</b><span>${p.price > 0 ? nis(Math.round(p.qty * p.price * 100) / 100) : '—'}</span></div>
          <button class="omiss" data-miss="${i}">חסר</button>
        </div>`).join('')}
    </section>
    <p class="ohint">במחסן: לוחצים על מוצר כשהוא נאסף ✓ · "חסר" אם אין במלאי</p>
    <section class="totals ototals">
      <div><span>מוצרים / יחידות</span><span>${t.lines} / ${t.units}</span></div>
      <div><span>סה״כ לפני מע״מ</span><span>${nis(t.sub)}</span></div>
      <div><span>מע״מ ${Math.round(VAT * 100)}%</span><span>${nis(t.vat)}</span></div>
      <div class="grand"><span>סה״כ כולל מע״מ</span><span>${nis(t.total)}</span></div>
      ${t.ask ? `<p class="ask-note">${t.ask} מוצרים במחיר לפי הצעה (לא כלולים בסכום).</p>` : ''}
    </section>
    <section class="oquick">
      <button class="secondary wide" id="oWh">📦 העברה למחסן/נהג</button>
      <h3>💬 הודעה מהירה ללקוח</h3>
      <div class="qgrid">${QUICK.map((q, i) => `<button class="qbtn" data-q="${i}">${esc(q)}</button>`).join('')}</div>
    </section>`;
  $('#oCall').href = 'tel:' + c.phone;
  $('#oActions').hidden = false;
  const KEYO = code.slice(0, 400);
  const rec = { key: KEYO, id: o.id, phone: c.phone, name: c.name, biz: c.biz, date: o.date, lines: t.lines, total: t.total, sub: t.sub, link: location.href, items: o.items.map((i) => [i.sku, i.name, i.qty]) };
  if (!loadOrders().some((x) => x.key === KEYO)) rec.status = 'new';
  upsertOrder(rec);
  $('#oList').hidden = false;
  // picking checklist, remembered on this device per order
  const KEY = 'py_pick_' + o.id + '_' + intlPhone(c.phone);
  const st = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || { done: [], miss: [] }; } catch { return { done: [], miss: [] }; } })();
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const paint = () => {
    document.querySelectorAll('.oline').forEach((el) => {
      const i = +el.dataset.i; el.classList.toggle('done', st.done.includes(i)); el.classList.toggle('miss', st.miss.includes(i));
    });
    const n = o.items.length; const d = st.done.length; const m = st.miss.length;
    upsertOrder({ key: KEYO, picked: d, miss: m });
    $('#oProg').innerHTML = d || m ? `נאספו <b>${d}</b> מתוך ${n}${m ? ` · <span class="danger">חסרים ${m}</span>` : ''}${d + m === n ? ' · <b>מוכן ✓</b>' : ''}` : '';
  };
  const toggle = (arr, i) => { const k = st[arr].indexOf(i); if (k >= 0) st[arr].splice(k, 1); else st[arr].push(i); };
  $('.olines').addEventListener('click', (e) => {
    const mb = e.target.closest('[data-miss]');
    if (mb) { const i = +mb.dataset.miss; toggle('miss', i); st.done = st.done.filter((x) => x !== i); }
    else { const el = e.target.closest('.oline'); if (!el) return; const i = +el.dataset.i; toggle('done', i); st.miss = st.miss.filter((x) => x !== i); }
    persist(); paint();
  });
  paint();
  const wa = (msg) => window.open(`https://wa.me/${intlPhone(c.phone)}?text=${encodeURIComponent(msg)}`, '_blank');
  const hi = `שלום${c.name ? ' ' + c.name : ''}`;
  $('#oConfirm').onclick = () => {
    const cur = loadOrders().find((x) => x.key === KEYO);
    if (!cur || cur.status !== 'sent') upsertOrder({ key: KEYO, status: 'ok' });
    const missing = st.miss.map((i) => '• ' + o.items[i].name);
    wa(`${hi}, קיבלנו את ההזמנה מס׳ ${o.id} (${t.lines} מוצרים). תודה!` +
      (missing.length ? `\n\nחסר כרגע במלאי:\n${missing.join('\n')}\nשאר ההזמנה בטיפול.` : '\nנעדכן כשהיא יוצאת אליכם.') + `\n${BUSINESS}`);
  };
  $('#oWh').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(['*רשימת ליקוט - הזמנה ' + o.id + '*', 'חנות: ' + c.biz, c.addr ? 'כתובת: ' + c.addr : null, 'טלפון: ' + c.phone, c.notes ? 'הערות: ' + c.notes : null, '',
    ...o.items.map((p) => `• ${p.qty} × ${p.name}${p.showSku ? ` (מק"ט ${p.sku})` : ''}`)].filter((x) => x !== null).join('\n')), '_blank');
  document.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => wa(`${hi}, לגבי הזמנה מס׳ ${o.id}: ${QUICK[+b.dataset.q]}.\n${BUSINESS}`); });
  $('#oShipped').onclick = () => upsertOrder({ key: KEYO, status: 'sent' }) || wa(`${hi}, ההזמנה מס׳ ${o.id} יצאה אליכם 🚚\nתודה ויום טוב! ${BUSINESS}`);
  $('#oExcel').onclick = async () => {
    const btn = $('#oExcel'); btn.disabled = true; btn.textContent = 'מכין...';
    try {
      const f = await makeOrderXlsx(o);
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      toast('קובץ האקסל ירד ✓');
    } catch { toast('לא הצלחתי להכין את הקובץ'); }
    finally { btn.disabled = false; btn.textContent = '⬇ אקסל'; }
  };
  $('#oPrint').onclick = () => window.print();
}
window.addEventListener('hashchange', () => { if (!/o=/.test(location.hash)) start(); });
start();
