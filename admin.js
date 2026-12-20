/* Parrot Yhuda: catalog management (owner only).
   No server: every save is written straight into the GitHub repo (products.csv + images)
   with the owner's personal access key, then GitHub Pages republishes the site (~1 min). */
'use strict';

const REPO = 'Eddiapple/parrot-yhuda';
const BRANCH = 'main';
const CSV_PATH = 'products.csv';
const IMG_DIR = 'img/products/';
const API = 'https://api.github.com/repos/' + REPO;
const HEAD = ['מקט', 'קטגוריה', 'שם מוצר', 'תמונה', 'מחיר ליחידה', 'יחידות באריזה', 'מוסתר', 'תגית', 'מחיר קודם'];
const tagOf = (v) => (/מבצע/.test(v || '') ? 'מבצע' : /חדש/.test(v || '') ? 'חדש' : /אזל/.test(v || '') ? 'אזל' : '');
const hotTag = (r) => ['מבצע', 'חדש'].includes(tagOf(r[7]));   // sales messages never list out-of-stock items

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nis = (n) => '₪' + Number(n).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const hashKey = (location.hash.match(/key=([^&]+)/) || [])[1];
if (hashKey) { localStorage.setItem('py_admin_key', decodeURIComponent(hashKey)); history.replaceState(null, '', location.pathname); }
let token = localStorage.getItem('py_admin_key') || '';
let rows = [];            // [sku, category, name, image, price, pack, hidden]
let activeDept = ''; let activeCat = 'הכל'; let query = '';
let editing = null;       // original sku, or null for a new product
let newPhoto = null;      // Blob of a new photo
let copyImage = '';       // image file reused when duplicating a product
let filter = '';          // '', 'noprice', 'hidden', 'nophoto'
const dirty = new Map();  // sku -> {name, price, pack, shown} edited in the desktop table, not saved yet
const wide = () => matchMedia('(min-width: 900px)').matches;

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
const FILTERS = {
  noprice: (r) => !r[4],
  hidden: (r) => isHidden(r),
  nophoto: (r) => !r[3],
  soldout: (r) => tagOf(r[7]) === 'אזל',
  tagged: (r) => !!tagOf(r[7]),
};
function visibleRows() {
  const q = query.trim().toLowerCase();
  if (q) return rows.filter((r) => r[2].toLowerCase().includes(q) || r[0].toLowerCase().includes(q));
  if (filter) return rows.filter(FILTERS[filter]);
  return rows.filter((r) => split(r[1])[0] === activeDept && (activeCat === 'הכל' || split(r[1])[1] === activeCat));
}
function cur(r) { // row values including unsaved table edits
  const d = dirty.get(r[0]) || {};
  return { name: d.name ?? r[2], price: d.price ?? r[4], pack: d.pack ?? (r[5] || '1'), was: d.was ?? (r[8] || ''), shown: d.shown ?? !isHidden(r) };
}
function render() {
  const depts = [...new Set(rows.map((r) => split(r[1])[0]))].filter(Boolean);
  if (!depts.includes(activeDept)) activeDept = depts[0] || '';
  $('#depts').hidden = depts.length < 2;
  $('#depts').innerHTML = depts.map((d) => `<button class="dept${d === activeDept && !filter ? ' on' : ''}" data-dept="${esc(d)}">${esc(d)}</button>`).join('');
  const cats = ['הכל', ...new Set(rows.filter((r) => split(r[1])[0] === activeDept).map((r) => split(r[1])[1]))];
  if (!cats.includes(activeCat)) activeCat = 'הכל';
  $('#cats').innerHTML = cats.map((c) => `<button class="chip${c === activeCat && !filter ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  for (const [k, f] of Object.entries(FILTERS)) {
    const n = rows.filter(f).length;
    $('#c' + k[0].toUpperCase() + k.slice(1)).textContent = n;
    document.querySelector(`[data-f="${k}"]`).classList.toggle('on', filter === k);
  }
  const list = visibleRows();
  if (wide()) {
    $('#list').className = 'atable';
    $('#list').innerHTML = list.length ? `<div class="th"><span>תמונה</span><span>שם המוצר</span><span>מק״ט · קטגוריה</span><span>מחיר לפני מע״מ</span><span>מחיר לפני מבצע</span><span>באריזה</span><span>מוצג</span><span></span></div>` +
      list.map((r) => { const v = cur(r); return `
      <div class="tr${dirty.has(r[0]) ? ' chg' : ''}${v.shown ? '' : ' off'}" data-row="${esc(r[0])}">
        <button class="timg" data-open="${esc(r[0])}" title="לחיצה לעריכה · אפשר לגרור לכאן תמונה חדשה"><img src="${esc(imgSrc(r))}" alt="" loading="lazy"></button>
        <span class="tnamewrap">${tagOf(r[7]) ? `<span class="ttag${tagOf(r[7]) === 'מבצע' ? ' sale' : tagOf(r[7]) === 'אזל' ? ' out' : ''}">${tagOf(r[7])}</span>` : ''}<input class="tname" data-k="name" value="${esc(v.name)}"></span>
        <span class="tmeta">${/^X/i.test(r[0]) ? 'ללא מק״ט' : esc(r[0])}<br><small>${esc(split(r[1])[1])}</small></span>
        <input class="tprice" data-k="price" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(v.price)}" placeholder="לפי הצעה">
        <input class="twas" data-k="was" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(v.was)}" placeholder="אין">
        <input class="tpack" data-k="pack" type="number" min="1" inputmode="numeric" value="${esc(v.pack)}">
        <label class="tshow"><input type="checkbox" data-k="shown"${v.shown ? ' checked' : ''}></label>
        <button class="link-btn" data-open="${esc(r[0])}">עריכה</button>
      </div>`; }).join('') : '<p class="empty">לא נמצאו מוצרים</p>';
  } else {
    $('#list').className = 'alist';
    $('#list').innerHTML = list.map((r) => `
    <button class="arow${isHidden(r) ? ' off' : ''}" data-open="${esc(r[0])}">
      <img src="${esc(imgSrc(r))}" alt="" loading="lazy">
      <span><span class="n">${tagOf(r[7]) === 'אזל' ? '⛔ ' : ''}${esc(r[2])}</span><br><span class="m">${/^X/i.test(r[0]) ? 'ללא מק״ט' : 'מק״ט ' + esc(r[0])} · ${esc(split(r[1])[1])}</span></span>
      <span class="p">${r[4] ? nis(r[4]) : 'לפי הצעה'}</span>
    </button>`).join('') || '<p class="empty">לא נמצאו מוצרים</p>';
  }
  $('#deptList').innerHTML = depts.map((d) => `<option value="${esc(d)}">`).join('');
  updateDirty();
}

/* ---------- inline table edits (desktop) ---------- */
function onTableInput(e) {
  const el = e.target; const k = el.dataset.k; if (!k) return;
  const tr = el.closest('[data-row]'); const sku = tr.dataset.row; const r = rows.find((x) => x[0] === sku);
  const d = { ...(dirty.get(sku) || {}) };
  d[k] = k === 'shown' ? el.checked : el.value.trim();
  const orig = { name: r[2], price: r[4], pack: r[5] || '1', was: r[8] || '', shown: !isHidden(r) };
  for (const key of Object.keys(d)) if (String(d[key]) === String(orig[key])) delete d[key];
  if (Object.keys(d).length) dirty.set(sku, d); else dirty.delete(sku);
  tr.classList.toggle('chg', dirty.has(sku));
  if (k === 'shown') tr.classList.toggle('off', !el.checked);
  updateDirty();
}
function updateDirty() {
  const n = dirty.size; $('#dirty').hidden = !n;
  $('#dirtyTxt').textContent = n === 1 ? 'מוצר אחד שונה ועוד לא נשמר' : `${n} מוצרים שונו ועוד לא נשמרו`;
}
async function onDirtySave() {
  for (const [sku, d] of dirty) {
    if ('name' in d && !d.name) return toast('יש מוצר בלי שם. נא להשלים לפני השמירה');
    if ('price' in d && d.price && !(parseFloat(d.price) >= 0)) return toast('יש מחיר לא תקין');
  }
  const btn = $('#dirtySave'); btn.disabled = true; btn.textContent = 'שומר...';
  try {
    const n = dirty.size;
    await save((rs) => {
      for (const r of rs) {
        const d = dirty.get(r[0]); if (!d) continue;
        if ('name' in d) r[2] = d.name;
        if ('price' in d) r[4] = d.price ? String(Math.round(parseFloat(d.price) * 100) / 100) : '';
        if ('pack' in d) r[5] = String(Math.max(1, parseInt(d.pack, 10) || 1));
        if ('was' in d) r[8] = d.was && parseFloat(d.was) > 0 ? String(Math.round(parseFloat(d.was) * 100) / 100) : '';
        if ('shown' in d) r[6] = d.shown ? '' : 'כן';
      }
      return { rows: rs, message: `עדכון ${n} מוצרים מהטבלה` };
    });
    dirty.clear(); render(); toast(`${n === 1 ? 'השינוי נשמר' : n + ' שינויים נשמרו'} ✓ יופיע בקטלוג תוך כ־2 דקות`);
  } catch (e) { console.error(e); toast(failMsg(e)); }
  finally { btn.disabled = false; btn.textContent = 'שמירת השינויים'; }
}
const failMsg = (e) => (e.status === 401 || e.status === 403 ? 'מפתח הגישה לא תקף. צריך להתחבר מחדש.' : 'השמירה נכשלה. בדקו חיבור לאינטרנט ונסו שוב.');

/* ---------- photos: resize, drag & drop, paste ---------- */
async function toJpeg(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const M = 900; const k = Math.min(1, M / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
}
async function uploadPhoto(sku, name, blob) {
  const image = `${sku.replace(/[^\w-]/g, '')}-${Date.now().toString(36)}.jpg`;
  await putFile(IMG_DIR + image, new Uint8Array(await blob.arrayBuffer()), `תמונה: ${name}`);
  return image;
}
async function setRowPhoto(sku, file) {
  const r = rows.find((x) => x[0] === sku); if (!r) return;
  toast('מעלה תמונה...');
  try {
    const image = await uploadPhoto(sku, r[2], await toJpeg(file));
    await save((rs) => { const x = rs.find((y) => y[0] === sku); if (x) x[3] = image; return { rows: rs, message: `תמונה חדשה: ${r[2]}` }; });
    render(); toast('התמונה הוחלפה ✓ תופיע בקטלוג תוך כ־2 דקות');
  } catch (e) { console.error(e); toast(failMsg(e)); }
}
const imgFile = (dt) => [...(dt?.files || [])].find((f) => f.type.startsWith('image/'));

/* ---------- edit ---------- */
function openEdit(sku) {
  editing = sku; newPhoto = null; copyImage = '';
  const r = sku ? rows.find((x) => x[0] === sku) : ['', (activeDept ? activeDept + ' · ' : '') + (activeCat !== 'הכל' ? activeCat : ''), '', '', '', '1', '', '', ''];
  const [d, c] = split(r[1]);
  $('#editTitle').textContent = sku ? 'עריכת מוצר' : 'מוצר חדש';
  $('#eName').value = r[2]; $('#ePrice').value = r[4]; $('#eSku').value = /^X/i.test(r[0]) ? '' : r[0];
  $('#eDept').value = d; $('#eCat').value = c; $('#ePack').value = r[5] || 1; $('#eHidden').checked = isHidden(r); $('#eTag').value = tagOf(r[7]); $('#eWas').value = r[8] || '';
  $('#ePhoto').src = sku ? imgSrc(r) : 'img/icon-192.png';
  $('#delBtn').hidden = !sku; $('#shareProdBtn').hidden = !sku; $('#dupBtn').hidden = !sku; $('#editErr').hidden = true;
  fillCats();
  $('#edit').hidden = false; document.body.classList.add('no-scroll');
}
// duplicate: same details and photo, new product (for another size / color)
function onDuplicate() {
  const r = rows.find((x) => x[0] === editing); if (!r) return;
  editing = null; copyImage = r[3]; newPhoto = null;
  $('#editTitle').textContent = 'מוצר חדש (עותק)'; $('#eSku').value = '';
  $('#delBtn').hidden = true; $('#shareProdBtn').hidden = true; $('#dupBtn').hidden = true;
  $('#eName').focus(); $('#eName').select();
  toast('נוצר עותק. משנים שם / מחיר ושומרים');
}
// a photo dropped outside a product row starts a new product with that photo
function newProductWithPhoto(file) { openEdit(null); useEditPhoto(file); toast('מוצר חדש עם התמונה. נשאר למלא שם ומחיר'); }
function showSaved(sku) {
  const r = rows.find((x) => x[0] === sku); if (!r) return;
  [activeDept, activeCat] = split(r[1]); filter = ''; query = ''; $('#q').value = '';
  render();
  const el = document.querySelector(`[data-row="${CSS.escape(sku)}"],[data-open="${CSS.escape(sku)}"]`);
  if (el) { const row = el.closest('.tr') || el; row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 2500); }
}
function fillCats() {
  const d = $('#eDept').value.trim();
  const cats = [...new Set(rows.filter((r) => split(r[1])[0] === d).map((r) => split(r[1])[1]))];
  $('#catList').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
}
function closeEdit() { $('#edit').hidden = true; document.body.classList.remove('no-scroll'); }

async function onPhoto(e) {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  await useEditPhoto(file);
}
async function useEditPhoto(file) {
  try { newPhoto = await toJpeg(file); $('#ePhoto').src = URL.createObjectURL(newPhoto); }
  catch { toast('לא הצלחתי לקרוא את התמונה'); }
}

function nextSku(rs, dept) {
  // next free number in the same department's range (fishing 1xxx, pets 2xxx), else after the highest
  const num = (list) => list.map((r) => parseInt(r[0], 10)).filter((n) => !isNaN(n));
  const same = dept ? num(rs.filter((r) => split(r[1])[0] === dept)) : [];
  const all = new Set(num(rs).map(String));
  let n = (same.length ? Math.max(...same) : Math.max(1000, ...num(rs))) + 1;
  while (all.has(String(n))) n++;
  return String(n);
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
  const priceRaw = $('#ePrice').value.trim(); const wasRaw = $('#eWas').value.trim(); let sku = $('#eSku').value.trim();
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  if (!name) return fail('חסר שם מוצר');
  if (!cat) return fail('חסרה קטגוריה');
  if (priceRaw && !(parseFloat(priceRaw) >= 0)) return fail('מחיר לא תקין');
  if (/[·,]/.test(cat + dept)) return fail('בלי פסיקים או · בשם הקטגוריה');
  const btn = $('#saveBtn'); btn.disabled = true; btn.textContent = 'שומר...';
  try {
    const fresh = (await readCSV()).rows;
    const orig = editing;
    if (!sku) sku = orig && /^X/i.test(orig) ? orig : (orig || nextSku(fresh, dept));
    if (sku !== orig && fresh.some((r) => r[0] === sku)) { fail('המק״ט ' + sku + ' כבר קיים'); return; }
    let image = orig ? (fresh.find((r) => r[0] === orig) || [])[3] || '' : copyImage;
    if (newPhoto) image = await uploadPhoto(sku, name, newPhoto);
    const price = priceRaw ? String(Math.round(parseFloat(priceRaw) * 100) / 100) : '';
    const row = [sku, dept ? `${dept} · ${cat}` : cat, name, image, price, String(Math.max(1, parseInt($('#ePack').value, 10) || 1)), $('#eHidden').checked ? 'כן' : '', $('#eTag').value, wasRaw && parseFloat(wasRaw) > 0 ? String(Math.round(parseFloat(wasRaw) * 100) / 100) : ''];
    await save((rs) => {
      const i = orig ? rs.findIndex((r) => r[0] === orig) : -1;
      if (i >= 0) { rs[i] = row; return { rows: rs, message: `עדכון מוצר: ${name}` }; }
      // new product: place it after the last product of the same category
      let at = -1; rs.forEach((r, k) => { if (r[1] === row[1]) at = k; });
      rs.splice(at >= 0 ? at + 1 : rs.length, 0, row);
      return { rows: rs, message: `מוצר חדש: ${name}` };
    });
    closeEdit(); showSaved(sku); toast('נשמר ✓ יופיע בקטלוג תוך כ־2 דקות');
  } catch (e) {
    console.error(e); fail(failMsg(e));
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

/* ---------- send the catalog / a sales message to customers ---------- */
const siteUrl = () => location.origin + location.pathname.replace(/admin\.html$/, '');
function openShare() {
  const depts = [...new Set(rows.map((r) => split(r[1])[0]))].filter(Boolean);
  const hot = rows.filter((r) => hotTag(r) && !isHidden(r));
  const opts = [{ id: '', label: 'כל הקטלוג', hint: 'לכל לקוח' }, ...depts.map((d) => ({ id: 'd:' + d, label: 'רק ' + d, hint: `נפתח ישר על ${d}, והטלפון של הלקוח זוכר את זה` }))];
  opts.push({ id: 'p:', label: '🖨 קטלוג להדפסה', hint: 'דף מסודר להדפסה, כל הקטלוג' }, ...depts.map((d) => ({ id: 'p:' + d, label: '🖨 להדפסה: ' + d, hint: 'דף מסודר להדפסה, רק ' + d })));
  if (hot.length) opts.push({ id: 'hot', label: `הודעת מבצעים וחדשים (${hot.length} מוצרים)`, hint: 'הודעה מוכנה עם רשימת המוצרים והמחירים' });
  $('#shareOpts').innerHTML = opts.map((o) => `<button class="sopt" data-s="${esc(o.id)}"><b>${esc(o.label)}</b><small>${esc(o.hint)}</small></button>`).join('');
  $('#share').hidden = false; document.body.classList.add('no-scroll');
}
async function onShareOpt(e) {
  const b = e.target.closest('[data-s]'); if (!b) return;
  const id = b.dataset.s; let url = siteUrl(); let text;
  if (id.startsWith('p:')) { window.open(url + 'print.html' + (id.length > 2 ? '?d=' + encodeURIComponent(id.slice(2)) : ''), '_blank'); return; }
  if (id.startsWith('d:')) { const d = id.slice(2); url += '?d=' + encodeURIComponent(d); text = `שלום! זה הקטלוג הסיטונאי של Parrot Yhuda: ציוד ${d}.\nבוחרים מוצרים וכמויות, וההזמנה מגיעה אליי לווטסאפ:`; }
  else if (id === 'hot') {
    url += '?c=hot';
    const hot = rows.filter((r) => hotTag(r) && !isHidden(r));
    const line = (r) => `• ${r[2]}${r[4] ? ' – ' + nis(r[4]) : ''}`;
    const sale = hot.filter((r) => tagOf(r[7]) === 'מבצע'); const neu = hot.filter((r) => tagOf(r[7]) === 'חדש');
    text = 'שלום! עדכון מ-Parrot Yhuda 👇\n' + (sale.length ? '\n🔥 מבצעים:\n' + sale.slice(0, 15).map(line).join('\n') + '\n' : '') +
      (neu.length ? '\n🆕 חדש במלאי:\n' + neu.slice(0, 15).map(line).join('\n') + '\n' : '') + '\nהמחירים ליחידה, לפני מע״מ. להזמנה מהקטלוג:';
  } else text = 'שלום! זה הקטלוג הסיטונאי של Parrot Yhuda.\nבוחרים מוצרים וכמויות, וההזמנה מגיעה אליי לווטסאפ:';
  if (navigator.share && !wide()) { try { await navigator.share({ text: text + '\n' + url }); } catch {} return; }
  window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank');
}

/* ---------- notice for all customers (notice.txt) ---------- */
async function readNotice() {
  try { const f = await gh(`/contents/notice.txt?ref=${BRANCH}&t=${Date.now()}`); return { sha: f.sha, text: b64ToText(f.content).trim() }; }
  catch (e) { if (e.status === 404) return { sha: null, text: '' }; throw e; }
}
async function openNotice() {
  $('#ntcErr').hidden = true; $('#ntcTxt').value = ''; $('#ntcPrev').hidden = true; $('#minIn').value = '';
  $('#ntc').hidden = false; document.body.classList.add('no-scroll');
  try { const n = await readNotice(); $('#ntcTxt').value = n.text; ntcPreview(); } catch (e) { console.error(e); }
  try { const s = await readSettings(); $('#minIn').value = s.data.minOrder || ''; $('#delivIn').value = s.data.delivery || ''; } catch (e) { console.error(e); }
}
async function readSettings() {
  try { const f = await gh(`/contents/settings.json?ref=${BRANCH}&t=${Date.now()}`); return { sha: f.sha, data: JSON.parse(b64ToText(f.content) || '{}') }; }
  catch (e) { if (e.status === 404) return { sha: null, data: {} }; throw e; }
}
async function saveMin() {
  const v = Math.max(0, Math.round(parseFloat($('#minIn').value) || 0)); const btn = $('#minSave'); btn.disabled = true;
  try {
    const s = await readSettings(); const data = { ...s.data, minOrder: v };
    await putFile('settings.json', new TextEncoder().encode(JSON.stringify(data)), v ? `מינימום הזמנה ₪${v}` : 'ביטול מינימום הזמנה', s.sha);
    toast(v ? `מינימום הזמנה ₪${v} נשמר ✓` : 'בוטל מינימום ההזמנה ✓');
  } catch (e) { console.error(e); $('#ntcErr').textContent = failMsg(e); $('#ntcErr').hidden = false; }
  finally { btn.disabled = false; }
}
async function saveDeliv() {
  const v = $('#delivIn').value.trim().slice(0, 200); const btn = $('#delivSave'); btn.disabled = true;
  try {
    const s = await readSettings(); const data = { ...s.data, delivery: v };
    await putFile('settings.json', new TextEncoder().encode(JSON.stringify(data)), v ? 'פרטי חלוקה ומשלוחים' : 'הסרת פרטי החלוקה', s.sha);
    toast(v ? 'פרטי החלוקה נשמרו ✓ יופיעו ללקוחות תוך כ־2 דקות' : 'פרטי החלוקה הוסרו ✓');
  } catch (e) { console.error(e); $('#ntcErr').textContent = failMsg(e); $('#ntcErr').hidden = false; }
  finally { btn.disabled = false; }
}
function ntcPreview() { const t = $('#ntcTxt').value.trim(); $('#ntcPrev').hidden = !t; $('#ntcPrev').textContent = 'כך זה ייראה: 📢 ' + t; }
async function saveNotice(text) {
  const btn = text ? $('#ntcSave') : $('#ntcDel'); btn.disabled = true;
  try {
    const n = await readNotice();
    await putFile('notice.txt', new TextEncoder().encode(text), text ? `הודעה ללקוחות: ${text}` : 'הסרת ההודעה ללקוחות', n.sha);
    closeSheet('#ntc'); toast(text ? 'ההודעה פורסמה ✓ תופיע בקטלוג תוך כ־2 דקות' : 'ההודעה הוסרה ✓');
  } catch (e) { console.error(e); $('#ntcErr').textContent = failMsg(e); $('#ntcErr').hidden = false; }
  finally { btn.disabled = false; }
}

/* ---------- undo the last change ---------- */
let undoArmed = 0;
async function onUndo() {
  const btn = $('#undoBtn');
  try {
    const commits = await gh(`/commits?path=${encodeURIComponent(CSV_PATH)}&sha=${BRANCH}&per_page=2&t=${Date.now()}`);
    if (commits.length < 2) return toast('אין שינוי קודם לבטל');
    const last = commits[0].commit.message.split('\n')[0];
    if (Date.now() - undoArmed > 5000) { undoArmed = Date.now(); toast(`ללחוץ שוב כדי לבטל: "${last}"`); return; }
    undoArmed = 0; btn.disabled = true;
    const prev = await gh(`/contents/${encodeURIComponent(CSV_PATH)}?ref=${commits[1].sha}`);
    const old = parseCSV(b64ToText(prev.content));
    await save(() => ({ rows: old, message: `ביטול: ${last}` }));
    dirty.clear(); render(); toast('השינוי האחרון בוטל ✓');
  } catch (e) { console.error(e); toast(failMsg(e)); }
  finally { btn.disabled = false; }
}

/* ---------- Excel: export and import ---------- */
let excelLib = null;
const loadExcel = () => excelLib ||= new Promise((ok, fail) => {
  const s = document.createElement('script'); s.src = 'vendor/exceljs.min.js';
  s.onload = () => ok(window.ExcelJS); s.onerror = fail; document.head.appendChild(s);
});
const XL_HEAD = ['מק״ט', 'מחלקה', 'קטגוריה', 'שם מוצר', 'מחיר ליחידה לפני מע״מ', 'יחידות באריזה', 'מוסתר (כן/ריק)', 'תמונה', 'תגית (מבצע/חדש/אזל/ריק)', 'מחיר לפני מבצע'];
async function onExport() {
  try {
    const ExcelJS = await loadExcel();
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('מוצרים', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    ws.columns = [10, 14, 22, 44, 18, 14, 14, 26, 14, 16].map((width) => ({ width }));
    ws.addRow(XL_HEAD).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A1A6F' } }; });
    for (const r of rows) { const [d, c] = split(r[1]); ws.addRow([r[0], d, c, r[2], r[4] === '' ? '' : +r[4], +(r[5] || 1), isHidden(r) ? 'כן' : '', r[3], tagOf(r[7]), r[8] ? +r[8] : '']); }
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf])); a.download = `קטלוג פארוט יהודה ${new Date().toLocaleDateString('he-IL').replace(/\./g, '-')}.xlsx`; a.click();
    toast('הקובץ ירד ✓ משנים בו ושומרים, ואז "עדכון מאקסל"');
  } catch (e) { console.error(e); toast('ההורדה נכשלה'); }
}
let impPlan = null;
const cleanWas = (v) => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return n > 0 ? String(Math.round(n * 100) / 100) : ''; };
async function readSheet(file) {
  if (/\.csv$/i.test(file.name)) {
    const rs = parseCSV(await file.text());
    return rs.map((r) => { const [d, c] = split(r[1]); return { sku: r[0], dept: d, cat: c, name: r[2], price: r[4], pack: r[5], hidden: r[6], image: r[3], tag: r[7], ...(r[8] ? { was: r[8] } : {}) }; });
  }
  const ExcelJS = await loadExcel(); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0]; const head = ws.getRow(1).values.map((v) => String(v ?? '').trim());
  const col = (re) => head.findIndex((h) => re.test(h));
  const ix = { sku: col(/מק/), dept: col(/מחלקה/), cat: col(/קטגוריה/), name: col(/שם/), price: col(/מחיר(?!.*(לפני מבצע|קודם))/), was: col(/לפני מבצע|מחיר קודם/), pack: col(/באריזה/), hidden: col(/מוסתר/), image: col(/תמונה/), tag: col(/תגית/) };
  if (ix.name < 0 || ix.price < 0) throw new Error('missing columns');
  const out = [];
  ws.eachRow((row, n) => {
    if (n === 1) return; const v = (i) => { if (i < 0) return ''; let x = row.getCell(i).value; if (x && typeof x === 'object') x = x.result ?? x.text ?? ''; return String(x ?? '').trim(); };
    const o = {}; for (const k of Object.keys(ix)) if (ix[k] >= 0 || (k !== 'tag' && k !== 'was')) o[k] = v(ix[k]);
    if (o.name) out.push(o);
  });
  return out;
}
async function onImportFile(e) {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const items = await readSheet(file);
    const bySku = new Map(rows.map((r) => [r[0], r]));
    const changes = []; const added = []; const bad = [];
    for (const it of items) {
      const price = it.price === '' ? '' : String(Math.round(parseFloat(String(it.price).replace(/[^\d.]/g, '')) * 100) / 100);
      if (it.price !== '' && price === 'NaN') { bad.push(it.name); continue; }
      const r = it.sku && bySku.get(it.sku);
      if (r) {
        const [d0, c0] = split(r[1]);
        const nr = [r[0], (it.dept || d0) ? `${it.dept || d0} · ${it.cat || c0}` : (it.cat || c0), it.name, it.image || r[3], price, String(Math.max(1, parseInt(it.pack, 10) || 1)), /^(כן|yes|1|v|x)$/i.test(it.hidden) ? 'כן' : '', 'tag' in it ? tagOf(it.tag) : tagOf(r[7]), 'was' in it ? cleanWas(it.was) : (r[8] || '')];
        const diff = []; if (nr[2] !== r[2]) diff.push('שם'); if (nr[4] !== r[4]) diff.push(`מחיר ${r[4] ? nis(r[4]) : '—'} ← ${nr[4] ? nis(nr[4]) : 'לפי הצעה'}`);
        if (nr[5] !== (r[5] || '1')) diff.push('אריזה'); if (nr[6] !== (isHidden(r) ? 'כן' : '')) diff.push(nr[6] ? 'הוסתר' : 'מוצג'); if (nr[1] !== r[1]) diff.push('קטגוריה'); if (nr[3] !== r[3]) diff.push('תמונה'); if (nr[7] !== tagOf(r[7])) diff.push(nr[7] ? 'תגית ' + nr[7] : 'בלי תגית'); if (nr[8] !== (r[8] || '')) diff.push('מחיר לפני מבצע');
        if (diff.length) changes.push({ sku: r[0], row: nr, name: it.name, diff });
      } else {
        if (!it.cat) { bad.push(it.name + ' (חסרה קטגוריה)'); continue; }
        added.push({ sku: it.sku, row: [it.sku, it.dept ? `${it.dept} · ${it.cat}` : it.cat, it.name, it.image, price, String(Math.max(1, parseInt(it.pack, 10) || 1)), /^(כן|yes|1|v|x)$/i.test(it.hidden) ? 'כן' : '', tagOf(it.tag), cleanWas(it.was)] });
      }
    }
    impPlan = { changes, added };
    $('#impBody').innerHTML = (!changes.length && !added.length) ? 'אין שינויים בקובץ לעומת הקטלוג.' :
      `<b>${changes.length}</b> מוצרים ישתנו, <b>${added.length}</b> מוצרים חדשים יתווספו.<br>` +
      changes.slice(0, 12).map((c) => `• ${esc(c.name)}: ${esc(c.diff.join(', '))}`).join('<br>') + (changes.length > 12 ? `<br>ועוד ${changes.length - 12}...` : '') +
      (added.length ? '<br><br><b>חדשים:</b><br>' + added.slice(0, 8).map((a) => '• ' + esc(a.row[2])).join('<br>') : '') +
      (bad.length ? `<br><br><span class="danger">שורות שלא נקלטו (${bad.length}): ${esc(bad.slice(0, 5).join(', '))}</span>` : '') +
      '<br><br><small>מוצרים שלא מופיעים בקובץ נשארים בקטלוג כמו שהם.</small>';
    $('#impSave').hidden = !changes.length && !added.length; $('#impErr').hidden = true;
    $('#imp').hidden = false; document.body.classList.add('no-scroll');
  } catch (err) { console.error(err); toast('לא הצלחתי לקרוא את הקובץ. צריך את הקובץ שירד מ"הורדה לאקסל"'); }
}
async function onImportSave() {
  if (!impPlan) return; const btn = $('#impSave'); btn.disabled = true; btn.textContent = 'מעדכן...';
  try {
    const { changes, added } = impPlan;
    await save((rs) => {
      for (const c of changes) { const i = rs.findIndex((r) => r[0] === c.sku); if (i >= 0) rs[i] = c.row; }
      for (const a of added) {
        const row = [...a.row]; if (!row[0] || rs.some((r) => r[0] === row[0])) row[0] = nextSku(rs, split(row[1])[0]);
        let at = -1; rs.forEach((r, k) => { if (r[1] === row[1]) at = k; }); rs.splice(at >= 0 ? at + 1 : rs.length, 0, row);
      }
      return { rows: rs, message: `עדכון מאקסל: ${changes.length} שינויים, ${added.length} חדשים` };
    });
    closeSheet('#imp'); dirty.clear(); render(); toast('הקטלוג עודכן מהאקסל ✓ יופיע תוך כ־2 דקות');
  } catch (e) { console.error(e); $('#impErr').textContent = failMsg(e); $('#impErr').hidden = false; }
  finally { btn.disabled = false; btn.textContent = 'אישור ועדכון הקטלוג'; }
}
function closeSheet(id) { $(id).hidden = true; document.body.classList.remove('no-scroll'); }

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 4500);
}

/* ---------- username + password ----------
   login.json holds the access key encrypted (PBKDF2 + AES-GCM) with the username and password.
   The file is public, so the password must not be guessable. */
const KDF_ITER = 1000000;
async function loginKey(user, pass, salt, iter) {
  const raw = new TextEncoder().encode(JSON.stringify([user.trim().toLowerCase().normalize('NFC'), pass.trim().normalize('NFC')]));
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function sealKey(user, pass, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await loginKey(user, pass, salt, KDF_ITER), new TextEncoder().encode(secret));
  return { v: 1, iter: KDF_ITER, salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(data)) };
}
async function openKey(user, pass, box) {
  const key = await loginKey(user, pass, unb64(box.salt), box.iter);
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data))); }
  catch { return ''; }
}
// the live site first; right after a change it can lag ~2 minutes, so then GitHub itself
const boxFromSite = async () => { const r = await fetch('login.json?t=' + Date.now(), { cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw new Error('login ' + r.status); return r.json(); };
const boxFromRepo = async () => { const r = await fetch(`${API}/contents/login.json?ref=${BRANCH}&t=${Date.now()}`); if (r.status === 404) return null; if (!r.ok) throw new Error('login ' + r.status); return JSON.parse(b64ToText((await r.json()).content)); };
async function onUserLogin(e) {
  e.preventDefault();
  const err = $('#loginErr'); const btn = $('#userBtn'); err.hidden = true; btn.disabled = true; btn.textContent = 'רק רגע...';
  const say = (t) => { err.textContent = t; err.hidden = false; };
  try {
    const u = $('#userIn').value; const p = $('#passIn').value;
    let box = await boxFromSite(); let found = box ? await openKey(u, p, box) : '';
    if (!found) { const fresh = await boxFromRepo().catch((x) => { if (!box) throw x; return null; }); if (fresh && (!box || fresh.data !== box.data)) { box = fresh; found = await openKey(u, p, box); } }
    if (!box) say('עוד לא הוגדרו שם משתמש וסיסמה.');
    else if (!found) say('שם המשתמש או הסיסמה לא נכונים.');
    else { token = found; localStorage.setItem('py_admin_key', token); $('#passIn').value = ''; await start(); }
  } catch (x) { console.error(x); say('אין חיבור. נסו שוב.'); }
  finally { btn.disabled = false; btn.textContent = 'כניסה'; }
}
function genPass() {
  const pick = (s) => { const lim = 256 - (256 % s.length); let n; do { n = crypto.getRandomValues(new Uint8Array(1))[0]; } while (n >= lim); return s[n % s.length]; };
  const syl = () => pick('bdfgkmnprstvz') + pick('aeiou');
  return `${syl()}${syl()}-${syl()}${syl()}-${pick('23456789')}${pick('23456789')}${pick('23456789')}${pick('23456789')}`;
}
function openUser() { $('#usrErr').hidden = true; $('#uSend').hidden = true; $('#uPass').value = genPass(); $('#usr').hidden = false; document.body.classList.add('no-scroll'); }
async function saveUser() {
  const u = $('#uName').value.trim(); const p = $('#uPass').value.trim(); const btn = $('#uSave'); const err = $('#usrErr'); err.hidden = true;
  const bad = !u ? 'חסר שם משתמש' : p.length < 10 || !/\d/.test(p) || !/\p{L}/u.test(p) ? 'הסיסמה צריכה לפחות 10 תווים, עם אותיות ומספרים' : '';
  if (bad) { err.textContent = bad; err.hidden = false; return; }
  btn.disabled = true; btn.textContent = 'שומר...';
  try {
    const box = await sealKey(u, p, token); let sha;
    try { sha = (await gh(`/contents/login.json?ref=${BRANCH}&t=${Date.now()}`)).sha; } catch (e) { if (e.status !== 404) throw e; }
    await putFile('login.json', new TextEncoder().encode(JSON.stringify(box)), 'עדכון פרטי הכניסה לניהול', sha);
    const msg = `כניסה לניהול הקטלוג:\n${location.origin + location.pathname}\n\nשם משתמש: ${u}\nסיסמה: ${p}\n\nנכנסים פעם אחת והמכשיר זוכר. לא להעביר הלאה.`;
    $('#uSend').href = 'https://wa.me/972504858559?text=' + encodeURIComponent(msg); $('#uSend').hidden = false;
    toast('נשמר ✓ אפשר להיכנס עם שם המשתמש והסיסמה');
  } catch (e) { console.error(e); err.textContent = failMsg(e); err.hidden = false; }
  finally { btn.disabled = false; btn.textContent = 'שמירה'; }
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
    if (token) { const m = $('#loginErr'); m.textContent = e.status === 401 || e.status === 403 || e.status === 404 ? 'הגישה למערכת פגה. צריך לחדש את המפתח.' : 'אין חיבור. נסו שוב.'; m.hidden = false; }
  }
}

$('#userForm').addEventListener('submit', onUserLogin);
$('#passShow').addEventListener('change', (e) => { $('#passIn').type = e.target.checked ? 'text' : 'password'; });
$('#userSetBtn').addEventListener('click', openUser);
$('#usrClose').addEventListener('click', () => closeSheet('#usr'));
$('#uGen').addEventListener('click', () => { $('#uPass').value = genPass(); $('#uSend').hidden = true; });
$('#uSave').addEventListener('click', saveUser);
['#uName', '#uPass'].forEach((id) => $(id).addEventListener('input', () => { $('#uSend').hidden = true; }));
$('#loginBtn').addEventListener('click', async () => {
  token = $('#tokenIn').value.trim(); if (!token) return;
  localStorage.setItem('py_admin_key', token); $('#tokenIn').value = ''; await start();
  // first setup: no username yet, so offer to choose one right away
  if (!$('#app').hidden && await boxFromRepo().then((b) => !b, () => false)) openUser();
});
$('#logout').addEventListener('click', () => { localStorage.removeItem('py_admin_key'); token = ''; location.reload(); });
$('#depts').addEventListener('click', (e) => { const b = e.target.closest('[data-dept]'); if (b) { activeDept = b.dataset.dept; activeCat = 'הכל'; filter = ''; render(); } });
$('#cats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { activeCat = b.dataset.cat; filter = ''; render(); } });
$('#flt').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = filter === b.dataset.f ? '' : b.dataset.f; render(); } });
$('#q').addEventListener('input', (e) => { query = e.target.value; render(); });
$('#list').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openEdit(b.dataset.open); });
$('#list').addEventListener('input', onTableInput);
$('#list').addEventListener('change', onTableInput);
$('#list').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.k) { e.preventDefault(); onDirtySave(); } });
$('#dirtySave').addEventListener('click', onDirtySave);
$('#dirtyCancel').addEventListener('click', () => { dirty.clear(); render(); });
$('#undoBtn').addEventListener('click', onUndo);
$('#shareBtn').addEventListener('click', openShare);
$('#noticeBtn').addEventListener('click', openNotice);
$('#minSave').addEventListener('click', saveMin);
$('#delivSave').addEventListener('click', saveDeliv);
$('#qrBtn').addEventListener('click', () => { $('#qr').hidden = false; });
$('#qrClose').addEventListener('click', () => { $('#qr').hidden = true; });
$('#ntcClose').addEventListener('click', () => closeSheet('#ntc'));
$('#ntcTxt').addEventListener('input', ntcPreview);
$('#ntcSave').addEventListener('click', () => { const t = $('#ntcTxt').value.trim(); if (!t) { $('#ntcErr').textContent = 'כתבו הודעה, או לחצו "הסרת ההודעה"'; $('#ntcErr').hidden = false; return; } saveNotice(t); });
$('#ntcDel').addEventListener('click', () => saveNotice(''));
$('#shareOpts').addEventListener('click', onShareOpt);
$('#shareClose').addEventListener('click', () => closeSheet('#share'));
$('#xlOut').addEventListener('click', onExport);
$('#xlIn').addEventListener('change', onImportFile);
$('#impSave').addEventListener('click', onImportSave);
$('#impClose').addEventListener('click', () => closeSheet('#imp'));
/* supplier list: every product tagged אזל, with a quantity to fill, sent as text (no number: Yehuda picks the supplier) */
$('#suppBtn').addEventListener('click', () => {
  const outs = rows.filter((r) => tagOf(r[7]) === 'אזל');
  $('#suppList').innerHTML = outs.length ? outs.map((r) => `<div class="supprow" data-sku="${esc(r[0])}"><span><b>${esc(r[2])}</b><small>מק״ט ${esc(r[0])}</small></span><input type="number" min="0" inputmode="numeric" placeholder="כמות" aria-label="כמות"></div>`).join('')
    : '<p class="empty">אין כרגע מוצרים שמסומנים "אזל" 👍</p>';
  $('#suppSend').disabled = !outs.length; $('#supp').hidden = false; document.body.classList.add('no-scroll');
});
$('#suppClose').addEventListener('click', () => closeSheet('#supp'));
$('#suppSend').addEventListener('click', () => {
  const ls = [...document.querySelectorAll('#suppList .supprow')].map((d) => { const q = d.querySelector('input').value.trim(); return `• ${d.querySelector('b').textContent} (מק"ט ${d.dataset.sku})${q ? ' × ' + q : ''}`; });
  window.open('https://wa.me/?text=' + encodeURIComponent('שלום, אני צריך להזמין:\n' + ls.join('\n') + '\nתודה!'), '_blank');
});
$('#moreTools').addEventListener('click', () => { const m = $('#amore'); m.hidden = !m.hidden; $('#moreTools').setAttribute('aria-expanded', String(!m.hidden)); });
$('#helpBtn').addEventListener('click', () => { $('#help').hidden = false; document.body.classList.add('no-scroll'); });
$('#helpClose').addEventListener('click', () => closeSheet('#help'));
matchMedia('(min-width: 900px)').addEventListener('change', () => rows.length && render());
// drag a photo from the computer onto a product row, or into the edit window
let dragN = 0;
document.addEventListener('dragenter', (e) => { if ([...e.dataTransfer.types].includes('Files')) { dragN++; if ($('#edit').hidden) $('#dropHint').hidden = false; } });
document.addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; $('#dropHint').hidden = true; } });
document.addEventListener('dragover', (e) => { e.preventDefault(); document.querySelectorAll('.tr.drop').forEach((x) => x.classList.remove('drop')); const tr = e.target.closest && e.target.closest('[data-row]'); if (tr) tr.classList.add('drop'); });
document.addEventListener('drop', (e) => {
  e.preventDefault(); dragN = 0; $('#dropHint').hidden = true; document.querySelectorAll('.tr.drop').forEach((x) => x.classList.remove('drop'));
  const f = imgFile(e.dataTransfer); if (!f) return;
  if (!$('#edit').hidden) return useEditPhoto(f);
  const tr = e.target.closest && e.target.closest('[data-row]');
  if (tr) setRowPhoto(tr.dataset.row, f); else newProductWithPhoto(f);
});
document.addEventListener('paste', (e) => { if ($('#edit').hidden) return; const f = [...(e.clipboardData?.items || [])].map((i) => i.getAsFile && i.getAsFile()).find((x) => x && x.type.startsWith('image/')); if (f) { e.preventDefault(); useEditPhoto(f); } });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('#qr').hidden = true; ['#edit', '#bulk', '#imp', '#help', '#share', '#ntc', '#usr'].forEach((id) => { if (!$(id).hidden) closeSheet(id); }); }
  if (e.key === 'Enter' && !$('#edit').hidden && e.target.tagName === 'INPUT' && e.target.type !== 'file') { e.preventDefault(); onSave(); }
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); }
});
window.addEventListener('beforeunload', (e) => { if (dirty.size) { e.preventDefault(); e.returnValue = ''; } });
$('#addBtn').addEventListener('click', () => openEdit(null));
$('#editClose').addEventListener('click', closeEdit);
$('#eDept').addEventListener('input', fillCats);
$('#eCam').addEventListener('change', onPhoto);
$('#eGal').addEventListener('change', onPhoto);
$('#saveBtn').addEventListener('click', onSave);
$('#delBtn').addEventListener('click', onDelete);
$('#shareProdBtn').addEventListener('click', onShareProduct);
$('#dupBtn').addEventListener('click', onDuplicate);
$('#bulkBtn').addEventListener('click', openBulk);
$('#bulkClose').addEventListener('click', closeBulk);
$('#bulkSave').addEventListener('click', onBulkSave);
['#bScope', '#bPct', '#bRound'].forEach((s) => $(s).addEventListener('input', bulkPreview));
$('#bScope').addEventListener('change', bulkPreview);

if (token) start(); else $('#login').hidden = false;
