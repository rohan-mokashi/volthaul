// Shared helpers for the smoke test and the screenshot script: serve the app, drive it in headless Chrome.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

// Starts tools/serve.mjs in this process and returns the app's address.
export async function serve(port = 5174) {
  process.env.PORT = String(port);
  await import('./serve.mjs');
  return `http://localhost:${port}/`;
}

export function launch() {
  const executablePath = CHROMES.find(p => p && fs.existsSync(p));
  if (!executablePath) throw new Error('No Chrome found. Set CHROME_PATH.');
  // WebGL through SwiftShader so the map draws without a GPU
  return puppeteer.launch({executablePath, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--hide-scrollbars']});
}

// Opens the app and waits until the highway network is in and hexagons are scored.
export async function openApp(browser, url, {width = 1440, height = 900, dpr = 1, mobile = false, settings = {welcome: 0}} = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({width, height, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile});
  await page.emulateMediaFeatures([{name: 'prefers-color-scheme', value: 'light'}]);
  if (settings) await page.evaluateOnNewDocument(s => { try { localStorage.setItem('vh.settings.v1', s); } catch {} }, JSON.stringify(settings));
  await page.goto(url, {waitUntil: 'load', timeout: 60000});
  await page.waitForFunction(() => document.querySelector('#boot')?.classList.contains('gone'), {timeout: 60000});
  await page.waitForFunction(() => { const m = document.querySelector('#coverage')?.textContent.match(/Scored hexagons right now: ([\d,]+)/); return m && +m[1].replace(/,/g, '') > 1000; }, {timeout: 90000})
    .catch(() => { throw new Error('Hexagons were never scored. Page errors: ' + (errors.join(' | ') || 'none')); });
  await settle(page);
  return {page, errors};
}
export async function scoredCount(page) {
  return page.evaluate(() => { const m = document.querySelector('#coverage')?.textContent.match(/Scored hexagons right now: ([\d,]+)/); return m ? +m[1].replace(/,/g, '') : 0; });
}
export async function settle(page, extra = 800) {
  await page.waitForNetworkIdle({idleTime: 700, timeout: 30000}).catch(() => {});
  await sleep(extra);
}
