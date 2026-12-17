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

let order = null;
async function start() {
  const code = (location.hash.match(/o=([^&]+)/) || [])[1];
  try { if (!code) throw 0; order = decodeOrder(code); }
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
    <section class="olines">
      ${o.items.map((p, i) => `
        <div class="oline">
          <span class="on">${i + 1}</span>
          <img src="${esc(p.img || 'img/icon-192.png')}" alt="" loading="lazy">
          <div><div class="oname">${esc(p.name)}</div><div class="osub">${p.showSku ? 'מק״ט ' + esc(p.sku) + ' · ' : ''}${p.price > 0 ? nis(p.price) + ' ליח׳' : 'מחיר לפי הצעה'}</div></div>
          <div class="oq"><b>× ${p.qty}</b><span>${p.price > 0 ? nis(Math.round(p.qty * p.price * 100) / 100) : '—'}</span></div>
        </div>`).join('')}
    </section>
    <section class="totals ototals">
      <div><span>מוצרים / יחידות</span><span>${t.lines} / ${t.units}</span></div>
      <div><span>סה״כ לפני מע״מ</span><span>${nis(t.sub)}</span></div>
      <div><span>מע״מ ${Math.round(VAT * 100)}%</span><span>${nis(t.vat)}</span></div>
      <div class="grand"><span>סה״כ כולל מע״מ</span><span>${nis(t.total)}</span></div>
      ${t.ask ? `<p class="ask-note">${t.ask} מוצרים במחיר לפי הצעה (לא כלולים בסכום).</p>` : ''}
    </section>`;
  $('#oCall').href = 'tel:' + c.phone;
  $('#oActions').hidden = false;
  $('#oConfirm').onclick = () => {
    const msg = `שלום${c.name ? ' ' + c.name : ''}, קיבלנו את ההזמנה מס׳ ${o.id} (${t.lines} מוצרים, ${nis(t.total)} כולל מע״מ). נעדכן כשהיא יוצאת אליכם. תודה! ${BUSINESS}`;
    window.open(`https://wa.me/${intlPhone(c.phone)}?text=${encodeURIComponent(msg)}`, '_blank');
  };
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
start();
