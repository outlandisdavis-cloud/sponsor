/**
 * Settings: region, quiet hours, AI consent, discreet mode, optional sync,
 * PIN + duress PIN, export, and the panic wipe. Every privacy control is
 * explicit and off by default where it matters.
 */

import { createPinRecord, isValidPin } from '../pin.ts';
import { exportBundle, wipedState } from '../state.ts';
import { runSync } from '../sync.ts';
import { wipeStorage } from '../storage.ts';
import { card, h, primaryButton, quietButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

const REGIONS = ['US', 'CA', 'GB', 'AU', 'EU', 'INTL'] as const;

/** Survives re-renders: status messages set right before ctx.update(). */
let pinMessage = '';

export function renderSettings(ctx: AppContext): HTMLElement {
  const { settings } = ctx.state;
  const status = h('p', { class: 'hint', role: 'status' });

  // --- Region & quiet hours ------------------------------------------------
  const regionSelect = h(
    'select',
    { class: 'select', 'aria-label': 'Region', onchange: () => {
      const region = regionSelect.value as (typeof REGIONS)[number];
      ctx.update((current) => ({ ...current, settings: { ...current.settings, region } }));
    } },
    ...REGIONS.map((region) => h('option', { value: region, selected: region === settings.region, text: region })),
  );

  const quietEnabled = h('input', { type: 'checkbox', checked: settings.quietHours !== null, 'aria-label': 'Quiet hours enabled' });
  const quietStart = h('input', { class: 'input input-narrow', type: 'number', min: '0', max: '23', value: String(settings.quietHours?.startHour ?? 23), 'aria-label': 'Quiet hours start' });
  const quietEnd = h('input', { class: 'input input-narrow', type: 'number', min: '0', max: '23', value: String(settings.quietHours?.endHour ?? 7), 'aria-label': 'Quiet hours end' });
  quietEnabled.addEventListener('change', () => {
    ctx.update((current) => ({
      ...current,
      settings: {
        ...current.settings,
        quietHours: quietEnabled.checked
          ? { startHour: Number(quietStart.value) || 23, endHour: Number(quietEnd.value) || 7 }
          : null,
      },
    }));
  });

  // --- Consent & discreet mode ---------------------------------------------
  const aiToggle = h('input', { type: 'checkbox', checked: settings.aiConsent, 'aria-label': 'AI coaching consent' });
  aiToggle.addEventListener('change', () => {
    const granted = aiToggle.checked;
    ctx.update((current) => ({ ...current, settings: { ...current.settings, aiConsent: granted } }));
    // The server consent registry is the source of truth (doc 05): mirror the
    // local toggle so the gateway's live consent check agrees with the UI.
    const client = ctx.client();
    if (client) {
      void client.setConsent({ scope: 'ai_processing', granted, version: 'mobile-1' }).catch(() => {
        // Offline or unconfigured: the local gate still protects the user.
      });
    }
  });

  const discreetToggle = h('input', { type: 'checkbox', checked: settings.discreet, 'aria-label': 'Discreet mode' });
  discreetToggle.addEventListener('change', () => {
    ctx.update((current) => ({ ...current, settings: { ...current.settings, discreet: discreetToggle.checked } }));
  });

  // --- Sync ------------------------------------------------------------------
  const syncToggle = h('input', { type: 'checkbox', checked: settings.sync.enabled, 'aria-label': 'Sync enabled' });
  const baseUrlInput = h('input', { class: 'input', type: 'url', placeholder: 'https://api.example.com', value: settings.sync.baseUrl, 'aria-label': 'Server URL' });
  const tokenInput = h('input', { class: 'input', type: 'password', placeholder: 'Device token', value: settings.sync.token, 'aria-label': 'Device token' });
  const syncStatus = h('p', { class: 'hint', role: 'status' });

  function saveSyncFields(): void {
    ctx.mutate((current) => ({
      ...current,
      settings: {
        ...current.settings,
        sync: { ...current.settings.sync, enabled: syncToggle.checked, baseUrl: baseUrlInput.value.trim(), token: tokenInput.value.trim() },
      },
    }));
  }
  syncToggle.addEventListener('change', saveSyncFields);
  baseUrlInput.addEventListener('change', saveSyncFields);
  tokenInput.addEventListener('change', saveSyncFields);

  const syncButton = quietButton('Sync now', () => {
    void (async () => {
      saveSyncFields();
      const client = ctx.client();
      if (!client || !ctx.state.settings.sync.enabled) {
        syncStatus.textContent = 'Turn sync on and set a server URL and token first.';
        return;
      }
      syncStatus.textContent = 'Syncing…';
      const outcome = await runSync(client, ctx.state);
      ctx.mutate(() => outcome.state);
      syncStatus.textContent = outcome.error
        ? `Stopped: ${outcome.error}. Pushed ${outcome.pushed} item(s); a retry resumes where this left off.`
        : `Pushed ${outcome.pushed} item(s). Check-in times were coarsened to the hour; journal stayed sealed.`;
    })();
  });

  // --- PIN ---------------------------------------------------------------------
  const pinInput = h('input', { class: 'input', type: 'password', inputmode: 'numeric', placeholder: 'New PIN (4–8 digits)', 'aria-label': 'New PIN', maxlength: '8' });
  const duressInput = h('input', { class: 'input', type: 'password', inputmode: 'numeric', placeholder: 'Duress PIN (optional, wipes silently)', 'aria-label': 'Duress PIN', maxlength: '8' });
  const pinStatus = h('p', { class: 'hint', role: 'status', text: pinMessage });
  const setPinButton = quietButton(ctx.state.pin ? 'Change PIN' : 'Set PIN', () => {
    void (async () => {
      if (!isValidPin(pinInput.value)) {
        pinStatus.textContent = 'PIN must be 4–8 digits.';
        return;
      }
      try {
        const record = await createPinRecord(pinInput.value, duressInput.value || undefined);
        pinMessage = 'PIN set. SOS stays reachable without it.';
        ctx.update((current) => ({ ...current, pin: record }));
      } catch (error) {
        pinStatus.textContent = error instanceof Error ? error.message : 'Could not set PIN.';
      }
    })();
  });
  const removePinButton = quietButton('Remove PIN', () => {
    pinMessage = 'PIN removed.';
    ctx.update((current) => ({ ...current, pin: null }));
  });

  // --- Export & panic wipe -------------------------------------------------------
  const exportButton = quietButton('Export my data (JSON)', () => {
    const bundle = exportBundle(ctx.state);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = h('a', { href: url, download: 'sponsor-export.json' });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    status.textContent = 'Exported. Journal entries in the export are still sealed.';
  });

  const wipeButton = h('button', { class: 'btn btn-danger', type: 'button', text: 'Panic wipe — erase everything', onclick: () => {
    if (!window.confirm('Erase ALL local data, including the journal key? This cannot be undone.')) return;
    if (!window.confirm('Last check: erase everything now?')) return;
    wipeStorage(ctx.storage);
    ctx.update(() => wipedState());
    ctx.navigate('now');
  } });

  return h(
    'div',
    { class: 'stack' },
    h('h1', { class: 'page-title', text: 'Settings' }),
    card('Region', h('p', { class: 'hint', text: 'Sets the crisis numbers shown in SOS.' }), regionSelect),
    card('Quiet hours',
      h('label', { class: 'toggle-row' }, quietEnabled, h('span', { text: 'No nudges during quiet hours (SOS always works)' })),
      h('div', { class: 'row' }, quietStart, h('span', { class: 'hint', text: 'to' }), quietEnd)),
    card('AI coaching',
      h('label', { class: 'toggle-row' }, aiToggle, h('span', { text: 'Allow redacted messages to reach the AI gateway' })),
      h('p', { class: 'hint', text: 'Off by default. Crisis screening always runs on your device, consent or not.' })),
    card('Discreet mode',
      h('label', { class: 'toggle-row' }, discreetToggle, h('span', { text: 'Neutral title and install name ("Notes")' })),
      h('p', { class: 'hint', text: 'Notifications are already lock-screen safe. Reinstall after switching to change the home-screen name.' })),
    card('Sync (optional)',
      h('label', { class: 'toggle-row' }, syncToggle, h('span', { text: 'Back up check-ins and sealed journal to my server' })),
      baseUrlInput, tokenInput, syncButton, syncStatus,
      h('p', { class: 'hint', text: 'Off by default. Check-in times coarsened to the hour; journal never leaves sealed; coordinates never leave at all.' })),
    card('PIN lock',
      pinInput, duressInput, h('div', { class: 'row' }, setPinButton, ctx.state.pin ? removePinButton : null), pinStatus,
      h('p', { class: 'hint', text: 'The duress PIN opens a wiped, neutral app if someone forces you to unlock. SOS never needs a PIN.' })),
    card('Your data', exportButton,
      h('p', { class: 'hint', text: 'Local-first: everything works without a server. Export any time.' })),
    card('Panic wipe', wipeButton,
      h('p', { class: 'hint', text: 'Erases local data and the journal key. Sealed copies on a server become permanently unreadable.' })),
    status,
    h('p', { class: 'hint', text: 'Sponsor reference app · not medical advice · in an emergency call local emergency services.' }),
  );
}
