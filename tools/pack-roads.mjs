// Packs India's highway network (data/roads-india.js) into data/roads-india.bin, a compact binary file the app
// downloads instead: about 650 KB against 1.6 MB for the JSON. Each region file (data/region-<id>.js) is split the
// same way into region-<id>-lite.js (everything but the highway lines) and region-<id>-roads.bin. The full files stay
// as the fallback for browsers, or hosts, that cannot use the .bin files. Run after building: node tools/pack-roads.mjs
//
// The pieces are reordered so that each one starts where the previous one ended (reversing a piece when needed;
// a highway piece has no direction here), which makes most start positions zero. Coordinates stay in 1e-4 degrees.
//
// Layout before gzip: "VHR1", then four uint32 LE (pieces, then byte lengths of the count, start and step blocks),
// then one class byte per piece, then zigzag varints: points per piece minus one, start offsets from the previous
// piece's end (lat, lng), and steps between points (lat, lng).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { binLines } from './roads-lib.mjs';

// Highway km per hexagon at the two sizes other than the default, one small file each (data/bins-<id>-<size>.json).
// The app fetches one when someone picks that size; without it, it has to count the whole network in the browser.
export function writeSizeBins(dir, id, lines) {
  for (const res of [4, 6]) { const f = path.join(dir, `bins-${id}-${res}.json`); fs.writeFileSync(f, JSON.stringify({ source: '(c) OpenStreetMap contributors, ODbL 1.0, openstreetmap.org/copyright', ...binLines(lines, res, 100) })); console.log(path.basename(f), fs.statSync(f).size, 'bytes,', zlib.gzipSync(fs.readFileSync(f)).length, 'gzipped'); }
}

// Splits a region file's text into the lite file's text and the packed highways
export function packRegionFile(text) {
  const head = text.slice(0, text.indexOf('window.VH_REGION='));
  const d = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const bin = packRoads(d.roads.lines); d.roads.lines = null;
  return { lite: head + 'window.VH_REGION=' + JSON.stringify(d) + ';\n', bin };
}

export function packRoads(lines) {
  const pieces = lines.map(l => { const c = [[l[1], l[2]]]; let la = l[1], ln = l[2]; for (let i = 3; i < l.length; i += 2) { la += l[i]; ln += l[i + 1]; c.push([la, ln]); } return { cls: l[0], c }; });
  const key = p => p[0] + ',' + p[1], byEnd = new Map();
  pieces.forEach((p, i) => { for (const e of [p.c[0], p.c.at(-1)]) { const k = key(e); if (!byEnd.has(k)) byEnd.set(k, []); byEnd.get(k).push(i); } });
  const used = new Uint8Array(pieces.length), order = [];
  for (let s = 0; s < pieces.length; s++) {
    if (used[s]) continue;
    let i = s, rev = false;
    for (;;) {
      used[i] = 1; const c = rev ? pieces[i].c.slice().reverse() : pieces[i].c; order.push({ cls: pieces[i].cls, c });
      const end = key(c.at(-1)), next = byEnd.get(end).find(j => !used[j]);
      if (next == null) break;
      i = next; rev = key(pieces[i].c[0]) !== end;
    }
  }
  const vint = (out, v) => { v = ((v << 1) ^ (v >> 31)) >>> 0; while (v >= 128) { out.push((v & 127) | 128); v >>>= 7; } out.push(v); };
  const cls = [], cnt = [], start = [], step = []; let pa = 0, pn = 0;
  for (const { cls: k, c } of order) {
    cls.push(k); vint(cnt, c.length - 1); vint(start, c[0][0] - pa); vint(start, c[0][1] - pn);
    for (let i = 1; i < c.length; i++) { vint(step, c[i][0] - c[i - 1][0]); vint(step, c[i][1] - c[i - 1][1]); }
    [pa, pn] = c.at(-1);
  }
  const head = Buffer.alloc(20); head.write('VHR1', 0, 'latin1');
  [order.length, cnt.length, start.length, step.length].forEach((v, i) => head.writeUInt32LE(v, 4 + i * 4));
  return zlib.gzipSync(Buffer.concat([head, Buffer.from(cls), Buffer.from(cnt), Buffer.from(start), Buffer.from(step)]), { level: 9 });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
  const src = fs.readFileSync(path.join(DATA, 'roads-india.js'), 'utf8');
  const lines = JSON.parse(src.slice(src.indexOf('=') + 1).trim().replace(/;$/, '')).lines;
  const out = packRoads(lines); writeSizeBins(DATA, 'india', lines);
  fs.writeFileSync(path.join(DATA, 'roads-india.bin'), out);
  console.log('roads-india.bin', lines.length, 'pieces,', out.length, 'bytes');
  for (const f of fs.readdirSync(DATA).filter(f => /^region-[a-z]+\.js$/.test(f))) {
    const text = fs.readFileSync(path.join(DATA, f), 'utf8'), { lite, bin } = packRegionFile(text), id = f.slice(7, -3);
    writeSizeBins(DATA, id, JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)).roads.lines);
    fs.writeFileSync(path.join(DATA, `region-${id}-lite.js`), lite); fs.writeFileSync(path.join(DATA, `region-${id}-roads.bin`), bin);
    console.log(`region-${id}: lite`, lite.length, 'bytes, roads', bin.length, 'bytes');
  }
}
