// Smoke test: the app loads, scores hexagons, opens a shared link and its site report, loads the Europe and US
// regions when the map moves there (ranked separately from India), with no script errors.
// node tools/smoke.mjs            (serves the folder itself)
// node tools/smoke.mjs <url>      (tests a deployed copy instead)
// Add --part=basics, --part=regions or --part=offline to run one part; the three can run at the same time.
import {serve, launch, openApp, scoredCount, settle} from './browser.mjs';

const PARTS = ['basics', 'regions', 'offline'], args = process.argv.slice(2);
const part = args.find(a => a.startsWith('--part='))?.slice(7), url = args.find(a => !a.startsWith('--'));
if (part && !PARTS.includes(part)) { console.error('Unknown part. Use one of: ' + PARTS.join(', ')); process.exit(2); }
const want = p => !part || part === p;
const base = url || await serve(5174 + PARTS.indexOf(part) + 1);
const browser = await launch();
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const errors = [];
try {
  if (want('basics')) {
  const {page, errors: first} = await openApp(browser, base); errors.push(first);
  const n = await scoredCount(page);
  check(n > 1000, `India loads and scores hexagons (${n})`);

  // made-up traffic counts feed the Truck traffic factor
  await page.click('[data-tab=data]');
  await page.click('#cntSample');
  await settle(page, 1500);
  const cnt = await page.$eval('#cntInfo', el => el.textContent);
  check(/count points/.test(cnt), 'made-up traffic counts load');

  await page.close();

  // a shared scenario link: weights, filter, size and site come back, and &report opens the report
  const site = '8560960bfffffff';
  const shared = await openApp(browser, `${base}#at-2147-7904-z70&mix=10-6-2-2-8&top=15&hex=5&site=${site}&report`, {settings: null});
  await shared.page.waitForFunction(() => document.querySelector('#report h1'), {timeout: 30000}).catch(() => {});
  const st = await shared.page.evaluate(() => ({
    preset: document.querySelector('#presets [aria-pressed=true]')?.textContent,
    top: document.querySelector('#tops [aria-pressed=true]')?.textContent,
    report: document.querySelector('#report.on h1')?.textContent || '',
    img: !!document.querySelector('#report img.rp-map'),
  }));
  check(st.preset === 'Demand first' && st.top === 'Top 15%', `shared link restores the scenario (${st.preset}, ${st.top})`);
  check(st.report.length > 0, `shared link opens the site report (${st.report})`);
  check(st.img, 'site report has a map picture');

  await shared.page.close(); errors.push(shared.errors);
  }

  if (want('regions')) {

  // regions: open in India, then move to Europe, North America and Oceania; each loads once and keeps its own ranking
  const reg = await openApp(browser, base);
  const status = () => reg.page.evaluate(() => ({cov: document.querySelector('#coverage').textContent, n: +(/Scored hexagons right now: ([\d,]+)/.exec(document.querySelector('#coverage').textContent) || [0, '0'])[1].replace(/,/g, '')}));
  const before = (await status()).n;
  await reg.page.click('[data-tab=data]');
  for (const [name, id] of [['Europe', 'europe'], ['North America', 'na'], ['Australia and New Zealand', 'oceania']]) {
    await reg.page.click(`#coverage [data-goreg=${id}]`);   // the Data tab's "loads when you move the map there" buttons
    await reg.page.waitForFunction(name => new RegExp(name + ' \\(built').test(document.querySelector('#coverage').textContent), {timeout: 90000}, name).catch(() => {});
    const s = await status();
    check(s.cov.includes(name + ' (built') && s.n > before, `${name} loads when the map moves there (${s.n} hexagons scored in all)`);
  }
  // the best hexagon of each region is #1 there
  const ranks = await reg.page.evaluate(() => { const firsts = {}; for (const c of window.__volthaul.ranked) if (!firsts[c.reg]) firsts[c.reg] = {reg: c.reg, rank: c.rank, of: c.of}; return Object.values(firsts); });
  check(['india', 'europe', 'na', 'oceania'].every(id => ranks.some(r => r.reg === id && r.rank === 1)), 'each region has its own #1 (' + ranks.map(r => `${r.reg}: ${r.of} ranked`).join(', ') + ')');

  // open truck counts come with the region data and feed the Truck traffic score there
  const oc = await reg.page.evaluate(() => { const n = f => window.__volthaul.ranked.filter(c => c.T != null && f(c)).length; return {de: n(c => c.reg === 'europe' && c.lng > 6 && c.lng < 15 && c.lat > 47.5 && c.lat < 55), gb: n(c => c.reg === 'europe' && c.lng < 1.7 && c.lat > 50 && c.lat < 58.6), us: n(c => c.reg === 'na'), oc: n(c => c.reg === 'oceania'), note: document.querySelector('#cntOpen').textContent}; });
  check(oc.de > 500 && oc.gb > 300 && oc.us > 2000 && oc.oc > 300 && ['BASt', 'Department for Transport', 'FHWA', 'Queensland', 'Transport for NSW', 'Victorian', 'NZ Transport Agency'].every(s => oc.note.includes(s)), `open truck counts score hexagons in Germany (${oc.de}), Great Britain (${oc.gb}), the US (${oc.us}) and Australia/New Zealand (${oc.oc})`);

  // pinned sites compare side by side, and the table follows weight changes
  const cmp = await reg.page.evaluate(async () => {
    const m = window.__volthaul.map, rk = window.__volthaul.ranked.filter(c => c.reg === 'india');
    for (const c of [rk[0], rk[20], rk[200]]) { m.fire('click', {lngLat: {lng: c.lng, lat: c.lat}, point: m.project([c.lng, c.lat])}); await new Promise(r => setTimeout(r, 300)); document.querySelector('#pinBtn').click(); }
    document.querySelector('[data-tab=short]').click(); document.querySelector('#slCmpBtn').click();
    const t = document.querySelector('#slCmp table'); if (!t) return 'no table';
    const cols = t.rows[0].cells.length - 1, before = t.rows[1].cells[1].textContent;
    const w = document.querySelector('#wD'); w.value = 0; w.dispatchEvent(new Event('input', {bubbles: true})); await new Promise(r => setTimeout(r, 800));
    const after = document.querySelector('#slCmp table').rows[1].cells[1].textContent;
    // the three export files are well formed: KML parses as XML with a closed outline per site, CSV rows match the header, GeoJSON has every site
    const ex = window.__volthaul.exports, kml = new DOMParser().parseFromString(ex.kml(), 'application/xml'), rows = ex.csv().trim().split('\n'), geo = JSON.parse(ex.geojson());
    window.__exportOk = !kml.querySelector('parsererror') && kml.getElementsByTagName('Placemark').length === 3 && rows.length === 4 && rows[0].endsWith(',link') && geo.features.length === 3;
    document.querySelector('#slClear').click(); document.querySelector('#slClear').click();
    return cols === 3 && before !== after && document.querySelector('#slActions').offsetParent === null ? 'ok' : `cols ${cols}, score ${before} then ${after}`;
  });
  check(cmp === 'ok', 'shortlisted sites compare side by side (' + cmp + ')');
  check(await reg.page.evaluate(() => window.__exportOk), 'shortlist exports to CSV, Google Earth (KML) and GeoJSON');

  // a hexagon below the Top-% filter can still be selected, and its outline is drawn
  const below = await reg.page.evaluate(async () => {
    const c = window.__volthaul.ranked.find(c => !c.on && c.reg === 'india'); if (!c) return 'no hidden hexagon';
    const m = window.__volthaul.map; m.jumpTo({center: [c.lng, c.lat], zoom: 7}); await new Promise(r => setTimeout(r, 800));
    m.fire('click', {lngLat: {lng: c.lng, lat: c.lat}, point: m.project([c.lng, c.lat])});
    await new Promise(r => setTimeout(r, 500));
    return m.getSource('vh-hex')._data.features.some(f => f.properties.h === c.h && f.properties.on === 0) && /Below the current filter/.test(document.querySelector('#p-inspect').textContent) ? 'ok' : 'outline missing';
  });
  check(below === 'ok', 'a hexagon below the filter can be inspected and outlined (' + below + ')');

  // switching light/dark rebuilds the map style; Volthaul's own layers, region roads included, must come back
  const themed = await reg.page.evaluate(async () => {
    const m = window.__volthaul.map, t0 = performance.now();
    document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    await new Promise(r => setTimeout(r, 300));
    await new Promise(r => { const iv = setInterval(() => { if ((m.getLayer('hex') && m.getLayer('corr-europe')) || performance.now() - t0 > 30000) { clearInterval(iv); r(); } }, 200); });
    return !!(m.getLayer('hex') && m.getLayer('corr-europe') && m.getLayer('corr-na') && m.getLayer('corr-oceania'));
  });
  check(themed, 'switching light/dark keeps the score and highway layers');
  // a second mix: every hexagon is sorted into both / first only / second only by its rank in its own region
  const vs = await reg.page.evaluate(async () => {
    const tap = async s => { document.querySelector(s).click(); await new Promise(r => setTimeout(r, 400)); };
    await tap('[data-tab=mix]'); await tap('#presets [data-p="Demand first"]'); await tap('#tops [data-t="15"]'); await tap('#vsPick [data-v="Grid-ready"]');
    const A = {D:10,C:6,G:2,P:2,T:8}, B = {D:4,C:3,G:10,P:3,T:3}, all = window.__volthaul.ranked, by = {}, count = [0, 0, 0, 0];
    const score = (c, w) => { let n = 0, d = 0; for (const k of 'DCGPT') if (c[k] != null) { n += w[k] * c[k]; d += w[k]; } return n / d; };
    for (const c of all) (by[c.reg] ||= []).push(c);
    let wrong = 0;
    for (const g of Object.values(by)) {
      const cut = Math.ceil(g.length * .15), kth = w => g.map(c => score(c, w)).sort((a, b) => b - a)[cut - 1], ka = kth(A), kb = kth(B);
      for (const c of g) { count[c.k]++; for (const [w, bit, k] of [[A, 1, ka], [B, 2, kb]]) { const d = score(c, w) - k; if (Math.abs(d) > 1e-9 && (d > 0) !== !!(c.k & bit)) wrong++; } }   // ties at the cut may fall either way
    }
    const listed = [...document.querySelectorAll('#vsInfo .num')].map(e => +e.textContent.replace(/,/g, '')), link = /&vs=4-3-10-3-3/.test(location.hash);
    await tap('#vsPick [data-v=""]');
    return {regions: Object.keys(by).length, wrong, count, link, listed: listed.join() === [count[3], count[1], count[2]].join(), off: !/vs=/.test(location.hash) && !document.querySelector('#legScore').hidden};
  });
  check(vs.regions === 4 && !vs.wrong && vs.count.every(n => n > 0) && vs.link && vs.listed && vs.off, `a second mix sorts every hexagon by where it ranks under each (${vs.count[3]} in both, ${vs.count[1]} and ${vs.count[2]} in one${vs.wrong ? ', ' + vs.wrong + ' wrong' : ''})`);
  await reg.page.close(); errors.push(reg.errors);
  }

  if (want('basics')) {
  // Town size: the ready-made highway counts and counting in the browser (when their file cannot load) agree,
  // and changing size several times in a row ends on the last one
  const town = [];
  for (const blocked of [false, true]) {
    const t = await openApp(browser, base);
    if (blocked) { await t.page.setBypassServiceWorker(true); await t.page.setRequestInterception(true); t.page.on('request', r => /bins-india-6/.test(r.url()) ? r.abort() : r.continue()); }
    await t.page.evaluate(() => { const s = document.querySelector('#res'); for (const v of [4, 6, 4, 6]) { s.value = v; s.dispatchEvent(new Event('change', {bubbles: true})); } });
    await t.page.waitForFunction(() => window.__volthaul.ranked.length > 20000, {timeout: 60000}).catch(() => {});
    town.push(await t.page.evaluate(() => ({n: window.__volthaul.ranked.length, all: window.__volthaul.ranked.map(c => [c.h, c.s])})));
    await t.page.close(); errors.push(t.errors);
  }
  const counted = new Map(town[1].all), off = Math.max(...town[0].all.map(([h, s]) => Math.abs(s - (counted.get(h) ?? 999))));
  check(town[0].n > 20000 && town[0].n === town[1].n && off < .2, `Town size scores the same from ready-made counts as from counting (${town[0].n} hexagons, scores within ${off.toFixed(2)})`);

  // a link with a second mix turns the comparison on
  const two = await openApp(browser, base + '#at-2147-7904-z70&mix=10-6-2-2-8&top=15&hex=5&vs=4-3-10-3-3', {settings: null});
  const twoOk = await two.page.evaluate(() => document.querySelector('#vsPick [aria-pressed=true]').textContent + ', ' + document.querySelector('#bestHead').textContent);
  check(twoOk === 'Grid-ready, Best under both, in this view', 'a shared link restores the second mix (' + twoOk + ')');
  await two.page.close(); errors.push(two.errors);

  // the Mix tab lists the best sites in view, best first, and each one opens in Inspect
  const bv = await openApp(browser, base);
  await bv.page.waitForFunction(() => document.querySelectorAll('#bestMix .bestGo').length === 5, {timeout: 120000}).catch(() => {});
  const bestOk = await bv.page.evaluate(async () => { const bs = [...document.querySelectorAll('#bestMix .bestGo')]; if (bs.length !== 5) return 'listed ' + bs.length; const r = window.__volthaul.ranked, sc = bs.map(b => r.find(c => c.h === b.dataset.h).s); if (sc.some((v, i) => i && sc[i - 1] < v)) return 'not in order'; bs[0].click(); await new Promise(r => setTimeout(r, 400)); return document.querySelector('#tab-inspect').getAttribute('aria-selected') === 'true' && document.querySelector('#p-inspect h2').textContent === bs[0].textContent ? 'ok' : 'did not open'; });
  check(bestOk === 'ok', 'Best in this view lists five sites in order and opens them (' + bestOk + ')');
  await bv.page.close(); errors.push(bv.errors);

  // keyboard only: focus the map, press Enter, and the nearest scored hexagon opens in Inspect
  const kb = await openApp(browser, base + '#at-1900-7300-z70');
  await settle(kb.page, 800);
  await kb.page.focus('.maplibregl-canvas'); await kb.page.keyboard.press('Enter'); await settle(kb.page, 600);
  const kbOk = await kb.page.evaluate(() => document.querySelector('#tab-inspect').getAttribute('aria-selected') === 'true' && /score \d+/.test(document.querySelector('#toast').textContent) && !!document.querySelector('#p-inspect .big'));
  check(kbOk, 'keyboard: Enter on the map inspects the nearest scored hexagon');
  await kb.page.close(); errors.push(kb.errors);
  }

  if (want('offline')) {
  // offline: after one online visit the app reloads with no network and still scores India and an opened region
  const off = await openApp(browser, base + '#at-5000-1000-z40');
  await off.page.waitForFunction(() => window.__volthaul.ranked.some(c => c.reg === 'europe'), {timeout: 120000});
  await off.page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
  if (!(await off.page.evaluate(() => !!navigator.serviceWorker.controller))) await off.page.reload({waitUntil: 'load'});
  await off.page.waitForFunction(() => window.__volthaul?.ranked?.some(c => c.reg === 'europe'), {timeout: 120000});
  await settle(off.page, 1500);
  await off.page.setOfflineMode(true);
  await off.page.reload({waitUntil: 'load', timeout: 60000});
  const offline = await off.page.waitForFunction(() => { const r = window.__volthaul?.ranked || []; return r.some(c => c.reg === 'europe') && r.some(c => c.reg === 'india'); }, {timeout: 120000}).then(() => true, () => false);
  check(offline, 'works offline after one visit (India and an opened region reload with no network)');
  await off.page.close(); errors.push(off.errors);
  }

  const all = errors.flat();
  check(!all.length, 'no script errors' + (all.length ? ': ' + all.join(' | ') : ''));
} catch (e) { check(false, e.message); }
await browser.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
