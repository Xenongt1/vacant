// npm run qr -- https://your-public-url   writes posters.html, one A5 door sign per room
import QRCode from 'qrcode';
import { readFileSync, writeFileSync } from 'node:fs';
import { readCsv, roomToken } from '../server.js';

const base = process.argv[2]?.replace(/\/$/, '');
if (!/^https?:\/\//.test(base ?? '')) {
  console.error('Usage: npm run qr -- https://your-public-url');
  process.exit(1);
}
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const logo = readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8').replace('<svg', '<svg class="logo"');
const pages = [];
for (const r of readCsv('rooms.csv')) {
  const svg = await QRCode.toString(`${base}/r/${r.id}?t=${roomToken(r.id)}`, { type: 'svg', margin: 2 });
  pages.push(`<section><div class="brand">${logo}Vacant</div><h1>${esc(r.name)}</h1><p>${esc(r.building) || '&nbsp;'}</p><div class="code">${svg}</div><h2>Scan when you arrive<br>and when you leave</h2></section>`);
}
writeFileSync('posters.html', `<!doctype html><meta charset="utf-8"><title>Door signs</title><style>
@page{size:A5;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:"Instrument Sans",system-ui;margin:0;color:#fff}
section{width:148mm;height:209mm;margin:0 auto;padding:12mm;break-after:page;text-align:center;background:#14255c}
.brand{display:flex;gap:8px;align-items:center;justify-content:center;font-size:20px;font-weight:600}.logo{width:28px}
h1{font-size:34px;line-height:38px;font-weight:500;margin:8mm 0 4px}p{margin:0 0 6mm;font-size:18px}h2{font-size:22px;font-weight:500;color:#ffc845;margin:8mm 0 0}
.code{background:#fff;border-radius:12px;width:90mm;margin:auto;padding:4mm}.code svg{display:block;width:100%}</style>${pages.join('')}`);
console.log(`posters.html: ${pages.length} signs`);
process.exit(0);
