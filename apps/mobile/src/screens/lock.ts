/**
 * PIN lock. Safety decisions:
 *   - SOS is always reachable WITHOUT the PIN (crisis help is never gated).
 *   - The duress PIN wipes silently and opens a fresh, neutral app.
 *   - Failures back off; the message never reveals whether a duress PIN exists.
 */

import { wipedState } from '../state.ts';
import { backoffMs, verifyPin } from '../pin.ts';
import { wipeStorage } from '../storage.ts';
import { h } from '../ui.ts';
import type { AppContext } from '../app.ts';

export interface LockHandlers {
  onUnlock(): void;
  onDuress(): void;
  onEmergency(): void;
}

export function renderLock(ctx: AppContext, handlers: LockHandlers): HTMLElement {
  let entry = '';
  let failures = 0;
  let lastFailureAt: number | null = null;
  let busy = false;

  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' });
  const message = h('p', { class: 'lock-message', role: 'alert' });

  function paintDots(): void {
    dots.textContent = '●'.repeat(entry.length) + '○'.repeat(Math.max(0, 4 - entry.length));
  }

  async function submit(): Promise<void> {
    const record = ctx.state.pin;
    if (!record || busy || entry.length < 4) return;
    busy = true;
    const result = await verifyPin(record, entry, failures, Date.now(), lastFailureAt);
    busy = false;
    entry = '';
    paintDots();

    if (result === 'unlock') {
      handlers.onUnlock();
      return;
    }
    if (result === 'duress') {
      wipeStorage(ctx.storage);
      ctx.mutate(() => wipedState());
      handlers.onDuress();
      return;
    }
    if (result === 'backoff') {
      const wait = Math.ceil(backoffMs(failures) / 1_000);
      message.textContent = `Too many tries. Wait about ${wait} seconds, or get help now below.`;
      return;
    }
    failures += 1;
    lastFailureAt = Date.now();
    message.textContent = 'Not quite. Take a breath and try again.';
  }

  const pad = h('div', { class: 'pin-pad' });
  for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'Del']) {
    if (digit === '') {
      pad.append(h('span'));
      continue;
    }
    pad.append(
      h('button', {
        class: 'pin-key',
        type: 'button',
        'aria-label': digit === 'Del' ? 'Delete' : digit,
        text: digit,
        onclick: () => {
          message.textContent = '';
          if (digit === 'Del') entry = entry.slice(0, -1);
          else if (entry.length < 8) entry += digit;
          paintDots();
        },
      }),
    );
  }

  paintDots();
  return h(
    'div',
    { class: 'lock' },
    h('h1', { class: 'lock-title', text: ctx.state.settings.discreet ? 'Notes' : 'Sponsor' }),
    h('p', { class: 'hint', text: 'Enter your PIN' }),
    dots,
    message,
    pad,
    h('button', { class: 'btn btn-primary pin-unlock', type: 'button', text: 'Unlock', onclick: () => void submit() }),
    h('button', {
      class: 'btn btn-sos lock-emergency',
      type: 'button',
      text: 'Get help now — no PIN needed',
      onclick: handlers.onEmergency,
    }),
  );
}
