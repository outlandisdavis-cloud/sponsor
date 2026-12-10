/**
 * E2E for the optional server paths: sync (coarsened check-ins, ciphertext-only
 * journal, resumable watermark) and consented AI coaching through the gateway,
 * with crisis still short-circuiting on device.
 *
 * Prerequisites: same as e2e-mobile.mjs (dev server writes .dev-token at root).
 * Run:  node scripts/e2e-sync.mjs
 * Env:  APP_URL, CDP_URL
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = process.env.APP_URL ?? 'http://127.0.0.1:8787';
const CDP = process.env.CDP_URL ?? 'http://127.0.0.1:9222';
const root = join(fileURLToPath(import.meta.url), '..', '..');
const token = readFileSync(join(root, '.dev-token'), 'utf8').trim();

const targets = await (await fetch(`${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target; start headless Chrome with --remote-debugging-port');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 1;
const pending = new Map();
const errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
  if (m.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 200));
};
const send = (method, params = {}) => new Promise((r) => { const i = id++; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => {
  const m = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (m.result.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 300));
  return m.result.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (expr, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await ev(expr)) return true;
    await sleep(120);
  }
  return false;
};
let pass = 0;
let fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); };

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');

// Fresh state, caches, and browser HTTP cache.
await send('Page.navigate', { url: `${APP}/` });
await sleep(1000);
await ev(`(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); localStorage.clear(); return true; })()`);
await send('Network.clearBrowserCache');
await send('Page.reload');
await sleep(1200);

// Seed a check-in and a journal entry through the UI.
await send('Page.navigate', { url: `${APP}/#/checkin` });
await sleep(800);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Save check-in').click()`);
await waitFor(`document.body.textContent.includes('Saved. Thank you for noticing.')`);
await send('Page.navigate', { url: `${APP}/#/journal` });
await sleep(800);
await ev(`(() => { document.querySelector('textarea').value = 'sync probe entry'; })()`);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Seal and save').click()`);
await waitFor(`document.querySelectorAll('.journal-card').length === 1`);

// Configure sync + AI consent in settings (real clicks, like a user).
await send('Page.navigate', { url: `${APP}/#/settings` });
await sleep(800);
await ev(`(() => {
  const url = document.querySelector('input[type=url]'); url.value = '${APP}'; url.dispatchEvent(new Event('change'));
  const tok = [...document.querySelectorAll('input[type=password]')].find(i => i.placeholder === 'Device token'); tok.value = '${token}'; tok.dispatchEvent(new Event('change'));
  const byLabel = (label) => [...document.querySelectorAll('input[type=checkbox]')].find(i => i.getAttribute('aria-label') === label);
  byLabel('Sync enabled').click();
  byLabel('AI coaching consent').click();
})()`);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Sync now').click()`);
check('sync reports pushed items', await waitFor(`document.body.textContent.includes('Pushed 2 item(s)')`));

// Server side: journal is ciphertext; watermark advanced locally.
const journal = await (await fetch(`${APP}/v1/journal`, { headers: { authorization: `Bearer ${token}` } })).json();
check('server journal holds ciphertext only', journal.entries.length >= 1 && !JSON.stringify(journal).includes('sync probe entry'));
const state = await ev(`JSON.parse(localStorage.getItem('sponsor.state.v1'))`);
check('watermark advanced', state.settings.sync.watermarkTs > 0);

// Consented AI coach round-trip through the gateway.
await send('Page.navigate', { url: `${APP}/#/talk` });
await sleep(800);
await ev(`(() => { document.querySelector('textarea').value = 'I had a hard day at work'; })()`);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Send').click()`);
check('consented coach reply arrives via gateway', await waitFor(`document.body.textContent.includes('What would make the next ten minutes a little easier?')`));
// Crisis still short-circuits even with consent on.
await ev(`(() => { document.querySelector('textarea').value = 'I am going to overdose tonight'; })()`);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Send').click()`);
check('crisis overrides consented AI path', await waitFor(`document.querySelector('.crisis-headline')?.textContent.includes('overdose')`));
check('no page errors', errors.length === 0);

console.log(`\nSYNC/AI E2E: ${pass} passed, ${fail} failed`);
ws.close();
process.exit(fail ? 1 : 0);
