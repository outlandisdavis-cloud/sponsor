/**
 * End-to-end verification of the mobile app in headless Chrome via CDP.
 * No dependencies: Node's built-in WebSocket speaks CDP directly.
 *
 * Prerequisites:
 *   npm run build:mobile && npm run dev:api        # app + API on :8787
 *   google-chrome --headless=new --disable-gpu --no-sandbox \
 *     --remote-debugging-port=9222 --user-data-dir=/tmp/sponsor-chrome \
 *     --window-size=390,844 about:blank
 *
 * Run:  node scripts/e2e-mobile.mjs
 * Env:  APP_URL, CDP_URL, SHOTS_DIR
 *
 * Drives the real UI: deterministic crisis flows (incl. negation and region
 * switching), check-in → plan matching, journal seal/read with a
 * ciphertext-at-rest assertion, PIN/duress/backoff, lock-screen SOS bypass,
 * re-lock, on-device meeting filtering, and a full offline reload through the
 * service worker.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const APP = process.env.APP_URL ?? 'http://127.0.0.1:8787';
const CDP = process.env.CDP_URL ?? 'http://127.0.0.1:9222';
const SHOTS = process.env.SHOTS_DIR ?? join(tmpdir(), 'sponsor-shots');
mkdirSync(SHOTS, { recursive: true });

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name} ${detail}`);
  }
}

const targets = await (await fetch(`${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target; start headless Chrome with --remote-debugging-port');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let nextId = 1;
const pending = new Map();
const consoleErrors = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(JSON.stringify(msg.params.exceptionDetails).slice(0, 300));
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  }
};
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    throw new Error(`page eval failed: ${JSON.stringify(result.exceptionDetails).slice(0, 300)}`);
  }
  return result.result.value;
}
async function waitFor(expression, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(expression)) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function goto(hash = '') {
  await send('Page.navigate', { url: `${APP}/${hash}` });
  await sleep(900);
}
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');

// Start clean: drop any service worker, its caches, the browser HTTP cache
// (stale max-age entries from older builds), and local state.
await goto();
await evaluate(`(async () => {
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(regs.map((r) => r.unregister()));
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
  localStorage.clear();
  return true;
})()`);
await send('Network.clearBrowserCache');
await send('Page.reload');
await sleep(1200);

// --- 1. Home renders ---------------------------------------------------------
await goto();
check('home renders greeting + actions', await waitFor(`document.querySelector('.greeting')?.textContent.length > 0 && document.querySelectorAll('.action').length === 4`));
check('bottom nav has SOS tab', await evaluate(`!!document.querySelector('.tab-sos')`));
await shot('now');

// --- 2. SOS deterministic crisis flow ----------------------------------------
await goto('#/sos');
check('SOS renders signal chips', await waitFor(`document.querySelectorAll('.chip-sos').length === 6`));
await evaluate(`[...document.querySelectorAll('.chip-sos')].find(c => c.textContent === 'I might use').click()`);
check('imminent-use card is deterministic', await waitFor(`document.querySelector('.crisis-headline')?.textContent.includes('hard moment')`));
check('crisis card has tel: resources', await evaluate(`[...document.querySelectorAll('.resource-link')].some(a => a.href.startsWith('tel:'))`));
await shot('sos-imminent');

await evaluate(`[...document.querySelectorAll('.chip-sos')].find(c => c.textContent.includes('suicide')).click()`);
check('suicide flow shows 988 (US)', await waitFor(`[...document.querySelectorAll('.resource-link')].some(a => a.textContent.includes('988'))`));
await shot('sos-suicide');

// Free-text tier-0 screening, on device.
await evaluate(`(() => { const ta = document.querySelector('textarea'); ta.value = 'I think I want to kill myself'; })()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Get guidance').click()`);
check('free text routes to suicide flow on-device', await waitFor(`document.querySelector('.crisis-headline')?.textContent.includes('glad you told me')`));

// Negated text must NOT escalate.
await evaluate(`(() => { const ta = document.querySelector('textarea'); ta.value = "I'm not suicidal, just exhausted"; })()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Get guidance').click()`);
check('negated text gets gentle support, not crisis', await waitFor(`document.querySelector('#sos-detail')?.textContent.includes('Thank you for saying it')`));

// Region switching changes resources.
await evaluate(`(() => { const s = document.querySelector('select'); s.value = 'GB'; s.dispatchEvent(new Event('change')); })()`);
await evaluate(`[...document.querySelectorAll('.chip-sos')].find(c => c.textContent.includes('suicide')).click()`);
check('GB region shows Samaritans 116 123', await waitFor(`[...document.querySelectorAll('.resource-link')].some(a => a.textContent.includes('116 123'))`));
await evaluate(`(() => { const s = document.querySelector('select'); s.value = 'US'; s.dispatchEvent(new Event('change')); })()`);

// --- 3. Check-in + plan matching ----------------------------------------------
await goto('#/plans');
await evaluate(`(() => {
  const inputs = document.querySelectorAll('input.input');
  inputs[0].value = 'I feel a strong craving at night';
  inputs[1].value = 'I start the 3-minute urge surf';
  inputs[2].value = 'craving, late-night';
})()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Save plan').click()`);
check('plan saved and listed', await waitFor(`document.querySelector('.plan-if')?.textContent.includes('strong craving')`));

await goto('#/checkin');
await evaluate(`(() => {
  const ranges = document.querySelectorAll('input[type=range]');
  const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); };
  set(ranges[0], 2);  // mood
  set(ranges[1], 8);  // craving
  set(ranges[2], 5);  // sleep
})()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Save check-in').click()`);
check('check-in saved summary appears', await waitFor(`document.body.textContent.includes('Saved. Thank you for noticing.')`));
check('matching if-then plan surfaces', await waitFor(`document.querySelector('.plan-then')?.textContent.includes('urge surf')`));
check('high craving offers the urge surf', await evaluate(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Ride this wave now'))`));
await shot('checkin-saved');

// --- 4. Journal E2EE in the real browser ---------------------------------------
await goto('#/journal');
await evaluate(`(() => { document.querySelector('textarea').value = 'today was hard but I stayed'; })()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Seal and save').click()`);
check('journal entry saved', await waitFor(`document.querySelectorAll('.journal-card').length === 1`));
const stored = await evaluate(`localStorage.getItem('sponsor.state.v1')`);
check('storage holds ciphertext, not plaintext', stored.includes('today was hard') === false && stored.includes('ciphertext'));
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Read').click()`);
check('entry decrypts on demand', await waitFor(`document.querySelector('.journal-text')?.textContent === 'today was hard but I stayed'`));
await shot('journal');

// --- 5. Talk: on-device crisis screen before any network -----------------------
await goto('#/talk');
await evaluate(`(() => { document.querySelector('textarea').value = 'I am going to kill myself'; })()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Send').click()`);
check('talk crisis short-circuits deterministically', await waitFor(`document.querySelector('.crisis-headline')?.textContent.includes('glad you told me')`));
await evaluate(`(() => { document.querySelector('textarea').value = 'I had a hard day'; })()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Send').click()`);
check('no-consent talk stays on device with reflection', await waitFor(`document.body.textContent.includes('AI coaching is off')`));
await shot('talk');

// --- 6. Meetings: on-device filtering ------------------------------------------
await goto('#/meetings');
check('meetings list renders from sample directory', await waitFor(`document.querySelectorAll('.meeting-card').length >= 5`));
await evaluate(`[...document.querySelectorAll('.chip')].find(c => c.textContent === 'SMART').click()`);
check('org filter works on-device', await evaluate(`[...document.querySelectorAll('.meeting-card')].every(c => c.textContent.includes('SMART'))`));

// --- 7. PIN lock, lock-screen SOS bypass, duress wipe ----------------------------
await goto('#/settings');
await evaluate(`(() => {
  const inputs = [...document.querySelectorAll('input[type=password]')];
  const pin = inputs.find(i => i.placeholder.includes('New PIN'));
  const duress = inputs.find(i => i.placeholder.includes('Duress'));
  pin.value = '4321'; duress.value = '9999';
})()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Set PIN').click()`);
check('PIN set confirmation', await waitFor(`document.body.textContent.includes('PIN set')`));

await goto();
check('reload lands on PIN lock', await waitFor(`!!document.querySelector('.pin-pad')`));
await shot('lock');
// Wrong PIN.
await evaluate(`(() => { for (const d of ['0','0','0','0']) [...document.querySelectorAll('.pin-key')].find(k => k.textContent === d).click(); })()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Unlock').click()`);
check('wrong PIN rejected gently', await waitFor(`document.querySelector('.lock-message')?.textContent.includes('Not quite')`));
// SOS bypass from lock screen.
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Get help now')).click()`);
check('SOS reachable without PIN', await waitFor(`document.querySelectorAll('.chip-sos').length === 6`));
// Back to lock by navigating elsewhere.
await goto('#/journal');
check('private screens re-lock after emergency bypass', await waitFor(`!!document.querySelector('.pin-pad')`));
// Duress PIN: silent wipe.
await evaluate(`(() => { for (const d of ['9','9','9','9']) [...document.querySelectorAll('.pin-key')].find(k => k.textContent === d).click(); })()`);
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Unlock').click()`);
check('duress PIN opens the app (indistinguishable)', await waitFor(`!!document.querySelector('.greeting')`));
const afterDuress = await evaluate(`localStorage.getItem('sponsor.state.v1')`);
check('duress silently wiped all data', afterDuress === null || (JSON.parse(afterDuress).journal.length === 0 && JSON.parse(afterDuress).checkins.length === 0 && JSON.parse(afterDuress).pin === null));

// --- 8. Offline-first via service worker ----------------------------------------
await goto();
const swReady = await waitFor(`navigator.serviceWorker?.ready.then(() => true)`, 10000);
check('service worker activated', swReady);
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
await send('Page.reload');
await sleep(1500);
check('app loads fully offline', await waitFor(`document.querySelectorAll('.action').length === 4`, 10000));
await goto('#/sos');
check('SOS works offline', await waitFor(`document.querySelectorAll('.chip-sos').length === 6`, 10000));
await shot('offline-sos');
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

// --- 9. Console cleanliness -------------------------------------------------------
check('no uncaught page errors', consoleErrors.length === 0, consoleErrors.join(' | '));

console.log(`\nE2E: ${passed} passed, ${failed} failed (screenshots: ${SHOTS})`);
ws.close();
process.exit(failed > 0 ? 1 : 0);
