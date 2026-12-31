# Parrot Yhuda (פארוט יהודה): wholesale digital catalog. Working rules

## What it is
A digital catalog that Parrot Yhuda (a wholesaler) shows to the stores he sells to. A store picks products and quantities,
fills in its details, and the order reaches Parrot Yhuda on WhatsApp (050-4858559 → `972504858559`) as an **Excel file**
(product name, picture, units, unit price, line total, subtotal, VAT, total incl. VAT). There's also a text-message fallback.

## Principles (owner: "don't overcomplicate")
- **Free:** a static site on GitHub Pages. No server, no database, no paid service, no build step.
- **Mobile first:** most customers order from a phone. Every change is checked at 390px width first.
- **Simple to update:** products live in `products.csv` (opens in Excel). Pictures go in `img/products/`.
- Speed: no frameworks. The Excel library (`vendor/exceljs.min.js`) loads only when the cart opens.
- Prices in the catalog are **before VAT** (wholesale convention). VAT rate = `CONFIG.vat` in `app.js` (18%).

## Files
- `index.html`, `style.css`, `app.js`: the whole site. `CONFIG` at the top of `app.js` holds the phone, VAT and name.
- `products.csv`: columns `מקט, קטגוריה, שם מוצר, תמונה, מחיר ליחידה, יחידות באריזה`.
  "יחידות באריזה" = how many units the +/− buttons add (ordering in whole packs). Image = file name in `img/products/` or a full URL.
- `img/`: logo + icons, cut from `img/logo-original.jpg`.

## Management screen (owner only): admin.html
- https://eddiapple.github.io/parrot-yhuda/admin.html is not linked from the catalog and is noindex. Editing, adding (with a camera or gallery photo, resized to JPEG ≤700px),
  hiding (column `מוסתר` = כן) and deleting products.
- No server: each save writes `products.csv` (and the photo into `img/products/`) through the GitHub contents API with the owner's
  **fine-grained personal access token** (only this repo, Contents: read and write), kept in that device's localStorage. The edit is always applied to the
  freshest CSV (sha check plus one retry on 409), so two devices never overwrite each other. Every change is a commit, so it can always be undone from git history.
- The catalog loads `products.csv?t=<minute>` so changes appear about 1–2 min after Pages rebuilds.

## Desktop management (2026-12-17, owner: "must be very easy for Yehuda on his desktop")
- Login link: admin.html#key=TOKEN stores the key once and strips it from the address bar.
- Desktop (≥900px) = table with inline name/price/pack/shown edits → one "שמירת השינויים" (one commit). Mobile keeps the tap-to-edit list.
- Drag a photo onto a row (or Ctrl+V / drag into the edit window). "מה דורש טיפול" filters: no price / hidden / no photo.
- Excel: export xlsx (ExcelJS) and import xlsx/csv with a diff preview; rows missing from the file are never deleted.
- Undo: restores products.csv from the previous commit that touched it. Help sheet "? איך עושים". Esc closes; Enter saves; / = search.
- Tested only against a mocked GitHub API until the real key exists.

## Order flow (2026-12-17, owner: "they press send and it reaches Yehuda")
- WhatsApp can't let a website attach a file AND pick the contact. So "שליחת ההזמנה ל-Parrot Yhuda" opens wa.me straight
  to Yehuda's chat with the order text + a link `order.html#o=<base64url JSON>` (the order travels in the link, no server).
  Yehuda insists on getting the Excel FILE (owner 2026-12-31). wa.me cannot attach files, so after send the ready screen has 2 steps: 1 press send in WhatsApp (text+link, goes straight to Yehuda), 2 main green button "📎 שליחת קובץ האקסל ליהודה" (Web Share of the xlsx; the customer picks Yehuda; on a PC it downloads for 📎). After sharing, "סיימתי" becomes the main button. The link in the text ends with &x=1: opening it on order.html downloads the Excel by itself (once per order, py_xl_<id>), so Yehuda gets the file in one tap even if step 2 is skipped. If the file is not ready yet when tapped, after 3 s the button asks for one more tap (share needs a fresh tap).
- order.html (Yehuda): order with photos/totals, ⬇ Excel, ✓ one-tap WhatsApp confirmation to the customer, call, print.
- order.html also: tap a line = picked ✓, "חסר" = out of stock (saved per order on that device); "✓ קיבלנו" lists missing items, "🚚 יצאה" = shipped message.
- Catalog: "💬 לשאול אותנו" (toolbar), "💬 שאלה על המוצר" (photo window), "לבקש מחיר" on price-on-request items; all open Yehuda's chat pre-filled.
- notice.txt = one-line notice shown at the top of the catalog (admin "📢 הודעה ללקוחות"; customers can dismiss until it changes).
- order.html with no link = "ההזמנות שלי": every opened order is kept on that device (localStorage py_orders, keyed by the link) with status חדשה / אושרה / יצאה, picked and missing counts.
- order.html#customers = "הלקוחות שלי", built from saved orders (grouped by phone): orders, total, last order; >30 days = red + "🔔 תזכורת" WhatsApp with ?c=hot link.
- settings.json {minOrder}: minimum order before VAT (0 = none). Cart shows a progress bar and blocks sending below it. Set in admin "📢 הודעה ומינימום הזמנה".
- Catalog footer: WhatsApp, call, 💾 save contact (vCard), 📤 share catalog, ⬇ price list xlsx (one sheet per department). Admin "📱 QR לקטלוג" = full-screen img/qr.png for store visits.
- excel.js = shared Excel builder + encodeOrder/decodeOrder (used by app.js and order.js). onSend must stay synchronous.

