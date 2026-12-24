// Builds data/region-<id>.js for a region the app loads when the map moves there (see regions.mjs).
// Download its raw data first with fetch-region.mjs.
//
// Usage:  node tools/build-region.mjs <raw region folder> <region id from regions.mjs> <ne_50m_admin_0_countries.geojson>
// The raw folder holds Overpass downloads in tiles:
//   roads/t_<lat>_<lng>.json  4x4 degrees:  [out:json];way["highway"="motorway"](bbox);out skel geom qt;out count;way["highway"="trunk"](bbox);out skel geom qt;
//   pois/p_<lat>_<lng>.csv    8x8 degrees:  [out:csv(::type,::lat,::lon,amenity,highway,power,voltage,hgv,substation,"socket:mcs";true;",")];
//     (nwr["amenity"="fuel"];  nwr["highway"~"^(rest_area|services)$"];  nwr["amenity"="parking"]["hgv"~"^(yes|designated)$"];
//      nwr["amenity"="charging_station"]["hgv"~"^(yes|designated)$"];  nwr["amenity"="charging_station"]["socket:mcs"];
//      nwr["power"="substation"]["substation"!~"minor_distribution|traction|converter|industrial"];);out center qt;
// Only tiles touching the region's countries are needed.
// Openly licensed truck counts, if fetch-counts.mjs saved some in the raw folder (counts-<source>.json), go in as well.
//
// Differences from India, on purpose:
//  - chargers are only those tagged for trucks (hgv=yes/designated, or a megawatt MCS socket); car chargers are everywhere
//    here and would hide the real gap in truck charging
//  - substations are only the transmission grid: 33 kV and up, or tagged substation=transmission when the voltage is missing
//    (there are hundreds of thousands of small ones, and they cannot feed a truck hub)
//  - points more than one hexagon ring (about 15 km) from the highway network are left out, to keep the file small

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { latLngToCell, gridDisk } from 'h3-js';
import { readTiles, buildLines, binLines, pieces, countryTest } from './roads-lib.mjs';
import { REGIONS } from './regions.mjs';
import { packRegionFile, writeSizeBins } from './pack-roads.mjs';

const [RAW, ID, NE] = process.argv.slice(2);
const R = REGIONS[ID];
if (!RAW || !R || !NE) { console.error('usage: node tools/build-region.mjs <raw folder> <' + Object.keys(REGIONS).join('|') + '> <ne countries geojson>'); process.exit(1); }
const OUT = process.env.VH_OUT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const near = countryTest(JSON.parse(fs.readFileSync(NE, 'utf8')).features.filter(R.pick));
const inBox = ([la, ln]) => ln >= R.box[0] && ln <= R.box[2] && la >= R.box[1] && la <= R.box[3];

// ---------- highway network ----------
const TOL = +(process.env.VH_TOL || 300);   // metres; the app draws and routes on these lines, it does not need street detail
const net = buildLines(readTiles(path.join(RAW, 'roads')), pts => pts.some((p, i) => i % 5 === 0 && inBox(p) && near(p)) || (inBox(pts[pts.length - 1]) && near(pts[pts.length - 1])), {tol: TOL, merge: true});
const bins = binLines(net.enc);
const pc = pieces(net.enc);
console.log(ID, net.ways, 'ways ->', net.enc.length, 'lines,', net.points, 'points,', net.bridges, 'bridges,', net.links, 'short links,', bins.cells.length / 2, 'hexagons; network pieces:', pc.pieces, 'largest share:', (pc.largestShare * 100).toFixed(1) + '%');

// hexagons on the network plus one ring round them (about 15 km): points farther out cannot shape a highway site's score
const corridor = new Set();
{ const tail = 'f'.repeat(bins.tail), len = 15 - bins.tail; let v = 0;
  for (let i = 0; i < bins.cells.length; i += 2) { v += bins.cells[i]; for (const h of gridDisk(v.toString(16).padStart(len, '0') + tail, 1)) corridor.add(h); } }

