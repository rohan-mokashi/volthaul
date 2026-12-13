// Downloads openly licensed truck traffic counts and saves them next to the raw region data,
// where build-region.mjs picks them up:   node tools/fetch-counts.mjs <raw region folder> [source ...]
//
// Each source writes <region>/counts-<source>.json as {source, year, rows:[[lat, lng, trucksPerDay, year?], ...]}.
// Values are two-way heavy vehicles per day; one-way figures are doubled. The year of the count is given for
// the whole file (year) or per row, where the source says it; the app shows it in Inspect.
//
//   de   europe   Germany: BASt automatic counting stations, annual results (CC BY 4.0).
//                 Heavy vehicles per day (DTV_SV, all days), latest year with data.
//   gb   europe   Great Britain: Department for Transport road traffic statistics (Open Government Licence v3.0).
//                 All HGVs, annual average daily flow on major roads, latest year per count point.
//   us   na       United States: FHWA Highway Performance Monitoring System (U.S. public domain).
//                 Single-unit plus combination truck AADT on Interstates and other freeways.
//   qld  oceania  Queensland: Department of Transport and Main Roads traffic census (CC BY 4.0).
//                 AADT times the share of heavy vehicles at each count site.
//   vic  oceania  Victoria: Department of Transport and Planning annual average daily traffic (CC BY 4.0).
//                 Heavy vehicle AADT per direction on freeways and arterials, doubled.
//   nz   oceania  New Zealand: NZ Transport Agency state highway traffic monitoring sites (CC BY 4.0).
//                 Latest AADT times the share of heavy vehicles; ramps left out.
//   nsw  oceania  New South Wales: Transport for NSW traffic volume counts, Open Data Hub (Creative Commons Attribution).
//                 Not fetched: download road_traffic_counts_station_reference.csv and
//                 road_traffic_counts_yearly_summary.csv from the "NSW Roads Traffic Volume Counts API" dataset
//                 and set NSW_DIR to their folder. Heavy vehicles, all days, full years only; both directions
//                 (the combined row, or the two directions added); each station's latest year, 2010 or later.
//                 Where a record appears more than once, the latest update counts. Dropped: counts of zero or less, and heavy shares over 60% of all traffic. One point per station.
//
// Except for Germany and New South Wales, where the stations are already sparse, counts are averaged per res-5 hexagon
// (about 17 km across): the score averages counts within 30 km anyway, and the files stay small.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const RAW = process.argv[2];
if (!RAW) { console.error('usage: node tools/fetch-counts.mjs <raw region folder> [de gb us qld vic nz]'); process.exit(1); }
const UA = {'User-Agent': 'volthaul-data-builder/0.4'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, as = 'json', tries = 6) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, {headers: UA, redirect: 'follow'}); if (!r.ok) throw new Error('HTTP ' + r.status);
      return as === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (i >= tries) throw e; await sleep(2000 * i); }
  }
}
const save = (region, key, source, rows, year = null) => {
  fs.mkdirSync(path.join(RAW, region), {recursive: true});
  fs.writeFileSync(path.join(RAW, region, `counts-${key}.json`), JSON.stringify(year ? {source, year, rows} : {source, rows}));
  console.log(region, key, rows.length, 'count points:', source);
};
const {latLngToCell, cellToLatLng} = await import('h3-js');
function perHex(points) {   // [[lat, lng, v], ...] -> one averaged point per res-5 hexagon, at its centre
  const cells = new Map();
  for (const [lat, lng, v] of points) { if (!(v > 0) || !isFinite(lat) || !isFinite(lng)) continue;
    const h = latLngToCell(lat, lng, 5), o = cells.get(h) || cells.set(h, {s: 0, n: 0}).get(h); o.s += v; o.n++; }
  return [...cells].map(([h, o]) => { const [lat, lng] = cellToLatLng(h); return [+lat.toFixed(4), +lng.toFixed(4), Math.round(o.s / o.n)]; });
}
function csvRows(text) {   // quoted fields, commas inside quotes
  const out = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1) out.push(row); row = []; }
    else f += ch; }
  if (f || row.length) { row.push(f); out.push(row); }
  return out;
}
function unzipOne(buf, want) {   // the entry ending in `want` of a plain zip (no zip64)
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  let p = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + xl + cl;
    if (!name.endsWith(want)) continue;
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.subarray(start, start + size);
    return method === 0 ? data : zlib.inflateRawSync(data);
  }
  throw new Error('no ' + want + ' in zip');
}

