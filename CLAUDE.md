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

## How to talk with the owner
- Reports in Hebrew, zero technical language, always say exactly what to click to see the change.
- Repo: github.com/Eddiapple/parrot-yhuda (public: GitHub Pages is free only for public repos).
- Site: https://eddiapple.github.io/parrot-yhuda/ (every push to `main` goes live within about a minute).

## Testing
Local: `python -m http.server 8765` in this folder → http://127.0.0.1:8765. Check the full flow at phone size:
add → cart → details → "שליחת ההזמנה בווטסאפ" → the Excel opens correctly (RTL, images, totals).
