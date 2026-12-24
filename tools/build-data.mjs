// Volthaul data builder.
// Turns raw open-data downloads into the compact bundles the app ships with:
//   data/base.js         - offline basemap: countries and state lines (Natural Earth, public domain); loaded only when the live basemap is unreachable
//   data/places.js       - world cities for search and labels (Natural Earth, public domain)
//   data/india.js        - truck-relevant points for India from OpenStreetMap (ODbL, attribution required)
//   data/roads-india.js  - India motorway and trunk network from OpenStreetMap (ODbL), loaded after the map appears,
//                          with highway km per hexagon pre-counted
// The other regions are built by build-region.mjs instead.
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
import { readTiles, buildLines, binLines, pieces, countryTest } from './roads-lib.mjs';
import { packRoads, writeSizeBins } from './pack-roads.mjs';

const RAW = process.argv[2];
if (!RAW) { console.error('usage: node tools/build-data.mjs <raw folder>'); process.exit(1); }
const OUT = process.env.VH_OUT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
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
// Reads roads/t_<lat>_<lng>.json tiles and writes data/roads-india.js: simplified polylines that keep every junction,
// so the app can route on them, plus highway km per hexagon pre-counted at the app's default size (see roads-lib.mjs).
const RD = path.join(RAW, 'roads');
if (fs.existsSync(RD)) {
  const near = countryTest(readGeo('ne_50m_admin_0_countries.geojson').features.filter(f => f.properties.ADM0_A3 === 'IND'));   // 0.3 degree buffer keeps border crossings
  const net = buildLines(readTiles(RD), pts => pts.some((p, i) => i % 5 === 0 && near(p)) || near(pts[pts.length - 1]));
  const bins = binLines(net.enc);
  fs.writeFileSync(path.join(OUT, 'roads-india.js'), '/* Highways (c) OpenStreetMap contributors, ODbL 1.0, openstreetmap.org/copyright */\nwindow.VH_ROADS=' + JSON.stringify({lines: net.enc, bins}) + ';\n');
  const pc = pieces(net.enc);
  fs.writeFileSync(path.join(OUT, 'roads-india.bin'), packRoads(net.enc));   // the packed copy the app downloads (tools/pack-roads.mjs)
  writeSizeBins(OUT, 'india', net.enc);
  // the per-hexagon counts on their own too: a small file, so scores can show before the full network arrives
  fs.writeFileSync(path.join(OUT, 'roads-india-bins.js'), '/* Highway km per hexagon, counted from OpenStreetMap highways (c) OpenStreetMap contributors, ODbL 1.0, openstreetmap.org/copyright */\nwindow.VH_ROADBINS=' + JSON.stringify(bins) + ';\n');
  console.log('roads-india.js', net.ways, 'ways ->', net.enc.length, 'lines,', net.points, 'points,', net.bridges, 'bridges,', net.links, 'short links,', bins.cells.length / 2, 'hexagons; network pieces:', pc.pieces, 'largest share:', (pc.largestShare * 100).toFixed(1) + '%');
}