## Selling tools (2026-12-17)
- products.csv column 8 `תגית` = מבצע / חדש (empty = none). Catalog shows a red/blue tag + a "⭐ מבצעים וחדשים" chip (link `?c=hot`).
- Department links `?d=דייג` / `?d=חיות מחמד`; the customer's phone remembers the department (`py_dept`).
- Admin "📤 שליחת הקטלוג ללקוחות": whole catalog / per department / ready WhatsApp sales message listing tagged products with prices.
- Admin: duplicate product, drop a photo on empty space = new product, SKU = next free number in the same department.

## Simplifiers (2026-12-16)
- Repeat order: the last sent order is kept on the customer's phone (`py_last_order`) → "↻ הזמנה חוזרת" when the cart is empty.
- Compact list view (toggle, remembered) for fast ordering. Product link `?p=SKU` opens the right tab and highlights the product;
  the admin's "שליחת המוצר ללקוח" shares it.
- Installable app + offline: `sw.js` (network-first for html/js/css/csv, cache-first for images/fonts). **Bump `CACHE` in sw.js** if caching rules change.
- Admin bulk price update by % (category / department / all) with rounding and a preview, in one commit.

## Ten small helpers (2026-12-18)
- Tag `אזל` (admin edit sheet, "אזל מהמלאי"): card greyed + "אזל זמנית", add button -> "💬 לשאול מתי יחזור" (wa.me with name+SKU); cannot be added; if already in a saved cart it is flagged and blocks sending until removed. Excel import/export keep it. Sales messages never list it.
- Personal store link `?s=<biz>&p=<phone>` (button "🔗 קישור אישי" in order.html#customers): read once, prefills py_customer only if empty, URL cleaned. (`?p=SKU` product link still works: only 9+ digit values count as phone.)
- order.html "ההזמנות שלי": today/week(Sun start)/month tiles (before VAT) + "🏆 הכי מוזמנים" top 10. py_orders now keeps `sub` and `items [[sku,name,qty]]` (only for orders opened from now on).
- `print.html?d=<dept>` clean A4 catalog (hidden excluded, prints after images load); linked from the catalog footer and the admin send-catalog sheet.
- Single order: "📦 העברה למחסן/נהג" (wa.me without a number, picking list, no prices) and "💬 הודעה מהירה" (4 ready texts to the customer, with order id).
- Catalog chip "🔁 המוצרים שלי" from localStorage `py_mine` (SKUs added on every send; seeded from py_last_order).
- settings.json `delivery` (free text): admin "📢 הודעה ומינימום הזמנה" -> "🚚 חלוקה ומשלוחים"; shown in catalog footer and under the cart totals. saveMin/saveDeliv both keep the other keys.
- Admin bulk % update already existed; button renamed "💲 עדכון מחירים באחוזים". sw.js CACHE = py-v19 (print.html, guide.html precached).

## Eight more helpers (2026-12-18)
- products.csv column 9 `מחיר קודם` (optional, last; old 7/8-column CSVs still work). Catalog shows it struck through when > price. Admin: edit sheet + desktop table "מחיר לפני מבצע", Excel export/import keep it.
- order.html single order: "💰 שולם / לא שולם" (py_orders `paid`), "✏️ עדכון כמויות" (py_orders `edits {sku:qty}`; totals, record and Excel use them; 0 = removed) + "שליחת ההזמנה המעודכנת ללקוח" wa.me.
- "ההזמנות שלי": paid mark per order. "הלקוחות שלי": "יתרה פתוחה", "💬 תזכורת תשלום", "📝 הערה" (localStorage `py_cnotes`, keyed by intl phone, also shown on the single order).
- Backup (⬇ גיבוי / ⬆ שחזור) on both lists: JSON of py_orders + py_pick_* + notes, Web Share when available, restore only merges; `py_last_backup` drives the "לא גיבית 30 יום" nag. Stays on the device, never in the repo.
- Catalog: "⚡ הזמנה לפי מק״ט" (toolbar, opens the cart sheet quick-add), `py_history` (last sent orders, "🔁 להזמין שוב" via shared `reorderFrom`, also used by #reorderBtn).
- "+ קרטון" not built: +/− and the add button already move by the pack size.

## Product photos (2026-12-17)
- All photos are cropped tight around the product (square, white padding). Pet photos (tiny in the source PDF) were
  AI-upscaled ×4 with Real-ESRGAN x4plus, max 640px webp; fishing photos use the largest copy found in the source PDF, no AI
  (AI smooths net textures). Every photo was reviewed by eye. Weak photos still to retake are listed in `הודעה ליהודה.txt` (not in git).

- 2026-12-17: ~150 products got ChatGPT-cleaned white-background photos (only background and quality changed, each checked against
  the original; text/parts/count fixes requested when needed). Work files in `_gpt/` (not in git). Rejected or skipped ones are on the retake list.

## How to talk with the owner
- Reports in Hebrew, zero technical language, always say exactly what to click to see the change.
- Repo: github.com/Eddiapple/parrot-yhuda (public: GitHub Pages is free only for public repos).
- Site: https://eddiapple.github.io/parrot-yhuda/ (every push to `main` goes live within about a minute).

## Testing
Local: `python -m http.server 8765` in this folder → http://127.0.0.1:8765. Check the full flow at phone size:
add → cart → details → "שליחת ההזמנה בווטסאפ" → the Excel opens correctly (RTL, images, totals).

## Simplicity round (2026-12-18, rule: "לא לסבך, רק להקל": regroup, no feature removed)
- Catalog: toolbar = "💬 לשאול אותנו" + view switch + "⋯ עוד" (⚡ הזמנה לפי מק״ט, 📲 התקנה); footer = WhatsApp + call, the rest under "עוד" (details). First visit only: 3-step strip `#howto` (localStorage `py_howto`).
- order.html single order: bottom bar = ✓ קיבלנו / 🚚 יצאה + 📞 חיוג + "⋯ עוד"; edit quantities, warehouse, Excel, print, quick messages live in `<details id=oMoreBox>`. Lists: backup/restore under "⋯ עוד" (opens by itself when the 30-day nag shows), "📖 מדריך" link; customers: catalog/reminder + call + "⋯" (note, personal link).
- admin: 3 main buttons (+ מוצר חדש, שליחת קטלוג, הזמנות) + "⋯ עוד" panel (`#amore`) + "? איך עושים"; "מה לטפל עכשיו" card (chips with counts: בלי מחיר, בלי תמונה, אזל מהמלאי = new filter `soldout`, מוסתרים, מבצע/חדש).
- guide.html: one-page Hebrew guide with screenshots in img/guide/*.jpg (mock data, no key). Linked from the admin help sheet and the order list.
- Tests that click moved buttons (admin tools, #qaOpen, #oExcel...) must open the "more" panel first.

## Five more helpers (2026-12-18, sw.js CACHE = py-v20)
- order.html single order, "⋯ עוד פעולות": "🧾 תעודת משלוח" (checkbox = with prices). Builds `<section id=dnote>` on body on click, `body.dn-print` shows only it in @media print (A4), then window.print(). Uses edited quantities, skips zeros.
- Phone order: order.html#customers > row "⋯" > "☎️ הזמנה טלפונית" = catalog `?po=1&s=&p=&n=`. app.js `PO` (sessionStorage `py_po`, this tab only) remaps py_cart/py_customer/py_mine/py_last_order/py_history to `py_po_*` keys (in `load`/`save` via `rk`), purple banner `#poBanner` with ✕ (clears po keys). Send = `sendPhoneOrder`: wa.me to the CUSTOMER + writes the record straight into `py_orders` (same shape order.js writes; no minimum). Never enters without that link.
- Admin "⋯ עוד" > "📋 מה להזמין מהספק": sheet `#supp` listing tag אזל products with quantity inputs, wa.me without a number.
- order.html list "⋯ עוד: גיבוי" > month select (default last month) + "📊 דוח חודשי לרואה חשבון": xlsx via loadExcel (order, date, store, phone, before VAT, VAT, total, paid + totals row); Web Share when possible, else download.
- Catalog search (`norm`/`stem`/`SYN_GROUPS`/`matches` in app.js): strips niqqud/punctuation, unifies final letters, strips leading ה/ו/ל/ב/ש (>3 letters) and trailing ים/ות/ה, every word must prefix-match a product word or a synonym; SKU still matches; no result = "לא מצאנו — 💬 לשאול את יהודה" (wa.me with the query). Add synonyms in `SYN_GROUPS`.

## Catalog header rule
Only `.find` (search + category chips + ↑) is sticky, about 93px. Logo, 3-step strip, notice and departments (`#head`, `.top.flow`) scroll away. Don't add anything to `.find`: the owner complained that a tall sticky header left room for barely 2 products.

## Admin login (username + password)
- `login.json` = the GitHub key encrypted with username+password (PBKDF2 1M + AES-GCM, in the browser). Set in admin "⋯ עוד" → "🔑 שם משתמש וסיסמה". Never commit a plain key or password.
- The file is public and stays in git history, so weak passwords can be guessed offline and changing the password does NOT revoke access. To revoke: delete the key on GitHub, create a new one, log in with it ("הגדרה ראשונה עם מפתח") and save the username/password again.
