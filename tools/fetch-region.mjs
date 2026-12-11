// Downloads what build-region.mjs needs for one or more regions from the public Overpass API, in tiles that touch
// the region's countries: highways (4x4 degree tiles) and truck-relevant points (8x8 degree tiles).
// Resumable: finished tiles are skipped, so run it again after a failure. The public servers are often busy;
// a region takes from minutes to a few hours.
//
// usage: node tools/fetch-region.mjs <raw folder> <ne_50m_admin_0_countries.geojson> <region id> [<region id> ...]
// writes <raw folder>/<region id>/roads/t_<lat>_<lng>.json and <raw folder>/<region id>/pois/p_<lat>_<lng>.csv
import fs from 'node:fs';
import path from 'node:path';
import { REGIONS } from './regions.mjs';

const [OUT, NE, ...ids] = process.argv.slice(2);
if (!OUT || !NE || !ids.length || ids.some(id => !REGIONS[id])) { console.error('usage: node tools/fetch-region.mjs <raw folder> <ne countries geojson> <' + Object.keys(REGIONS).join('|') + '> ...'); process.exit(1); }
const countries = JSON.parse(fs.readFileSync(NE, 'utf8')).features;
const rings = pick => countries.filter(pick).flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(p => p[0]));
const inR = (rs, la, ln) => rs.some(r => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > la) !== (yj > la) && ln < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; });
const touches = (rs, la, ln, s) => { for (let a = 0; a <= s; a += .5) for (let b = 0; b <= s; b += .5) if (inR(rs, la + a, ln + b)) return true; return false; };

// motorways, then a count marker, then trunk roads (the builder reads the marker to tell the classes apart)
const ROADQ = bb => `[out:json][timeout:300];way["highway"="motorway"](${bb});out skel geom qt;out count;way["highway"="trunk"](${bb});out skel geom qt;`;
const POIQ = bb => `[out:csv(::type,::lat,::lon,amenity,highway,power,voltage,hgv,substation,"socket:mcs";true;",")][timeout:300];(nwr["amenity"="fuel"](${bb});nwr["highway"~"^(rest_area|services)$"](${bb});nwr["amenity"="parking"]["hgv"~"^(yes|designated)$"](${bb});nwr["amenity"="charging_station"]["hgv"~"^(yes|designated)$"](${bb});nwr["amenity"="charging_station"]["socket:mcs"](${bb});nwr["power"="substation"]["substation"!~"minor_distribution|traction|converter|industrial"](${bb}););out center qt;`;

const jobs = [];
for (const id of ids) {
  const R = REGIONS[id], rs = rings(R.pick), [w, s, e, n] = R.box;
  for (const [step, kind] of [[4, 'roads'], [8, 'pois']]) {
    fs.mkdirSync(path.join(OUT, id, kind), {recursive: true});
    for (let la = s; la < n; la += step) for (let ln = w; ln < e; ln += step) {
      if (!touches(rs, la, ln, step)) continue;
      const bb = `${la},${ln},${Math.min(la + step, n)},${Math.min(ln + step, e)}`;
      const file = path.join(OUT, id, kind, `${kind === 'roads' ? 't' : 'p'}_${la}_${ln}.${kind === 'roads' ? 'json' : 'csv'}`);
      jobs.push({file, q: kind === 'roads' ? ROADQ(bb) : POIQ(bb), kind, tries: 0});
    }
  }
}
const done = j => { try { const st = fs.statSync(j.file); if (!st.size) return false; if (j.kind === 'pois') return true; const t = fs.readFileSync(j.file, 'utf8'); return t.includes('"elements"') && !t.includes('"remark"'); } catch { return false; } };
const queue = jobs.filter(j => !done(j));
console.log(`${jobs.length} tiles, ${queue.length} to fetch`);

// one worker per public Overpass server; each waits between requests. VH_EPS (comma-separated) overrides the list,
// e.g. to add another public instance when it is up (check it with a real query first: some answer 200 with an error page).
const EPS = process.env.VH_EPS ? process.env.VH_EPS.split(',') : ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ok = 0, failed = 0;
async function worker(ep) {
  while (queue.length) {
    const j = queue.shift(); if (done(j)) continue; j.tries++;
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 340000);
      const r = await fetch(ep, {method: 'POST', body: new URLSearchParams({data: j.q}), headers: {'User-Agent': 'volthaul-data-builder/0.3'}, signal: ctl.signal});
      const body = await r.text(); clearTimeout(t);
      const good = r.ok && (j.kind === 'pois' ? body.startsWith('@type') : body.includes('"elements"') && !body.includes('"remark"'));
      if (!good) throw new Error(`HTTP ${r.status} ${body.slice(0, 80).replace(/\s+/g, ' ')}`);
      fs.writeFileSync(j.file, body); ok++;
      console.log(`${new Date().toISOString().slice(11, 19)} ok ${path.basename(path.dirname(path.dirname(j.file)))}/${path.basename(j.file)} ${(body.length / 1e6).toFixed(1)}MB via ${new URL(ep).host} [${ok} done, ${queue.length} left]`);
      await sleep(3000);
    } catch (e) {
      console.log(`${new Date().toISOString().slice(11, 19)} fail ${path.basename(j.file)} via ${new URL(ep).host}: ${e.message}`);
      if (j.tries < 10) queue.push(j); else { failed++; console.log('GAVE UP', j.file); }
      await sleep(15000 * Math.min(j.tries, 4));
    }
  }
}
await Promise.all(EPS.map(worker));
console.log(`FINISHED ok=${ok} failed=${failed}`);
