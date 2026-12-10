/**
 * More: the quiet corners of the app. Everything here is local-first.
 */

import { h } from '../ui.ts';
import type { AppContext } from '../app.ts';

const LINKS: { route: string; title: string; subtitle: string }[] = [
  { route: 'plans', title: 'If-then plans', subtitle: 'Decisions made when calm' },
  { route: 'journal', title: 'Journal', subtitle: 'Sealed on this device' },
  { route: 'meetings', title: 'Meetings', subtitle: 'On-device finder' },
  { route: 'safety', title: 'Safety plan', subtitle: 'Warning signs, people, reasons' },
  { route: 'settings', title: 'Settings', subtitle: 'Region, privacy, PIN, sync, wipe' },
];

export function renderMore(ctx: AppContext): HTMLElement {
  return h(
    'div',
    { class: 'stack' },
    h('h1', { class: 'page-title', text: 'More' }),
    ...LINKS.map((link) =>
      h('a', { class: 'card link-card', href: `#/${link.route}` },
        h('strong', { text: link.title }),
        h('span', { class: 'hint', text: link.subtitle }))),
    h('p', { class: 'hint', text: 'Sponsor is a companion, not a clinician. In an emergency, call local emergency services.' }),
  );
}