// ---------- points: kind 0 fuel, 1 rest area/services, 2 truck parking, 3 truck charger, 4 substation ----------
const rows = [], seen = new Set(), n = [0, 0, 0, 0, 0];
let lowVoltage = 0, offCorridor = 0;
for (const f of fs.readdirSync(path.join(RAW, 'pois')).filter(f => f.endsWith('.csv'))) {
  const lines = fs.readFileSync(path.join(RAW, 'pois', f), 'utf8').split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(',');
  for (const l of lines) {
    const c = l.split(','), o = {}; head.forEach((h, i) => o[h] = c[i] || '');
    const lat = +o['@lat'], lng = +o['@lon']; if (!isFinite(lat) || !isFinite(lng) || !inBox([lat, lng]) || !near([lat, lng])) continue;
    let kind, extra = 0;
    if (o.power === 'substation') {
      // keep the transmission grid: 33 kV and up, or tagged as a transmission substation when the voltage is missing
      const kv = Math.round(Math.max(0, ...String(o.voltage || '').split(/[;,]/).map(v => (+v || 0) / 1000)));
      if (kv > 0 ? kv < 33 : o.substation !== 'transmission') { lowVoltage++; continue; }
      kind = 4; extra = kv;
    } else if (o.amenity === 'charging_station') { kind = 3; extra = o['socket:mcs'] ? 1 : 0; }
    else if (o.amenity === 'parking') kind = 2;
    else if (o.highway === 'rest_area' || o.highway === 'services') kind = 1;
    else if (o.amenity === 'fuel') kind = 0;
    else continue;
    if (!corridor.has(latLngToCell(lat, lng, bins.res))) { offCorridor++; continue; }
    const la = Math.round(lat * 1e4), ln = Math.round(lng * 1e4), k = kind + ':' + la + ':' + ln; if (seen.has(k)) continue; seen.add(k);
    rows.push([la, ln, kind, extra]); n[kind]++;
  }
}
console.log(ID, rows.length, 'points', {fuel: n[0], rest: n[1], truckParking: n[2], truckChargers: n[3], substations: n[4], smallSubstationsLeftOut: lowVoltage, farFromHighwaysLeftOut: offCorridor});
// packed, grouped by the hexagon each point falls in at the app's default size, so the app need not look it up:
//   pcells: [dId, count, ...] like the highway bins;  pts: [dLat, dLng, kind, extra, ...] in 1e-4 degrees, in the same order
const tailLen = bins.tail, idLen = 15 - tailLen, groups = new Map();
for (const p of rows) { const h = latLngToCell(p[0] / 1e4, p[1] / 1e4, bins.res); (groups.get(h) || groups.set(h, []).get(h)).push(p); }
const order = [...groups.keys()].map(h => [parseInt(h.slice(0, idLen), 16), h]).sort((a, b) => a[0] - b[0]);
const pts = [], pcells = []; let pl = 0, pg = 0, prev = 0;
for (const [v, h] of order) {
  const g = groups.get(h).sort((a, b) => a[0] - b[0] || a[1] - b[1]); pcells.push(v - prev, g.length); prev = v;
  for (const [la, ln, k, e] of g) { pts.push(la - pl, ln - pg, k, e); pl = la; pg = ln; }
}

// Truck traffic counts: {sources, rows:[dLat, dLng, trucksPerDay, sourceIndex, ...], years:[year or 0, ...]} in 1e-4 degree steps, sorted by latitude
let counts = null;
const cfs = fs.readdirSync(RAW).filter(f => /^counts-[a-z]+\.json$/.test(f)).sort();
if (cfs.length) {
  const sources = [], all = [], rows = [], years = [];
  for (const f of cfs) { const c = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')); for (const [a, b, v, y] of c.rows) all.push([Math.round(a * 1e4), Math.round(b * 1e4), v, sources.length, y || c.year || 0]); sources.push(c.source); }
  let pl = 0, pg = 0;
  for (const [lat, lng, v, s, y] of all.sort((a, b) => a[0] - b[0] || a[1] - b[1])) { rows.push(lat - pl, lng - pg, v, s); years.push(y); pl = lat; pg = lng; }
  counts = years.some(Boolean) ? {sources, rows, years} : {sources, rows};
  console.log('counts', all.length, 'points from', sources.join('; '));
}

const built = new Date().toISOString().slice(0, 10);
const file = path.join(OUT, `region-${ID}.js`);
fs.writeFileSync(file, `/* Data (c) OpenStreetMap contributors, ODbL 1.0, openstreetmap.org/copyright. Extract built ${built} */\n` +
  'window.VH_REGION=' + JSON.stringify({id: ID, name: R.name, built, note: 'Chargers here are only those tagged for trucks. Substations are the transmission grid (33 kV and up). Points more than about 15 km from a highway are left out.' + (counts ? ' Truck traffic comes from ' + ((n => n.length < 3 ? n.join(' and ') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1])(counts.sources.map(s => s.replace(/ \(.*\)$/, '')))) + '.' : ''), pres: bins.res, ptail: tailLen, pcells, pts, roads: {lines: net.enc, bins}, counts}) + ';\n');
{ const { lite, bin } = packRegionFile(fs.readFileSync(file, 'utf8')); fs.writeFileSync(path.join(OUT, `region-${ID}-lite.js`), lite); fs.writeFileSync(path.join(OUT, `region-${ID}-roads.bin`), bin); }   // what the app downloads (tools/pack-roads.mjs)
writeSizeBins(OUT, ID, net.enc);
const size = fs.statSync(file).size;
console.log(file, (size / 1e6).toFixed(1), 'MB,', (zlib.gzipSync(fs.readFileSync(file)).length / 1e6).toFixed(1), 'MB gzipped');
