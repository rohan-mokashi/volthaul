// Downloads openly licensed truck traffic counts and saves them next to the raw region data,
// where build-region.mjs picks them up:   node tools/fetch-counts.mjs <raw region folder>
//
//   europe/counts.json  Germany: BASt automatic counting stations, annual results (CC BY 4.0).
//                       Heavy vehicles per day (DTV_SV, all days), latest year with data.
//   na/counts.json      United States: FHWA Highway Performance Monitoring System (U.S. public domain).
//                       Single-unit plus combination truck AADT on Interstates and other freeways.
//
// Each file is {sources:[...], rows:[[lat, lng, trucksPerDay, sourceIndex], ...]}.
import fs from 'node:fs';
import path from 'node:path';

const RAW = process.argv[2];
if (!RAW) { console.error('usage: node tools/fetch-counts.mjs <raw region folder>'); process.exit(1); }
const UA = {'User-Agent': 'volthaul-data-builder/0.3'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, as = 'json', tries = 6) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, {headers: UA}); if (!r.ok) throw new Error('HTTP ' + r.status);
      return as === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (i >= tries) throw e; await sleep(2000 * i); }
  }
}
const save = (id, out) => { fs.mkdirSync(path.join(RAW, id), {recursive: true}); fs.writeFileSync(path.join(RAW, id, 'counts.json'), JSON.stringify(out)); console.log(id, out.rows.length, 'count points'); };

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
      rows.set(nr, [+lat.toFixed(4), +lng.toFixed(4), Math.round(sv), 0]); }
    console.log('BASt', y, rows.size, 'stations so far');
  }
  save('europe', {sources: ['BASt automatic counting stations, Germany (CC BY 4.0)'], rows: [...rows.values()]});
}

// One value per res-5 hexagon (about 17 km across) keeps the file small; the score averages counts within 30 km anyway.
async function unitedStates() {
  const {latLngToCell, cellToLatLng} = await import('h3-js');
  const ST = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
  const cells = new Map(), base = 'https://geo.dot.gov/server/rest/services/Hosted/';
  const where = encodeURIComponent('f_system IN (1,2) AND (aadt_combination > 0 OR aadt_single_unit > 0)');
  let used = {};
  for (const st of ST) {
    let svc = null;
    for (const y of [2024, 2023, 2022]) { const u = `${base}HPMS_FULL_${st}_${y}/FeatureServer/0`; try { const j = await get(u + '?f=json', 'json', 2); if (j.fields) { svc = u; used[st] = y; break; } } catch {} }
    if (!svc) { console.log(st, 'no layer'); continue; }
    let off = 0, n = 0;
    for (;;) {
      const j = await get(`${svc}/query?where=${where}&outFields=aadt_combination,aadt_single_unit&returnGeometry=true&outSR=4326&maxAllowableOffset=0.01&geometryPrecision=4&resultOffset=${off}&resultRecordCount=2000&orderByFields=objectid&f=json`);
      if (j.error) throw new Error(st + ': ' + JSON.stringify(j.error));
      for (const f of j.features) { const pts = (f.geometry && f.geometry.paths || []).flat(); if (!pts.length) continue;
        const [lng, lat] = pts[pts.length >> 1], v = (f.attributes.aadt_combination || 0) + (f.attributes.aadt_single_unit || 0);
        const h = latLngToCell(lat, lng, 5), o = cells.get(h) || cells.set(h, {s: 0, n: 0}).get(h); o.s += v; o.n++; n++; }
      if (!j.exceededTransferLimit || !j.features.length) break; off += j.features.length;
    }
    console.log(st, used[st], n, 'segments,', cells.size, 'hexagons so far');
  }
  const rows = [...cells].map(([h, o]) => { const [lat, lng] = cellToLatLng(h); return [+lat.toFixed(4), +lng.toFixed(4), Math.round(o.s / o.n), 0]; });
  const yrs = [...new Set(Object.values(used))].sort().join('/');
  save('na', {sources: [`FHWA Highway Performance Monitoring System ${yrs}, United States (public domain)`], rows});
}

const only = process.argv[3];
if (!only || only === 'de') await germany();
if (!only || only === 'us') await unitedStates();
