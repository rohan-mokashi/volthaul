// Makes the README pictures (docs/*.png, docs/demo.gif) and the link preview image (og.png).
// node tools/shots.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
import gifenc from 'gifenc';
import {serve, launch, openApp, settle, sleep} from './browser.mjs';

const {GIFEncoder, quantize, applyPalette} = gifenc;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs'); fs.mkdirSync(DOCS, {recursive: true});
const base = await serve(5175);
const browser = await launch();
const quiet = page => page.addStyleTag({content: '#toast,#banner{display:none!important}'});
const SITE = process.env.SITE || '853d8383fffffff';             // the hexagon shown in the README pictures
const AT = 'at-2530-7880-z60';                                 // round Jhansi, central India

// 1. desktop screenshot with a site selected
{
  const {page} = await openApp(browser, `${base}#${AT}&site=${SITE}`, {width: 1440, height: 900});
  await quiet(page); await settle(page, 4000);
  await page.screenshot({path: path.join(DOCS, 'screenshot.png')});
  // 2. its site report
  await page.click('#repBtn');
  await page.waitForSelector('#report img.rp-map', {timeout: 30000}); await sleep(600);
  const sheet = await page.$('#report .sheet');
  await page.evaluate(() => { document.querySelector('#report .bar-r').style.display = 'none'; document.querySelector('#report').scrollTop = 0; });
  await sheet.screenshot({path: path.join(DOCS, 'report.png')});
  await page.close();
  console.log('screenshot.png, report.png');
}

// 3. phone
{
  const {page} = await openApp(browser, `${base}#at-2150-7880-z38`, {width: 390, height: 844, dpr: 2, mobile: true});
  await quiet(page); await settle(page, 1200);
  await page.screenshot({path: path.join(DOCS, 'phone.png')});
  await page.close();
  console.log('phone.png');
}

// 4. demo GIF: the map recolours as the weights change, then a site is inspected
{
  const W = 960, H = 600;
  const {page} = await openApp(browser, `${base}#at-2150-7880-z41`, {width: W, height: H});
  await quiet(page);
  const gif = GIFEncoder();
  const frame = async delay => {
    const png = PNG.sync.read(await page.screenshot({type: 'png'}));
    const palette = quantize(png.data, 256, {format: 'rgb444'});
    gif.writeFrame(applyPalette(png.data, palette, 'rgb444'), W, H, {palette, delay});
  };
  await frame(1600);
  for (const p of ['Demand first', 'Grid-ready', 'Fill the gaps', 'Balanced']) {
    await page.evaluate(name => [...document.querySelectorAll('#presets .chip')].find(b => b.textContent === name).click(), p);
    await settle(page, 500); await frame(1300);
  }
  await page.goto(`${base}#at-2530-7880-z60&site=${SITE}`); await page.reload();
  await page.waitForFunction(() => document.querySelector('#p-inspect h2') && !document.querySelector('#p-inspect').hidden, {timeout: 90000});
  await quiet(page); await settle(page, 4000); await frame(2600);
  gif.finish();
  fs.writeFileSync(path.join(DOCS, 'demo.gif'), gif.bytes());
  await page.close();
  console.log('demo.gif', (fs.statSync(path.join(DOCS, 'demo.gif')).size / 1e6).toFixed(1), 'MB');
}

// 5. link preview card, 1200 x 630
{
  const {page} = await openApp(browser, `${base}#at-2250-6950-z39`, {width: 1200, height: 630});
  await page.addStyleTag({content: `#toast,#banner,.plate,#panel,#dock,#legend,#toolcard,.maplibregl-control-container,#labels{display:none!important}
    .og{position:absolute;left:44px;top:50%;transform:translateY(-50%);z-index:60;background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:30px 36px 32px;box-shadow:0 10px 40px rgb(0 0 0/.18);width:500px}
    .og .brand{display:inline-block;margin-bottom:18px}.og .brand b{font-size:40px}
    .og h1{font:700 46px/1.02 "Barlow Condensed",sans-serif;margin:0 0 12px}
    .og p{font-size:21px;line-height:1.35;color:var(--mute);margin:0}
    .og .u{margin-top:18px;font:600 18px Barlow,sans-serif;color:var(--accent)}
    .ogc{position:absolute;right:10px;bottom:8px;z-index:60;font-size:12px;color:var(--mute);background:var(--panel);padding:2px 8px;border-radius:6px}`});
  await page.evaluate(() => { const d = document.createElement('div'); d.className = 'og';
    d.innerHTML = '<div class="brand"><b>Volthaul</b></div><h1>Where should electric trucks charge?</h1><p>Score highway sites from open data, tune the weights, and print a report for any site.</p><div class="u">volthaul.vercel.app</div>';
    document.body.append(d); const c = document.createElement('div'); c.className = 'ogc'; c.textContent = 'Map data © OpenStreetMap contributors · OpenFreeMap · Natural Earth'; document.body.append(c); });
  await settle(page, 1500);
  await page.screenshot({path: path.join(ROOT, 'og.png')});
  await page.close();
  console.log('og.png');
}
await browser.close();
process.exit(0);
