// How well do the scores match reality? Takes the hexagons in Europe that contain a truck charger and measures how
// they score against the other scored hexagons in the same country. Service gap is left out, because it marks a place
// down for already having a charger. The figures in the README and the app's Data tab come from this script.
// node tools/backtest.mjs <ne_50m_admin_0_countries.geojson> [hexagon size: 5 District (default) or 6 Town]
import fs from 'node:fs';
import {serve, launch, openApp} from './browser.mjs';

const [file, size = '5'] = process.argv.slice(2);
if (!file || !['5', '6'].includes(size)) { console.error('node tools/backtest.mjs <ne_50m_admin_0_countries.geojson> [5|6]'); process.exit(2); }

// scores as the app works them out
const base = await serve(5190 + +size), browser = await launch();
const {page} = await openApp(browser, `${base}#at-5000-1000-z50&mix=6-5-5-4-5&top=30&hex=${size}`, {settings: null});
await page.waitForFunction(() => window.__volthaul.ranked.some(c => c.reg === 'europe'), {timeout: 90000});
const rows = await page.evaluate(() => window.__volthaul.ranked.filter(c => c.reg === 'europe').map(({lat, lng, D, C, G, T, chg, fuel}) => ({lat, lng, D, C, G, T, chg, fuel})));
await browser.close();

// country of each hexagon; one just off the coast takes the country a step away
const shapes = [];
for (const f of JSON.parse(fs.readFileSync(file, 'utf8')).features) for (const rings of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
  const xs = rings[0].map(p => p[0]), ys = rings[0].map(p => p[1]); shapes.push({name: f.properties.ADMIN, rings, w: Math.min(...xs), e: Math.max(...xs), s: Math.min(...ys), n: Math.max(...ys)}); }
const inside = (x, y, ring) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit; } return hit; };
const countryAt = (x, y) => shapes.find(q => x >= q.w && x <= q.e && y >= q.s && y <= q.n && inside(x, y, q.rings[0]) && !q.rings.slice(1).some(r => inside(x, y, r)))?.name;
const groups = new Map();
for (const r of rows) { let c = countryAt(r.lng, r.lat); for (const d of [.15, .35]) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c ||= countryAt(r.lng + i * d, r.lat + j * d); c ||= 'Unknown'; (groups.get(c) || groups.set(c, []).get(c)).push(r); }

// share of the same country's hexagons without a charger that each charger site outscores (ties count half)
const beats = value => { const out = []; for (const [country, g] of groups) { const rest = g.filter(r => !r.chg).map(value); for (const r of g) if (r.chg && rest.length) { const v = value(r); let n = 0; for (const x of rest) n += x < v ? 1 : x === v ? .5 : 0; out.push({country, p: n / rest.length}); } } return out; };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const range = a => { const m = Array.from({length: 2000}, () => { let s = 0; for (let i = 0; i < a.length; i++) s += a[Math.floor(random() * a.length)]; return s / a.length; }).sort((x, y) => x - y); return [m[50], m[1949]]; };
const mix = w => r => { let n = 0, d = 0; for (const k in w) if (r[k] != null) { n += w[k] * r[k]; d += w[k]; } return n / d; };
const pc = v => (100 * v).toFixed(1) + '%';

const sites = rows.filter(r => r.chg).length;
console.log(`${size === '6' ? 'Town' : 'District'} hexagons: ${rows.length} scored in Europe, ${sites} with a truck charger\n`);
console.log('What ranks the sites'.padEnd(24), 'outscores (95% range)'.padEnd(26), 'in top 30%  15%    7%    3%');
const result = {};
for (const [name, value] of Object.entries({
  'Balanced': mix({D: 6, C: 5, G: 5, T: 5}), 'Demand first': mix({D: 10, C: 6, G: 2, T: 8}), 'Grid-ready': mix({D: 4, C: 3, G: 10, T: 3}), 'Fill the gaps': mix({D: 4, C: 6, G: 3, T: 4}),
  'Dwell demand only': r => r.D, 'Corridor load only': r => r.C, 'Grid reach only': r => r.G, 'Counting fuel stations': r => r.fuel, 'Pure chance': random})) {
  const b = result[name] = beats(value), p = b.map(x => x.p), [lo, hi] = range(p);
  console.log(name.padEnd(24), `${pc(mean(p))} (${pc(lo)} to ${pc(hi)})`.padEnd(26), ...[.3, .15, .07, .03].map(t => pc(p.filter(x => x >= 1 - t).length / p.length).padStart(6)));
}
const diff = result.Balanced.map((x, i) => x.p - result['Counting fuel stations'][i].p), [lo, hi] = range(diff);
console.log(`\nBalanced against counting fuel stations: ${(100 * mean(diff)).toFixed(1)} points better (${(100 * lo).toFixed(1)} to ${(100 * hi).toFixed(1)})`);
for (const [name, a] of [['Germany', result.Balanced.filter(x => x.country === 'Germany')], ['Other countries', result.Balanced.filter(x => x.country !== 'Germany')]]) console.log(`${name}: ${a.length} sites, outscore ${pc(mean(a.map(x => x.p)))}`);
process.exit(0);
