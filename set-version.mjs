// Vor jedem Livegang ausführen: node set-version.mjs 1.12.0
// Setzt die Version in app.js und zählt die Dateiversion in allen Dateien um eins hoch.
// Nach einem Merge mit Konflikten in den Versionszeilen einfach noch einmal ausführen.
import { readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || '')) throw new Error('Aufruf: node set-version.mjs 1.12.0');
const FILES = ['index.html', 'app.js', 'demo-api.js', 'goal.js', 'recap.js', 'challenges.js', 'onboarding.js', 'install.js', 'tour.js', 'styles.css', 'sw.js'];
const text = Object.fromEntries(FILES.map((f) => [f, readFileSync(f, 'utf8')]));
const next = Math.max(...FILES.flatMap((f) => [...text[f].matchAll(/\?v=(\d+)|const V = (\d+)/g)].map((m) => Number(m[1] || m[2])))) + 1;
for (const f of FILES) {
  let t = text[f]
    .replace(/(from '\.\/[\w-]+\.js)(\?v=\d+)?'/g, `$1?v=${next}'`)
    .replace(/((?:href|src)="[\w/-]+\.(?:js|css|woff2))(\?v=\d+)?"/g, `$1?v=${next}"`)
    .replace(/(url\(fonts\/[\w-]+\.woff2)(\?v=\d+)?\)/g, `$1?v=${next})`)
    .replace(/const V = \d+;/, `const V = ${next};`);
  if (f === 'app.js') t = t.replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`);
  writeFileSync(f, t);
}
console.log(`Version ${version}, Dateien v=${next}`);
