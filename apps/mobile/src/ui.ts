/**
 * Minimal DOM helpers. No framework: the app ships zero runtime dependencies.
 * All safety copy comes from the shared domain packages, never hand-written
 * here (doc 07 P0-4).
 */

import { composeNotification, shouldDeliver } from '@sponsor/domain';
import type { NotificationKind } from '@sponsor/domain';
import type { Settings } from './state.ts';

type Attrs = Record<string, string | boolean | number | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2), value as EventListener);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function clear(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function card(title: string, ...children: (Node | string)[]): HTMLElement {
  return h('section', { class: 'card' }, h('h2', { class: 'card-title', text: title }), ...children);
}

export function primaryButton(label: string, onClick: () => void): HTMLButtonElement {
  return h('button', { class: 'btn btn-primary', type: 'button', onclick: onClick, text: label });
}

export function quietButton(label: string, onClick: () => void): HTMLButtonElement {
  return h('button', { class: 'btn btn-quiet', type: 'button', onclick: onClick, text: label });
}

export function sliderRow(
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
  onInput: (value: number) => void,
  hint?: string,
): HTMLElement {
  const output = h('output', { class: 'slider-value', text: String(value) });
  const input = h('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    value: String(value),
    'aria-label': label,
    oninput: () => {
      output.textContent = input.value;
      onInput(Number(input.value));
    },
  });
  return h(
    'label',
    { class: 'slider-row' },
    h('span', { class: 'slider-label', text: label }),
    input,
    output,
    hint ? h('span', { class: 'hint', text: hint }) : null,
  );
}

/**
 * Discreet in-app banner. Content is composed ONLY from the approved library
 * and gated by quiet hours — the same rules as a lock-screen push.
 */
export function toast(kind: NotificationKind, settings: Settings, sosActive = false): void {
  const draft = composeNotification(kind);
  const allowed = shouldDeliver(draft, {
    localHour: new Date().getHours(),
    quietHours: settings.quietHours,
    sosActive,
  });
  if (!allowed) return;
  const host = document.getElementById('toast-host');
  if (!host) return;
  const banner = h(
    'div',
    { class: 'toast', role: 'status' },
    h('strong', { text: draft.title }),
    h('span', { text: draft.body }),
  );
  host.append(banner);
  setTimeout(() => banner.remove(), 4_000);
}

export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function greeting(hour: number, discreet: boolean): string {
  if (discreet) return 'Welcome back';
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}
