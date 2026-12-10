/**
 * Bootstrap. The service worker makes the app offline-first after the first
 * visit; it is registered only in secure contexts (localhost counts).
 */

import { startApp } from './app.ts';

const root = document.getElementById('app');
if (root) {
  startApp(root, localStorage);
}

if (
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Offline caching is an enhancement; the app works without it.
  });
}
