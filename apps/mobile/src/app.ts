/**
 * App shell: state container, hash router, bottom navigation, PIN gate.
 * Screens are pure-ish functions (ctx) => HTMLElement; all decisions live in
 * the shared packages and the tested state modules.
 */

import { createClient } from '@sponsor/api-client';
import type { SponsorClient } from '@sponsor/api-client';
import { loadState, saveState } from './storage.ts';
import type { StorageLike } from './storage.ts';
import type { AppState } from './state.ts';
import { h, clear, toast } from './ui.ts';
import type { NotificationKind } from '@sponsor/domain';
import { renderLock } from './screens/lock.ts';
import { renderNow } from './screens/now.ts';
import { renderCheckin } from './screens/checkin.ts';
import { renderSos } from './screens/sos.ts';
import { renderUrge } from './screens/urge.ts';
import { renderPlans } from './screens/plans.ts';
import { renderJournal } from './screens/journal.ts';
import { renderMeetings } from './screens/meetings.ts';
import { renderTalk } from './screens/talk.ts';
import { renderMore } from './screens/more.ts';
import { renderSafety } from './screens/safety.ts';
import { renderSettings } from './screens/settings.ts';

export interface AppContext {
  state: AppState;
  storage: StorageLike;
  /** Apply a transition, persist, re-render. */
  update(fn: (state: AppState) => AppState): void;
  /** Apply a transition and persist WITHOUT re-rendering (screen owns its DOM). */
  mutate(fn: (state: AppState) => AppState): void;
  navigate(route: string): void;
  toast(kind: NotificationKind, sosActive?: boolean): void;
  /** Null when no server is configured; the app works fully without it. */
  client(): SponsorClient | null;
  /** SOS is reachable from the lock screen; this bypasses the PIN once. */
  emergencyBypass: boolean;
}

type Screen = (ctx: AppContext) => HTMLElement;

const ROUTES: Record<string, Screen> = {
  now: renderNow,
  checkin: renderCheckin,
  sos: renderSos,
  urge: renderUrge,
  plans: renderPlans,
  journal: renderJournal,
  meetings: renderMeetings,
  talk: renderTalk,
  more: renderMore,
  safety: renderSafety,
  settings: renderSettings,
};

const TABS: { route: string; label: string }[] = [
  { route: 'now', label: 'Now' },
  { route: 'checkin', label: 'Check-in' },
  { route: 'sos', label: 'SOS' },
  { route: 'talk', label: 'Talk' },
  { route: 'more', label: 'More' },
];

export function applyDiscreet(state: AppState): void {
  document.title = state.settings.discreet ? 'Notes' : 'Sponsor';
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifest) {
    manifest.href = state.settings.discreet ? '/manifest-discreet.webmanifest' : '/manifest.webmanifest';
  }
}

function currentRoute(): string {
  const hash = location.hash.replace(/^#\/?/, '');
  return hash in ROUTES ? hash : 'now';
}

export function startApp(root: HTMLElement, storage: StorageLike): void {
  let state = loadState(storage);
  let emergencyBypass = false;
  let locked = state.pin !== null;

  const content = h('main', { id: 'screen', class: 'screen' });
  const nav = h('nav', { class: 'tabbar', 'aria-label': 'Main' });
  const toastHost = h('div', { id: 'toast-host', class: 'toast-host', 'aria-live': 'polite' });
  clear(root);
  root.append(content, nav, toastHost);

  const ctx: AppContext = {
    get state() {
      return state;
    },
    storage,
    update(fn) {
      state = fn(state);
      saveState(storage, state);
      applyDiscreet(state);
      render();
    },
    mutate(fn) {
      state = fn(state);
      saveState(storage, state);
    },
    navigate(route) {
      if (location.hash === `#/${route}`) render();
      else location.hash = `#/${route}`;
    },
    toast(kind, sosActive = false) {
      toast(kind, state.settings, sosActive);
    },
    client() {
      const { baseUrl, token } = state.settings.sync;
      if (!baseUrl || !token) return null;
      return createClient({ baseUrl, token });
    },
    get emergencyBypass() {
      return emergencyBypass;
    },
  };

  function renderNav(): void {
    clear(nav);
    const active = currentRoute();
    for (const tab of TABS) {
      const isActive = tab.route === active || (tab.route === 'more' && ['journal', 'meetings', 'plans', 'safety', 'settings', 'urge'].includes(active));
      nav.append(
        h(
          'a',
          {
            class: `tab${tab.route === 'sos' ? ' tab-sos' : ''}${isActive ? ' tab-active' : ''}`,
            href: `#/${tab.route}`,
            'aria-current': isActive ? 'page' : 'false',
            text: tab.label,
          },
        ),
      );
    }
  }

  function render(): void {
    applyDiscreet(state);
    if (locked && !emergencyBypass && state.pin !== null) {
      nav.style.display = 'none';
      clear(content);
      content.append(
        renderLock(ctx, {
          onUnlock() {
            locked = false;
            emergencyBypass = false;
            render();
          },
          onDuress() {
            // Indistinguishable from a normal unlock. The wipe already happened.
            // Land on the neutral home screen, whatever route was open.
            locked = false;
            emergencyBypass = false;
            if (location.hash !== '#/now') location.hash = '#/now';
            render();
          },
          onEmergency() {
            emergencyBypass = true;
            location.hash = '#/sos';
            render();
          },
        }),
      );
      return;
    }
    nav.style.display = '';
    renderNav();
    const screen = ROUTES[currentRoute()] ?? renderNow;
    clear(content);
    content.append(screen(ctx));
    content.scrollTop = 0;
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', () => {
    // The emergency bypass covers the deterministic crisis flow (SOS, urge
    // surf, safety plan) so a locked phone can still get someone help. Any
    // other route re-locks: journal, talk, and settings stay PIN-protected.
    if (emergencyBypass && !['sos', 'urge', 'safety'].includes(currentRoute())) {
      emergencyBypass = false;
      if (state.pin !== null) locked = true;
    }
    render();
  });

  render();
}
