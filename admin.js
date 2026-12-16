/* Parrot Yhuda: catalog management (owner only).
   No server: every save is written straight into the GitHub repo (products.csv + images)
   with the owner's personal access key, then GitHub Pages republishes the site (~1 min). */
'use strict';

const REPO = 'Eddiapple/parrot-yhuda';
const BRANCH = 'main';
const CSV_PATH = 'products.csv';
const IMG_DIR = 'img/products/';
const API = 'https://api.github.com/repos/' + REPO;
const HEAD = ['מקט', 'קטגוריה', 'שם מוצר', 'תמונה', 'מחיר ליחידה', 'יחידות באריזה', 'מוסתר'];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nis = (n) => '₪' + Number(n).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let token = localStorage.getItem('py_admin_key') || '';
let rows = [];            // [sku, category, name, image, price, pack, hidden]
let activeDept = ''; let activeCat = 'הכל'; let query = '';
let editing = null;       // original sku, or null for a new product
let newPhoto = null;      // Blob of a new photo

/* ---------- GitHub ---------- */
async function gh(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', ...(opts.headers || {}) },
  });
  if (!res.ok) { const e = new Error('GitHub ' + res.status); e.status = res.status; throw e; }
  return res.status === 204 ? null : res.json();
}
const b64ToText = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
function bytesToB64(bytes) {
  let s = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
async function readCSV() {
  const f = await gh(`/contents/${encodeURIComponent(CSV_PATH)}?ref=${BRANCH}&t=${Date.now()}`);
  return { sha: f.sha, rows: parseCSV(b64ToText(f.content)) };
}
async function putFile(path, bytes, message, sha) {
  return gh(`/contents/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: bytesToB64(bytes), branch: BRANCH, ...(sha ? { sha } : {}) }),
  });
}

/* ---------- CSV ---------- */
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
  return out.filter((r) => r.some((x) => x.trim() !== '')).slice(1).map((r) => HEAD.map((_, i) => (r[i] || '').trim()));
}
const cell = (v) => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
const toCSV = (rs) => '﻿' + [HEAD, ...rs].map((r) => r.map((v) => cell(String(v ?? ''))).join(',')).join('\r\n') + '\r\n';

const split = (c) => { if (!c.includes('·')) return ['', c.trim()]; const [a, b] = c.split('·').map((x) => x.trim()); return [a, b || '']; };
const isHidden = (r) => /^(כן|yes|1|v|x)$/i.test(r[6]);
const imgSrc = (r) => (r[3] ? (/^https?:|\//.test(r[3]) ? r[3] : IMG_DIR + r[3]) : 'img/icon-192.png');

/* ---------- list ---------- */
function render() {
  const depts = [...new Set(rows.map((r) => split(r[1])[0]))].filter(Boolean);
  if (!depts.includes(activeDept)) activeDept = depts[0] || '';
  $('#depts').hidden = depts.length < 2;
  $('#depts').innerHTML = depts.map((d) => `<button class="dept${d === activeDept ? ' on' : ''}" data-dept="${esc(d)}">${esc(d)}</button>`).join('');
  const cats = ['הכל', ...new Set(rows.filter((r) => split(r[1])[0] === activeDept).map((r) => split(r[1])[1]))];
  if (!cats.includes(activeCat)) activeCat = 'הכל';
  $('#cats').innerHTML = cats.map((c) => `<button class="chip${c === activeCat ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  const q = query.trim().toLowerCase();
  const list = rows.filter((r) => q
    ? r[2].toLowerCase().includes(q) || r[0].toLowerCase().includes(q)
    : split(r[1])[0] === activeDept && (activeCat === 'הכל' || split(r[1])[1] === activeCat));
  $('#list').innerHTML = list.map((r) => `
    <button class="arow${isHidden(r) ? ' off' : ''}" data-sku="${esc(r[0])}">
      <img src="${esc(imgSrc(r))}" alt="" loading="lazy">
      <span><span class="n">${esc(r[2])}</span><br><span class="m">${/^X/i.test(r[0]) ? 'ללא מק״ט' : 'מק״ט ' + esc(r[0])} · ${esc(split(r[1])[1])}</span></span>
      <span class="p">${r[4] ? nis(r[4]) : 'לפי הצעה'}</span>
    </button>`).join('') || '<p class="empty">לא נמצאו מוצרים</p>';
  $('#deptList').innerHTML = depts.map((d) => `<option value="${esc(d)}">`).join('');
}

/* ---------- edit ---------- */
function openEdit(sku) {
  editing = sku; newPhoto = null;
  const r = sku ? rows.find((x) => x[0] === sku) : ['', (activeDept ? activeDept + ' · ' : '') + (activeCat !== 'הכל' ? activeCat : ''), '', '', '', '1', ''];
  const [d, c] = split(r[1]);
  $('#editTitle').textContent = sku ? 'עריכת מוצר' : 'מוצר חדש';
  $('#eName').value = r[2]; $('#ePrice').value = r[4]; $('#eSku').value = /^X/i.test(r[0]) ? '' : r[0];
  $('#eDept').value = d; $('#eCat').value = c; $('#ePack').value = r[5] || 1; $('#eHidden').checked = isHidden(r);
  $('#ePhoto').src = sku ? imgSrc(r) : 'img/icon-192.png';
  $('#delBtn').hidden = !sku; $('#shareProdBtn').hidden = !sku; $('#editErr').hidden = true;
  fillCats();
  $('#edit').hidden = false; document.body.classList.add('no-scroll');
}
function fillCats() {
  const d = $('#eDept').value.trim();
  const cats = [...new Set(rows.filter((r) => split(r[1])[0] === d).map((r) => split(r[1])[1]))];
  $('#catList').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
}
function closeEdit() { $('#edit').hidden = true; document.body.classList.remove('no-scroll'); }

async function onPhoto(e) {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
    const M = 700; const k = Math.min(1, M / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    newPhoto = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    $('#ePhoto').src = URL.createObjectURL(newPhoto);
  } catch { toast('לא הצלחתי לקרוא את התמונה'); }
}

function nextSku(rs) {
  const nums = rs.map((r) => parseInt(r[0], 10)).filter((n) => !isNaN(n));
  return String((nums.length ? Math.max(...nums) : 1000) + 1);
}

async function save(op) {
  // op(rows) -> {rows, message}; always applied to the freshest copy, so two devices never overwrite each other
  for (let attempt = 0; attempt < 2; attempt++) {
    const cur = await readCSV();
    const res = op(cur.rows);
    try {
      await putFile(CSV_PATH, new TextEncoder().encode(toCSV(res.rows)), res.message, cur.sha);
      rows = res.rows; return;
    } catch (e) { if (e.status !== 409 || attempt) throw e; }
  }
}

async function onSave() {
  const err = $('#editErr'); err.hidden = true;
  const name = $('#eName').value.trim(); const cat = $('#eCat').value.trim(); const dept = $('#eDept').value.trim();
  const priceRaw = $('#ePrice').value.trim(); let sku = $('#eSku').value.trim();
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  if (!name) return fail('חסר שם מוצר');
  if (!cat) return fail('חסרה קטגוריה');
  if (priceRaw && !(parseFloat(priceRaw) >= 0)) return fail('מחיר לא תקין');
  if (/[·,]/.test(cat + dept)) return fail('בלי פסיקים או · בשם הקטגוריה');
  const btn = $('#saveBtn'); btn.disabled = true; btn.textContent = 'שומר...';
  try {
    const fresh = (await readCSV()).rows;
    const orig = editing;
    if (!sku) sku = orig && /^X/i.test(orig) ? orig : (orig || nextSku(fresh));
    if (sku !== orig && fresh.some((r) => r[0] === sku)) { fail('המק״ט ' + sku + ' כבר קיים'); return; }
    let image = orig ? (fresh.find((r) => r[0] === orig) || [])[3] || '' : '';
    if (newPhoto) {
      image = `${sku.replace(/[^\w-]/g, '')}-${Date.now().toString(36)}.jpg`;
      await putFile(IMG_DIR + image, new Uint8Array(await newPhoto.arrayBuffer()), `תמונה: ${name}`);
    }
    const price = priceRaw ? String(Math.round(parseFloat(priceRaw) * 100) / 100) : '';
    const row = [sku, dept ? `${dept} · ${cat}` : cat, name, image, price, String(Math.max(1, parseInt($('#ePack').value, 10) || 1)), $('#eHidden').checked ? 'כן' : ''];
    await save((rs) => {
      const i = orig ? rs.findIndex((r) => r[0] === orig) : -1;
      if (i >= 0) { rs[i] = row; return { rows: rs, message: `עדכון מוצר: ${name}` }; }
      // new product: place it after the last product of the same category
      let at = -1; rs.forEach((r, k) => { if (r[1] === row[1]) at = k; });
      rs.splice(at >= 0 ? at + 1 : rs.length, 0, row);
      return { rows: rs, message: `מוצר חדש: ${name}` };
    });
    closeEdit(); render(); toast('נשמר ✓ יופיע בקטלוג תוך כ־2 דקות');
  } catch (e) {
    console.error(e); fail(e.status === 401 || e.status === 403 ? 'מפתח הגישה לא תקף. צריך להתחבר מחדש.' : 'השמירה נכשלה. בדקו חיבור לאינטרנט ונסו שוב.');
  } finally { btn.disabled = false; btn.textContent = 'שמירה'; }
}

/* ---------- send a product link to a customer ---------- */
function productUrl(sku) { return location.origin + location.pathname.replace(/admin\.html$/, '') + '?p=' + encodeURIComponent(sku); }
async function onShareProduct() {
  const r = rows.find((x) => x[0] === editing); if (!r) return;
  const url = productUrl(r[0]);
  const text = `${r[2]}${r[4] ? ' · ' + nis(r[4]) + ' ליח׳ + מע״מ' : ''}\nלהזמנה מהקטלוג:`;
  if (navigator.share) { try { await navigator.share({ title: r[2], text, url }); } catch {} return; }
  window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank');
}

/* ---------- bulk price update ---------- */
function bulkScopes() {
  const s = [];
  if (activeCat !== 'הכל') s.push({ id: 'cat', label: `הקטגוריה "${activeCat}"`, test: (r) => r[1] === (activeDept ? `${activeDept} · ${activeCat}` : activeCat) });
  if (activeDept) s.push({ id: 'dept', label: `כל המחלקה "${activeDept}"`, test: (r) => split(r[1])[0] === activeDept });
  s.push({ id: 'all', label: 'כל הקטלוג', test: () => true });
  return s;
}
function newPrice(p, pct, step) { const v = Math.round((p * (1 + pct / 100)) / step) * step; return String(Math.round(Math.max(0, v) * 100) / 100); }
function bulkPreview() {
  const sc = bulkScopes().find((x) => x.id === (document.querySelector('[name=bscope]:checked') || {}).value);
  const pct = parseFloat($('#bPct').value); const step = parseFloat($('#bRound').value);
  const list = sc ? rows.filter((r) => r[4] && sc.test(r)) : [];
  if (!sc || isNaN(pct) || !pct) { $('#bPreview').innerHTML = `${list.length} מוצרים עם מחיר בבחירה הזו.`; return; }
  $('#bPreview').innerHTML = `<b>${list.length}</b> מוצרים יעודכנו (${pct > 0 ? '+' : ''}${pct}%). לדוגמה:<br>` +
    list.slice(0, 3).map((r) => `${esc(r[2])}: ${nis(r[4])} ← <b>${nis(newPrice(+r[4], pct, step))}</b>`).join('<br>');
}
function openBulk() {
  const sc = bulkScopes();
  $('#bScope').innerHTML = sc.map((x, i) => `<label><input type="radio" name="bscope" value="${x.id}"${i ? '' : ' checked'}> ${esc(x.label)}</label>`).join('');
  $('#bPct').value = ''; $('#bulkErr').hidden = true; bulkPreview();
  $('#bulk').hidden = false; document.body.classList.add('no-scroll');
}
function closeBulk() { $('#bulk').hidden = true; document.body.classList.remove('no-scroll'); }
async function onBulkSave() {
  const sc = bulkScopes().find((x) => x.id === (document.querySelector('[name=bscope]:checked') || {}).value);
  const pct = parseFloat($('#bPct').value); const step = parseFloat($('#bRound').value);
  const err = $('#bulkErr'); err.hidden = true;
  if (!sc || isNaN(pct) || !pct) { err.textContent = 'נא לכתוב אחוז שינוי'; err.hidden = false; return; }
  if (pct <= -100 || pct > 200) { err.textContent = 'אחוז לא סביר'; err.hidden = false; return; }
  const btn = $('#bulkSave'); btn.disabled = true; btn.textContent = 'מעדכן...';
  try {
    let n = 0;
    await save((rs) => {
      n = 0; for (const r of rs) if (r[4] && sc.test(r)) { r[4] = newPrice(+r[4], pct, step); n++; }
      return { rows: rs, message: `עדכון מחירים ${pct > 0 ? '+' : ''}${pct}%: ${sc.label} (${n} מוצרים)` };
    });
    closeBulk(); render(); toast(`${n} מחירים עודכנו ✓ יופיעו בקטלוג תוך כ־2 דקות`);
  } catch (e) { console.error(e); err.textContent = 'העדכון נכשל. נסו שוב.'; err.hidden = false; }
  finally { btn.disabled = false; btn.textContent = 'עדכון המחירים'; }
}

let delArmed = 0;
async function onDelete() {
  if (!editing) return;
  if (Date.now() - delArmed > 4000) { delArmed = Date.now(); $('#delBtn').textContent = 'ללחוץ שוב כדי למחוק סופית'; return; }
  const sku = editing; const btn = $('#delBtn'); btn.disabled = true; btn.textContent = 'מוחק...';
  try {
    await save((rs) => { const r = rs.find((x) => x[0] === sku); return { rows: rs.filter((x) => x[0] !== sku), message: `מחיקת מוצר: ${r ? r[2] : sku}` }; });
    closeEdit(); render(); toast('המוצר נמחק');
  } catch (e) { console.error(e); toast('המחיקה נכשלה'); }
  finally { btn.disabled = false; btn.textContent = 'מחיקת המוצר'; delArmed = 0; }
}

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3000);
}

