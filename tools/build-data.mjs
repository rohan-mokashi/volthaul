// Volthaul data builder.
// Turns raw open-data downloads into the compact bundles the app ships with:
//   data/base.js         - offline basemap: countries and state lines (Natural Earth, public domain); loaded only when the live basemap is unreachable
//   data/places.js       - world cities for search and labels (Natural Earth, public domain)
//   data/india.js        - truck-relevant points for India from OpenStreetMap (ODbL, attribution required)
//   data/roads-india.js  - India motorway and trunk network from OpenStreetMap (ODbL), loaded after the map appears
//
// Usage:  node tools/build-data.mjs <raw-download-folder>
// The raw folder needs the Natural Earth GeoJSON files and the Overpass CSVs
// (fuel.csv, rest.csv, charge.csv, sub.csv) described in README.md.
//
// Overpass query used for each CSV (swap BODY per file):
//   [out:csv(::type,::lat,::lon,amenity,highway,power,voltage,hgv,"socket:type2_combo";true;",")][timeout:500];
//   area["ISO3166-1"="IN"][admin_level=2]->.in;(BODY);out center;
// BODY:
//   fuel.csv    nwr["amenity"="fuel"](area.in);
//   rest.csv    nwr["highway"~"^(rest_area|services)$"](area.in);nwr["amenity"="parking"]["hgv"~"^(yes|designated)$"](area.in);
//   charge.csv  nwr["amenity"="charging_station"](area.in);
//   sub.csv     nwr["power"="substation"](area.in);

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAW = process.argv[2];
if (!RAW) { console.error('usage: node tools/build-data.mjs <raw folder>'); process.exit(1); }
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
fs.mkdirSync(OUT, { recursive: true });

const r3 = n => Math.round(n * 1000) / 1000;
const r4 = n => Math.round(n * 10000) / 10000;
const readGeo = f => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
const roundGeom = g => {
  const walk = c => typeof c[0] === 'number' ? [r3(c[0]), r3(c[1])] : c.map(walk);
  // drop consecutive duplicates created by rounding
  const dedupe = c => {
    if (typeof c[0][0] === 'number') return c.filter((p, i) => i === 0 || p[0] !== c[i - 1][0] || p[1] !== c[i - 1][1]);
    return c.map(dedupe);
  };
  return { type: g.type, coordinates: dedupe(walk(g.coordinates)) };
};

// ---------- base map ----------
const countries = readGeo('ne_50m_admin_0_countries.geojson').features.map(f => ({
  type: 'Feature', properties: { n: f.properties.NAME || f.properties.ADMIN }, geometry: roundGeom(f.geometry)
}));
const states = readGeo('ne_50m_admin_1_states_provinces_lines.geojson').features.map(f => ({
  type: 'Feature', properties: {}, geometry: roundGeom(f.geometry)
}));
const cities = readGeo('ne_10m_populated_places_simple.geojson').features.map(f => [
  f.properties.name, r4(f.geometry.coordinates[1]), r4(f.geometry.coordinates[0]), f.properties.pop_max | 0, f.properties.adm0name || ''
]).sort((a, b) => b[3] - a[3]);

fs.writeFileSync(path.join(OUT, 'base.js'), '/* Natural Earth (public domain), naturalearthdata.com */\nwindow.VH_BASE=' + JSON.stringify({
  countries: { type: 'FeatureCollection', features: countries },
  states: { type: 'FeatureCollection', features: states }
}) + ';\n');
fs.writeFileSync(path.join(OUT, 'places.js'), '/* Natural Earth (public domain), naturalearthdata.com */\nwindow.VH_PLACES=' + JSON.stringify(cities) + ';\n');
console.log('base.js', countries.length, 'countries', states.length, 'state lines; places.js', cities.length, 'cities');