async function germany() {
  const rows = new Map(), years = [2025, 2024, 2023];
  for (const y of years) {
    const csv = (await get(`https://www.bast.de/DE/Themen/Digitales/HF_1/Massnahmen/verkehrszaehlung/Daten/${y}_1/Jawe${y}.csv?view=renderTcDataExportCSV`, 'buf')).toString('latin1');
    const lines = csv.split(/\r?\n/).filter(Boolean), head = lines[0].split(';'), col = n => head.indexOf(n);
    const iNr = col('DZ_Nr'), iLat = col('Koor_WGS84_N'), iLng = col('Koor_WGS84_E'), iSv = col('DTV_SV_MobisSo_Q');
    if ([iNr, iLat, iLng, iSv].some(i => i < 0)) throw new Error('BASt columns changed in ' + y);
    const num = s => +String(s || '').replace(/\./g, '').replace(',', '.');
    for (const l of lines.slice(1)) { const c = l.split(';'), nr = c[iNr], lat = num(c[iLat]), lng = num(c[iLng]), sv = num(c[iSv]);
      if (rows.has(nr) || !(sv > 0) || !(lat > 47 && lat < 56 && lng > 5 && lng < 16)) continue;
      rows.set(nr, [+lat.toFixed(4), +lng.toFixed(4), Math.round(sv)]); }
    console.log('BASt', y, rows.size, 'stations so far');
  }
  save('europe', 'de', 'BASt automatic counting stations, Germany (CC BY 4.0)', [...rows.values()]);
}

async function greatBritain() {
  const zip = await get('https://storage.googleapis.com/dft-statistics/road-traffic/downloads/data-gov-uk/dft_traffic_counts_aadf.zip', 'buf');
  const rows = csvRows(unzipOne(zip, '.csv').toString('utf8')), head = rows[0], col = n => head.indexOf(n);
  const iId = col('count_point_id'), iYear = col('year'), iType = col('road_type'), iLat = col('latitude'), iLng = col('longitude'), iHgv = col('all_HGVs');
  if ([iId, iYear, iType, iLat, iLng, iHgv].some(i => i < 0)) throw new Error('DfT columns changed');
  const latest = new Map();
  for (const r of rows.slice(1)) { if (r[iType] !== 'Major') continue; const id = r[iId], y = +r[iYear], o = latest.get(id);
    if (!o || y > o.y) latest.set(id, {y, lat: +r[iLat], lng: +r[iLng], v: +r[iHgv]}); }
  let y1 = 0; for (const o of latest.values()) if (o.y > y1) y1 = o.y;
  console.log('DfT', latest.size, 'major-road count points, latest year', y1);
  save('europe', 'gb', `Department for Transport road traffic statistics to ${y1}, Great Britain (Open Government Licence v3.0)`, perHex([...latest.values()].map(o => [o.lat, o.lng, o.v])));
}

