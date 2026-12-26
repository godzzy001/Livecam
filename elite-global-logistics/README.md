# Elite Global Logistics

Single-file marketing + operations site for a fictional freight forwarder:
home/rate estimator, services, shipment tracking, payment portal, and an
admin console. Built with plain HTML, Tailwind (CDN), Font Awesome and vanilla
JS — no build toolchain required.

## Run

```powershell
node serve.mjs
# → http://127.0.0.1:4173
```

Open the site through the server rather than double-clicking `index.html`:
Chromium wipes `localStorage`/`sessionStorage` on `file://` origins, so admin
records (products, waybills, payment methods) would not survive a reload.

Production build (optional, copies to `dist/`):

```powershell
npx.cmd vite build elite-global-logistics
```

## Admin console

The admin console is a **separate, unlinked page** — it is not part of the
public site (no buttons, tabs or links anywhere in the nav, header, footer or
views, and none of its code loads on the homepage). Reach it only by typing
the route in your browser:

```
http://127.0.0.1:4173/admin        (server rewrites /admin → admin.html)
http://127.0.0.1:4173/admin.html
```

On a static host, deploy `admin.html` and link `/admin` to it (many hosts do
this automatically, e.g. Netlify/Cloudflare Pages `admin.html` → `/admin`).

| | |
| --- | --- |
| Password | `admin123` by default (demo-only, client-side gate — never real security). Replaces itself once you **create your own** |
| Create password | Sign-in card → *Create password*: new password + confirm (≥ 6 chars) + optional recovery question/answer. Stored as a SHA-256 hash in `localStorage` (`egl_admin_pass_hash`) and signs you in immediately |
| Forgot password | Sign-in card → *Forgot password?*: if a recovery answer was saved, answer it and set a new password; otherwise you can reset back to the demo default `admin123` |
| 1. Register product | Name, category, pieces, weight, dimensions, value, shipper/consignee, route, service level, handling notes |
| 2. Generate tracking code | Pick a registered product + destination country → issues an `EGL-XXXXXX-XX` waybill that is **immediately trackable** on the public Track page (appears as a clickable chip too) |
| 3. Upload payment method | Name, type, account/wallet details, instructions, optional logo (≤ 300 KB) → appears as a live, selectable tab on the customer Payment page with a confirm-payment form |

Data persists in browser `localStorage` under the `egl_*` keys (`egl_admin_pass_hash`,
`egl_admin_recovery_q`, `egl_admin_recovery_hash` for the gate). Everything is
demo/mock: no backend, no real payments, no real shipments.

## Translator

The top utility bar has a language picker (globe icon, 112 languages) powered
by Google Translate's free widget — no API key. The selection persists in
`localStorage` (`egl_lang`). Requires internet; not for legal/billing text.

## Layout

```
index.html       public site source (home/services/track/payment + translator)
admin.html       standalone admin console (unlinked, /admin route)
serve.mjs        zero-dependency static server (serves /admin → admin.html)
vite.config.mjs  multi-page build config
dist/            vite production build output (index.html + admin.html)
```
