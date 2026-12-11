// Adds pre-counted highway km per hexagon to data/roads-india.js, so phones skip the slowest step of scoring.
// Run after build-data.mjs:   cd tools && npm install && node bin-roads.mjs
//
// It samples each bundled highway every 1.5 km exactly as the app does (motorway weight 1, trunk 0.8, gap connectors 0),
// bins the samples into H3 cells at the app's default resolution, and stores them compactly:
//   bins: {res, tail, cells:[delta, km×10, delta, km×10, ...]}
// Each cell id is its hex string minus `tail` trailing "f" characters (constant at a given resolution),
// read as a base-16 number; ids are sorted and stored as differences.

import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { latLngToCell, isValidCell } from 'h3-js';

const RES = 5;
const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'roads-india.js');
const src = fs.readFileSync(FILE, 'utf8');
const head = src.slice(0, src.indexOf('window.VH_ROADS='));
const box = { window: {} }; vm.runInNewContext(src, box); const pack = box.window.VH_ROADS;   // the file is a script, not strict JSON

const R = 6371, rad = d => d * Math.PI / 180;
const km = (aLat, aLng, bLat, bLng) => { const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng); const x = Math.sin(dLat/2)**2 + Math.cos(rad(aLat))*Math.cos(rad(bLat))*Math.sin(dLng/2)**2; return 2*R*Math.asin(Math.sqrt(x)); };

const sums = new Map();
for (const l of pack.lines) {
  const w = l[0] === 1 ? 1 : l[0] === 2 ? .8 : 0; if (!w) continue;
  const c = []; let la = 0, ln = 0; for (let i = 1; i < l.length; i += 2) { la += l[i]; ln += l[i+1]; c.push([ln / 1e4, la / 1e4]); }
  for (let i = 1; i < c.length; i++) { const [x0, y0] = c[i-1], [x1, y1] = c[i]; const L = km(y0, x0, y1, x1), n = Math.max(1, Math.ceil(L / 1.5));
    for (let j = 0; j < n; j++) { const t = (j + .5) / n, h = latLngToCell(y0 + (y1 - y0)*t, x0 + (x1 - x0)*t, RES); sums.set(h, (sums.get(h) || 0) + L/n*w); } }
}

const tail = Math.floor(3 * (15 - RES) / 4), suffix = 'f'.repeat(tail), len = 15 - tail;
const ids = [...sums.keys()].map(h => { if (!h.endsWith(suffix) || h.length !== 15) throw new Error('unexpected cell id ' + h); return [parseInt(h.slice(0, len), 16), h]; }).sort((a, b) => a[0] - b[0]);
const cells = []; let prev = 0;
for (const [v, h] of ids) { cells.push(v - prev, Math.round(sums.get(h) * 10)); prev = v; }
// round-trip check
let v = 0; for (let i = 0; i < cells.length; i += 2) { v += cells[i]; const h = v.toString(16).padStart(len, '0') + suffix; if (!isValidCell(h) || !sums.has(h)) throw new Error('round trip failed at ' + h); }

pack.bins = { res: RES, tail, cells };
fs.writeFileSync(FILE, head + 'window.VH_ROADS=' + JSON.stringify(pack) + ';\n');
console.log(`roads-india.js: ${ids.length} cells at resolution ${RES} added (${cells.length} numbers)`);
