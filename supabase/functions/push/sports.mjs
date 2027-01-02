// Vor dem Veröffentlichen der Function: node supabase/functions/push/sports.mjs
// Schreibt sports.js mit dem, was die Texte brauchen (Name der Sportart), aus der Sportliste der App.
import { writeFileSync } from 'node:fs';
import { SPORTS } from '../../../sports.js';

const rows = SPORTS.map(({ id, label, noTime }) => `  ${JSON.stringify({ id, label, noTime })},`).join('\n');
writeFileSync(new URL('sports.js', import.meta.url), `export const SPORTS = [\n${rows}\n];\n`);