// ---------- OSM points (India) ----------
// Compact rows: [lat, lng, kind, extra]. kind: 0 fuel, 1 rest area/services, 2 truck parking, 3 charger, 4 substation
// extra: substation voltage in kV (0 if unknown); charger 1 if it has a CCS2 socket, else 0
function parseCsv(file) {
  const p = path.join(RAW, file);
  if (!fs.existsSync(p)) { console.warn('missing', file); return []; }
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(',');
  return lines.map(l => { const c = l.split(','); const o = {}; head.forEach((h, i) => o[h] = c[i] || ''); return o; });
}
const pts = [];
const seen = new Set();
const push = (lat, lng, kind, extra = 0) => {
  if (!isFinite(lat) || !isFinite(lng)) return;
  const k = kind + ':' + r4(lat) + ':' + r4(lng);
  if (seen.has(k)) return; seen.add(k);
  pts.push([r4(lat), r4(lng), kind, extra]);
};
for (const o of parseCsv('fuel.csv')) push(+o['@lat'], +o['@lon'], 0);
for (const o of parseCsv('rest.csv')) push(+o['@lat'], +o['@lon'], o.amenity === 'parking' ? 2 : 1);
for (const o of parseCsv('charge.csv')) push(+o['@lat'], +o['@lon'], 3, o['socket:type2_combo'] ? 1 : 0);
for (const o of parseCsv('sub.csv')) {
  const kv = Math.max(0, ...String(o.voltage || '').split(/[;,]/).map(v => (+v || 0) / 1000));
  push(+o['@lat'], +o['@lon'], 4, Math.round(kv));
}
const counts = [0, 0, 0, 0, 0]; pts.forEach(p => counts[p[2]]++);
fs.writeFileSync(path.join(OUT, 'india.js'),
  '/* Data (c) OpenStreetMap contributors, ODbL 1.0, openstreetmap.org/copyright. Extract built ' + new Date().toISOString().slice(0, 10) + ' */\n' +
  'window.VH_POINTS={region:"India",built:"' + new Date().toISOString().slice(0, 10) + '",rows:' + JSON.stringify(pts) + '};\n');
console.log('india.js', pts.length, 'points', { fuel: counts[0], rest: counts[1], truckParking: counts[2], chargers: counts[3], substations: counts[4] });