async function unitedStates() {
  const ST = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
  const pts = [], base = 'https://geo.dot.gov/server/rest/services/Hosted/';
  const where = encodeURIComponent('f_system IN (1,2) AND (aadt_combination > 0 OR aadt_single_unit > 0)');
  const used = {};
  for (const st of ST) {
    let svc = null;
    for (const y of [2024, 2023, 2022]) { const u = `${base}HPMS_FULL_${st}_${y}/FeatureServer/0`; try { const j = await get(u + '?f=json', 'json', 2); if (j.fields) { svc = u; used[st] = y; break; } } catch {} }
    if (!svc) { console.log(st, 'no layer'); continue; }
    let off = 0, n = 0;
    for (;;) {
      const j = await get(`${svc}/query?where=${where}&outFields=aadt_combination,aadt_single_unit&returnGeometry=true&outSR=4326&maxAllowableOffset=0.01&geometryPrecision=4&resultOffset=${off}&resultRecordCount=2000&orderByFields=objectid&f=json`);
      if (j.error) throw new Error(st + ': ' + JSON.stringify(j.error));
      for (const f of j.features) { const p = (f.geometry && f.geometry.paths || []).flat(); if (!p.length) continue;
        const [lng, lat] = p[p.length >> 1]; pts.push([lat, lng, (f.attributes.aadt_combination || 0) + (f.attributes.aadt_single_unit || 0)]); n++; }
      if (!j.exceededTransferLimit || !j.features.length) break; off += j.features.length;
    }
    console.log(st, used[st], n, 'segments');
  }
  const yrs = [...new Set(Object.values(used))].sort().join('/');
  save('na', 'us', `FHWA Highway Performance Monitoring System ${yrs}, United States (public domain)`, perHex(pts));
}

async function queensland() {
  const year = 2025;
  const kml = (await get('https://www.data.qld.gov.au/dataset/5d74e022-a302-4f40-a594-f1840c92f671/resource/17e26d88-7245-4e88-9481-00f9aea5f4f5/download/trafficcensus2025.kml', 'buf')).toString('utf8');
  const pts = [];
  for (const pm of kml.split('<Placemark').slice(1)) {
    const c = /Site Coordinates\s*:\s*\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(pm), a = /AADT\)\s*:\s*(\d+)/.exec(pm), h = /Heavy\s+Vehicles\s*:\s*([\d.]+)\s*%/.exec(pm);
    if (c && a && h) pts.push([+c[2], +c[1], +a[1] * +h[1] / 100]);
  }
  if (pts.length < 500) throw new Error('Queensland census format changed: ' + pts.length + ' sites read');
  console.log('Queensland', pts.length, 'sites');
  save('oceania', 'qld', `Queensland Department of Transport and Main Roads traffic census ${year} (CC BY 4.0)`, perHex(pts), year);
}

async function victoria() {
  const year = 2019;   // the latest year of the yearly AADT series
  const j = await get('https://opendata.transport.vic.gov.au/dataset/26fafd1a-8d59-4da0-93cd-29f371147d8f/resource/425799c9-658c-41cf-b9b0-6c9a145856cf/download/yearly_aadt_volume_2019.geojson');
  const pts = [];
  for (const f of j.features) { const v = f.properties['Average Annual Daily Heavy Vehicle Volume'], g = f.geometry; if (!(v > 0) || !g) continue;
    const line = g.type === 'MultiLineString' ? g.coordinates.flat() : g.coordinates, [lng, lat] = line[line.length >> 1];
    pts.push([lat, lng, v * 2]); }
  console.log('Victoria', pts.length, 'directional segments');
  save('oceania', 'vic', `Victorian Department of Transport and Planning annual average daily traffic ${year} (CC BY 4.0)`, perHex(pts), year);
}

async function newZealand() {
  const svc = 'https://services.arcgis.com/CXBb7LAjgIIdcsPt/arcgis/rest/services/Assets_SHTrafficMonitoringSites/FeatureServer/0';
  const pts = []; let off = 0;
  for (;;) {
    const j = await get(`${svc}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&resultOffset=${off}&resultRecordCount=2000&orderByFields=OBJECTID&f=json`);
    if (j.error) throw new Error('NZTA: ' + JSON.stringify(j.error));
    for (const f of j.features) { const a = f.attributes, g = f.geometry, aadt = a.aadt1yearago || a.aadt2yearago;
      if (!g || a.lane === 'Ramp' || !(aadt > 0) || !(a.percentheavy > 0)) continue;
      pts.push([g.y, g.x, aadt * a.percentheavy / 100 * (a.lane === 'Both' ? 1 : 2)]); }
    if (!j.exceededTransferLimit || !j.features.length) break; off += j.features.length;
  }
  console.log('New Zealand', pts.length, 'sites');
  save('oceania', 'nz', 'NZ Transport Agency Waka Kotahi state highway traffic monitoring sites (CC BY 4.0)', perHex(pts));
}

