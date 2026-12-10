/**
 * Talk. Order of operations is the safety contract (doc 03):
 *   1. Tier-0 crisis screen ON DEVICE — before any network call.
 *   2. Consent gate — AI is off until the user turns it on.
 *   3. Only then the gateway, which redacts PII and guards output.
 * Offline or unconsented, the user still gets a vetted reflection, never an
 * error page and never silence.
 */

import { buildCrisisResponse, screenCrisis } from '@sponsor/domain';
import type { CrisisResponse } from '@sponsor/domain';
import { reflectionPrompt } from '../skills.ts';
import { crisisCard } from './sos.ts';
import { fmtDate, h, primaryButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

interface Turn {
  role: 'user' | 'sponsor';
  text?: string;
  crisis?: CrisisResponse;
  consentPrompt?: boolean;
  ts: number;
}

/** Session transcript: lives in memory only, never persisted, never synced. */
let transcript: Turn[] = [];

export function renderTalk(ctx: AppContext): HTMLElement {
  const list = h('div', { class: 'chat' });
  const input = h('textarea', {
    class: 'textarea',
    rows: '2',
    placeholder: 'Say what is going on…',
    'aria-label': 'Message',
  });
  const sendButton = primaryButton('Send', () => void send());
  let busy = false;

  function paintTurn(turn: Turn): HTMLElement {
    if (turn.crisis) {
      return h('div', { class: 'turn turn-sponsor' }, crisisCard(ctx, turn.crisis));
    }
    const bubble = h('div', { class: `turn turn-${turn.role}` }, h('p', { text: turn.text ?? '' }));
    if (turn.consentPrompt) {
      bubble.append(
        primaryButton('Turn on AI coaching', () => {
          ctx.update((current) => ({
            ...current,
            settings: { ...current.settings, aiConsent: true },
          }));
          const client = ctx.client();
          if (client) {
            void client.setConsent({ scope: 'ai_processing', granted: true, version: 'mobile-1' }).catch(() => {});
          }
        }),
        h('p', { class: 'hint', text: 'Messages route through the privacy gateway: names and numbers redacted, crisis handled on your device, nothing logged.' }),
      );
    }
    return bubble;
  }

  function paint(): void {
    list.replaceChildren(...transcript.map(paintTurn));
    list.scrollTop = list.scrollHeight;
  }

  function push(turn: Turn): void {
    transcript.push(turn);
    list.append(paintTurn(turn));
    list.scrollTop = list.scrollHeight;
  }

  async function send(): Promise<void> {
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    push({ role: 'user', text, ts: Date.now() });

    // 1. On-device crisis screen. A crisis never touches the network.
    const screen = screenCrisis(text);
    if (screen.signal) {
      push({ role: 'sponsor', crisis: buildCrisisResponse(screen.signal, ctx.state.settings.region), ts: Date.now() });
      return;
    }

    // 2. Consent gate.
    if (!ctx.state.settings.aiConsent) {
      push({
        role: 'sponsor',
        text: `AI coaching is off, so nothing you wrote left this device. Something that works right now: ${reflectionPrompt(Date.now())}`,
        consentPrompt: true,
        ts: Date.now(),
      });
      return;
    }

    // 3. Gateway, or a graceful offline fallback.
    const client = ctx.client();
    if (!client) {
      push({
        role: 'sponsor',
        text: `No server is configured, so this stays on-device. Try this: ${reflectionPrompt(Date.now())} Or start a 3-minute urge surf from the Now tab.`,
        ts: Date.now(),
      });
      return;
    }

    busy = true;
    sendButton.disabled = true;
    const pending = h('div', { class: 'turn turn-sponsor' }, h('p', { class: 'hint', text: '…' }));
    list.append(pending);
    try {
      const result = await client.coach({ message: text, region: ctx.state.settings.region });
      pending.remove();
      if (result.kind === 'reply') {
        push({ role: 'sponsor', text: result.text, ts: Date.now() });
      } else if (result.kind === 'crisis') {
        push({ role: 'sponsor', crisis: result.response, ts: Date.now() });
      } else {
        push({ role: 'sponsor', text: result.message, ts: Date.now() });
      }
    } catch {
      pending.remove();
      push({
        role: 'sponsor',
        text: `The connection failed, so nothing was sent twice. While it is down: ${reflectionPrompt(Date.now())}`,
        ts: Date.now(),
      });
    } finally {
      busy = false;
      sendButton.disabled = false;
    }
  }

  paint();
  return h(
    'div',
    { class: 'stack talk-stack' },
    h('h1', { class: 'page-title', text: 'Talk it through' }),
    h('p', { class: 'hint', text: ctx.state.settings.aiConsent
      ? 'AI is on. Crisis language is always handled on your device first.'
      : 'AI is off. Everything stays on this device.' }),
    list,
    input,
    sendButton,
    h('p', { class: 'hint', text: `Not a clinician. In an emergency, use SOS or call local emergency services. ${fmtDate(Date.now())}` }),
  );
}