// ---------- OSM highway network (India) ----------
// Reads roads/t_<lat>_<lng>.json tiles: Overpass "out skel geom" of motorways, an "out count" marker, then trunks.
// Writes data/roads-india.js: simplified polylines that keep every junction, so the app can route on them.
// Format: window.VH_ROADS = { lines: [[cls, lat0, lng0, dlat1, dlng1, ...], ...] } in 1e-4 degree integers.
// cls: 1 motorway, 2 trunk, 3 gap connector (added where an end point stops within 3 km of another road).
const RD = path.join(RAW, 'roads');
if (fs.existsSync(RD)) {
  const ways = new Map();
  for (const f of fs.readdirSync(RD).filter(f => /^t_.*\.json$/.test(f))) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(RD, f), 'utf8')); } catch { console.warn('bad tile', f); continue; }
    let cls = 1;
    for (const e of j.elements) {
      if (e.type === 'count') { cls = 2; continue; }
      if (e.type !== 'way' || !e.geometry) continue;
      const prev = ways.get(e.id);
      if (!prev || prev.cls > cls) ways.set(e.id, { cls, pts: e.geometry.filter(Boolean).map(p => [p.lat, p.lon]) });
    }
  }
  // junctions: any coordinate used by two or more ways, plus every end point
  const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const uses = new Map();
  for (const w of ways.values()) new Set(w.pts.map(key)).forEach(k => uses.set(k, (uses.get(k) || 0) + 1));
  const keep = (w, i) => i === 0 || i === w.pts.length - 1 || uses.get(key(w.pts[i])) > 1;
  // Douglas-Peucker in flat-earth metres
  const TOL = 120;
  const dp = pts => {
    if (pts.length < 3) return pts;
    const k = Math.cos(pts[0][0] * Math.PI / 180) * 111320, m = 110540;
    const keepIdx = new Uint8Array(pts.length); keepIdx[0] = keepIdx[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let best = -1, bd = 0;
      const ax = pts[a][1] * k, ay = pts[a][0] * m, bx = pts[b][1] * k, by = pts[b][0] * m, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (pts[i][1] * k - ax) - dx * (pts[i][0] * m - ay)) / L; if (d > bd) { bd = d; best = i; } }
      if (bd > TOL) { keepIdx[best] = 1; stack.push([a, best], [best, b]); }
    }
    return pts.filter((_, i) => keepIdx[i]);
  };
  // keep only roads that touch India (tiles overlap neighbours); 0.3 degree buffer keeps border crossings
  const ind = readGeo('ne_50m_admin_0_countries.geojson').features.find(f => f.properties.ADM0_A3 === 'IND');
  const rings = (ind.geometry.type === 'Polygon' ? [ind.geometry.coordinates] : ind.geometry.coordinates).map(p => p[0]);
  const inInd = ([la, ln]) => rings.some(r => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > la) !== (yj > la) && ln < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; });
  const nearInd = p => inInd(p) || [[.3, 0], [-.3, 0], [0, .3], [0, -.3]].some(([a, b]) => inInd([p[0] + a, p[1] + b]));
  for (const [id, w] of ways) if (!w.pts.some((p, i) => i % 5 === 0 && nearInd(p)) && !nearInd(w.pts[w.pts.length - 1])) ways.delete(id);
  const lines = [];
  for (const w of ways.values()) {
    if (w.pts.length < 2) continue;
    let out = [], seg = [w.pts[0]];
    for (let i = 1; i < w.pts.length; i++) { seg.push(w.pts[i]); if (keep(w, i)) { const s = dp(seg); out.push(...(out.length ? s.slice(1) : s)); seg = [w.pts[i]]; } }
    lines.push({ cls: w.cls, pts: out });
  }
  // gap connectors between dangling ends and nearby roads (motorway slip roads were not downloaded)
  const q = p => [Math.round(p[0] * 1e4), Math.round(p[1] * 1e4)];
  const grid = new Map(), gk = (la, ln) => Math.floor(la * 100) + ':' + Math.floor(ln * 100);
  lines.forEach((l, li) => l.pts.forEach(p => { const k = gk(p[0], p[1]); (grid.get(k) || grid.set(k, []).get(k)).push([p, li]); }));
  const deg = new Map(); lines.forEach(l => l.pts.forEach((p, i) => { const k = q(p).join(); deg.set(k, (deg.get(k) || 0) + (i === 0 || i === l.pts.length - 1 ? 1 : 2)); }));
  const hav = (a, b) => { const r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  let gaps = 0;
  // bridging pass: a dead end within 8 km of road it can only reach by a long detour gets a bridge
  // (a highway often changes to an ordinary road for a few km in OpenStreetMap, which we did not download)
  {
    const id = new Map(), V = [], adj = [];
    const vx = p => { const k = q(p).join(); let i = id.get(k); if (i === undefined) { i = V.length; id.set(k, i); V.push(p); adj.push([]); } return i; };
    for (const l of lines) for (let i = 1; i < l.pts.length; i++) { const a = vx(l.pts[i - 1]), b = vx(l.pts[i]); if (a !== b) { const d = hav(l.pts[i - 1], l.pts[i]); adj[a].push(b, d); adj[b].push(a, d); } }
    const vg = new Map(), vk = (la, ln) => Math.floor(la * 20) + ':' + Math.floor(ln * 20);
    V.forEach((p, i) => { const k = vk(p[0], p[1]); (vg.get(k) || vg.set(k, []).get(k)).push(i); });
    const dist = new Map();
    const bounded = (s, lim) => { dist.clear(); dist.set(s, 0); const fr = [[0, s]]; while (fr.length) { let m = 0; for (let i = 1; i < fr.length; i++) if (fr[i][0] < fr[m][0]) m = i; const [d, u] = fr.splice(m, 1)[0]; if (d > dist.get(u)) continue; for (let k = 0; k < adj[u].length; k += 2) { const w = adj[u][k], nd = d + adj[u][k + 1]; if (nd < lim && nd < (dist.get(w) ?? Infinity)) { dist.set(w, nd); fr.push([nd, w]); } } } };
    let bridges = 0;
    for (let s = 0; s < V.length; s++) {
      if (adj[s].length !== 2) continue;           // only true dead ends
      bounded(s, 40);
      const [la, ln] = V[s], by = Math.floor(la * 20), bx = Math.floor(ln * 20); let best = -1, bd = 8;
      for (let y = by - 2; y <= by + 2; y++) for (let x = bx - 2; x <= bx + 2; x++) for (const t of vg.get(y + ':' + x) || []) {
        if (t === s) continue; const d = hav(V[s], V[t]); if (d >= bd || d < 0.05) continue;
        const g = dist.get(t); if (g === undefined || g > 3 * d + 3) { bd = d; best = t; }
      }
      if (best >= 0) { lines.push({ cls: 3, pts: [V[s], V[best]] }); adj[s].push(best, bd); adj[best].push(s, bd); bridges++; }
    }
    gaps += bridges; console.log('bridged', bridges, 'dead ends');
  }
  // first pass: short links (under 3 km) from remaining dead ends, e.g. where slip roads are missing
  lines.slice().forEach((l, li) => [l.pts[0], l.pts[l.pts.length - 1]].forEach(end => {
    if (deg.get(q(end).join()) > 1) return;
    let best = null, bd = 3;
    const by = Math.floor(end[0] * 100), bx = Math.floor(end[1] * 100);
    for (let y = by - 3; y <= by + 3; y++) for (let x = bx - 3; x <= bx + 3; x++) for (const [p, lj] of grid.get(y + ':' + x) || []) { if (lj === li) continue; const d = hav(end, p); if (d > 0.001 && d < bd) { bd = d; best = p; } }
    if (best) { lines.push({ cls: 3, pts: [end, best] }); gaps++; }
  }));
  const enc = lines.map(l => { const a = [l.cls]; let pl = 0, pg = 0; l.pts.forEach(p => { const [la, ln] = q(p); a.push(la - pl, ln - pg); pl = la; pg = ln; }); return a; });
  fs.writeFileSync(path.join(OUT, 'roads-india.js'), '/* Highways (c) OpenStreetMap contributors, ODbL 1.0, openstreetmap.org/copyright */\nwindow.VH_ROADS={lines:' + JSON.stringify(enc) + '};\n');
  const pts = lines.reduce((a, l) => a + l.pts.length, 0);
  console.log('roads-india.js', ways.size, 'ways ->', lines.length, 'lines,', pts, 'points,', gaps, 'gap connectors');
}

// ---------- network report: connected pieces of the highway graph ----------
if (fs.existsSync(path.join(OUT, 'roads-india.js'))) {
  const src = fs.readFileSync(path.join(OUT, 'roads-india.js'), 'utf8'); const R = JSON.parse(src.slice(src.indexOf('{lines:') + 7, src.lastIndexOf('}')));
  const par = new Map(), find = k => { let r = k; while (par.get(r) !== r) r = par.get(r); let c = k; while (par.get(c) !== r) { const n = par.get(c); par.set(c, r); c = n; } return r; };
  const add = k => { if (!par.has(k)) par.set(k, k); return k; };
  for (const l of R) { let la = 0, ln = 0, prev = null; for (let i = 1; i < l.length; i += 2) { la += l[i]; ln += l[i + 1]; const k = add(la + ',' + ln); if (prev) { const a = find(prev), b = find(k); if (a !== b) par.set(a, b); } prev = k; } }
  const size = new Map(); for (const k of par.keys()) { const r = find(k); size.set(r, (size.get(r) || 0) + 1); }
  const s = [...size.values()].sort((a, b) => b - a); console.log('network pieces:', s.length, 'largest share:', (s[0] / par.size * 100).toFixed(1) + '%');
}
