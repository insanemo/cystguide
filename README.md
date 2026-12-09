# Pancreatic Cyst Guide (v0.2, 2026-12-09)

Offline Progressive Web App. Static files only: no server code, no analytics, no network calls at runtime.
Data entered stays in the browser's localStorage on the device.

## Files
- `index.html`, `styles.css`, `app.js`: the interface
- `rules.js`: the guideline rule engine (each rule cites its guideline section)
- `sw.js`, `manifest.webmanifest`, `icons/`: offline support and "Add to Home Screen"
- `tests/`: Node script that runs sample cases through the rules

## Installing on phones
Host the folder on any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages, or a hospital web server).
- iPhone: open the URL in Safari, Share, "Add to Home Screen".
- Android: open in Chrome, menu, "Install app".
After the first visit it works with no connection. The host only serves the files; it never receives case data.

## Known limits
See the About dialog in the app and the notes marked "verify", "app choice" and "not addressed".