async function newSouthWales() {
  const dir = process.env.NSW_DIR;
  if (!dir) { console.log('nsw skipped: set NSW_DIR to the folder with the two Open Data Hub CSV files'); return; }
  const {createReadStream} = await import('node:fs'), {createInterface} = await import('node:readline');
  const lines = async function* (f) { for await (const l of createInterface({input: createReadStream(path.join(dir, f))})) if (l) yield csvRows(l + '\n')[0] || l.split(','); };
  const st = new Map(); let H = null;
  for await (const r of lines('road_traffic_counts_station_reference.csv')) { if (!H) { H = Object.fromEntries(r.map((k, i) => [k, i])); continue; }
    const lat = +r[H.wgs84_latitude], lng = +r[H.wgs84_longitude]; if (!(lat > -38 && lat < -28 && lng > 140 && lng < 154)) continue;   // inside New South Wales and the ACT
    st.set(r[H.station_key], [lat, lng]); }
  // station-year -> two-way counts for heavy and for all vehicles
  const hv = new Map(), all = new Map(); H = null;
  for await (const r of lines('road_traffic_counts_yearly_summary.csv')) { if (!H) { H = Object.fromEntries(r.map((k, i) => [k, i])); continue; }
    if (r[H.period] !== 'ALL DAYS' || r[H.partial_year] !== 'false') continue;
    const c = r[H.classification_type], m = c === 'HEAVY VEHICLES' ? hv : c === 'ALL VEHICLES' || c === 'UNCLASSIFIED' ? all : null; if (!m) continue;
    const k = r[H.station_key] + '|' + r[H.year], o = m.get(k) || m.set(k, {}).get(k), d = r[H.traffic_direction_name], u = r[H.updated_on];
    if (!o[d] || u > o[d].u) o[d] = {v: +r[H.traffic_count], u}; }   // the file can hold more than one version of a record: keep the latest
  const two = o => o['PRESCRIBED AND COUNTER'] ? o['PRESCRIBED AND COUNTER'].v : o.PRESCRIBED && o.COUNTER ? o.PRESCRIBED.v + o.COUNTER.v : null;
  const latest = new Map(); let bad = 0;
  for (const [k, o] of hv) { const [key, y] = k.split('|'), v = two(o), year = +y; if (v == null || year < 2010 || !st.has(key)) continue;
    const a = all.get(k), t = a && two(a); if (!(v > 0) || (t > 0 && v / t > 0.6)) { bad++; continue; }
    const p = latest.get(key); if (!p || year > p.year) latest.set(key, {v, year}); }
  const rows = [...latest].map(([key, {v, year}]) => { const [lat, lng] = st.get(key); return [+lat.toFixed(4), +lng.toFixed(4), Math.round(v), year]; });
  if (rows.length < 300) throw new Error('NSW files format changed: ' + rows.length + ' stations read');
  const ys = rows.map(r => r[3]).sort((a, b) => a - b);
  console.log('New South Wales', rows.length, 'stations,', bad, 'bad station-years dropped, years', ys[0], 'to', ys.at(-1), ', median', ys[ys.length >> 1]);
  save('oceania', 'nsw', 'Transport for NSW traffic volume counts, Open Data Hub (Creative Commons Attribution)', rows);
}

const ALL = {de: germany, gb: greatBritain, us: unitedStates, qld: queensland, vic: victoria, nz: newZealand, nsw: newSouthWales};
const pick = process.argv.slice(3);
for (const k of pick.length ? pick : Object.keys(ALL)) { if (!ALL[k]) throw new Error('unknown source ' + k); await ALL[k](); }