/* ---------- start ---------- */
async function start() {
  try {
    const repo = await gh('');
    if (!repo.permissions || !repo.permissions.push) throw Object.assign(new Error('no push'), { status: 403 });
    rows = (await readCSV()).rows;
    $('#login').hidden = true; $('#app').hidden = false; render();
  } catch (e) {
    $('#app').hidden = true; $('#login').hidden = false;
    if (token) { const m = $('#loginErr'); m.textContent = e.status === 401 || e.status === 403 || e.status === 404 ? 'מפתח הגישה לא תקף' : 'אין חיבור. נסו שוב.'; m.hidden = false; }
  }
}

$('#loginBtn').addEventListener('click', () => {
  token = $('#tokenIn').value.trim(); if (!token) return;
  localStorage.setItem('py_admin_key', token); $('#tokenIn').value = ''; start();
});
$('#logout').addEventListener('click', () => { localStorage.removeItem('py_admin_key'); token = ''; location.reload(); });
$('#depts').addEventListener('click', (e) => { const b = e.target.closest('[data-dept]'); if (b) { activeDept = b.dataset.dept; activeCat = 'הכל'; render(); } });
$('#cats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { activeCat = b.dataset.cat; render(); } });
$('#q').addEventListener('input', (e) => { query = e.target.value; render(); });
$('#list').addEventListener('click', (e) => { const b = e.target.closest('[data-sku]'); if (b) openEdit(b.dataset.sku); });
$('#addBtn').addEventListener('click', () => openEdit(null));
$('#editClose').addEventListener('click', closeEdit);
$('#eDept').addEventListener('input', fillCats);
$('#eCam').addEventListener('change', onPhoto);
$('#eGal').addEventListener('change', onPhoto);
$('#saveBtn').addEventListener('click', onSave);
$('#delBtn').addEventListener('click', onDelete);
$('#shareProdBtn').addEventListener('click', onShareProduct);
$('#bulkBtn').addEventListener('click', openBulk);
$('#bulkClose').addEventListener('click', closeBulk);
$('#bulkSave').addEventListener('click', onBulkSave);
['#bScope', '#bPct', '#bRound'].forEach((s) => $(s).addEventListener('input', bulkPreview));
$('#bScope').addEventListener('change', bulkPreview);

if (token) start(); else $('#login').hidden = false;
