/**
 * Meeting finder. The directory is public data bundled with the app; the
 * user's position is used ONCE, in memory, to filter it — never stored, never
 * sent (doc 02 / P0-1). Denying location is a first-class path, not an error.
 */

import { findMeetings } from '@sponsor/domain';
import type { MeetingResult } from '@sponsor/domain';
import { DEMO_CENTER, MEETINGS_SAMPLE } from '../data/meetings.ts';
import { toggleSavedMeeting } from '../state.ts';
import { card, h, primaryButton, quietButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

const ORGS = ['All', 'AA', 'NA', 'SMART', 'CR', 'Refuge'];

export function renderMeetings(ctx: AppContext): HTMLElement {
  let org = 'All';
  let results: MeetingResult[] = findMeetings(MEETINGS_SAMPLE, {
    center: DEMO_CENTER,
    radiusKm: 25,
    limit: 10,
  });
  let note = 'Showing the sample area. Tap "Near me" to use your position — it stays on this device.';

  const noteLine = h('p', { class: 'hint', text: note });
  const listHost = h('div', { class: 'stack-sm' });

  function paint(): void {
    const filtered = org === 'All' ? results : results.filter((meeting) => meeting.org === org);
    const cards: (Node | string)[] = filtered.map((meeting) =>
      h(
        'div',
        { class: 'card meeting-card' },
        h('p', { class: 'meeting-name', text: meeting.name }),
        h('p', { class: 'hint', text: `${meeting.org} · ${(meeting.distanceM / 1_000).toFixed(1)} km` }),
        meeting.schedule && meeting.schedule.length > 0
          ? h('p', { class: 'hint', text: meeting.schedule.join(' · ') })
          : null,
        quietButton(
          ctx.state.savedMeetingIds.includes(meeting.id) ? 'Saved ✓' : 'Save',
          () => ctx.update((current) => toggleSavedMeeting(current, meeting.id)),
        ),
      ),
    );
    if (filtered.length === 0) cards.push(h('p', { class: 'hint', text: 'Nothing matches that filter nearby.' }));
    listHost.replaceChildren(...cards);
  }

  function nearMe(): void {
    if (!('geolocation' in navigator)) {
      note = 'Location is not available here. Showing the sample area instead.';
      noteLine.textContent = note;
      return;
    }
    noteLine.textContent = 'Asking your device for a one-time position…';
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // In-memory only: no persistence, no network. The filter is the shared
        // domain package, identical to what the native shell will run.
        results = findMeetings(MEETINGS_SAMPLE, {
          center: { lat: position.coords.latitude, lng: position.coords.longitude },
          radiusKm: 50,
          limit: 10,
        });
        note = 'Filtered on your device. Your position was not saved or sent anywhere.';
        noteLine.textContent = note;
        paint();
      },
      () => {
        note = 'Location was declined or unavailable — no problem. Showing the sample area.';
        noteLine.textContent = note;
        paint();
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  }

  const chips = h(
    'div',
    { class: 'chip-row' },
    ...ORGS.map((name) =>
      h('button', {
        class: `chip${name === org ? ' chip-active' : ''}`,
        type: 'button',
        text: name,
        onclick: (event) => {
          org = name;
          for (const chip of chips.children) chip.classList.remove('chip-active');
          (event.currentTarget as HTMLElement).classList.add('chip-active');
          paint();
        },
      }),
    ),
  );

  paint();
  return h(
    'div',
    { class: 'stack' },
    h('h1', { class: 'page-title', text: 'Meetings' }),
    h('p', { class: 'hint', text: 'Sample directory for the reference app. A production build syncs real public listings.' }),
    primaryButton('Find meetings near me', nearMe),
    noteLine,
    chips,
    listHost,
    card('Saved meetings',
      ctx.state.savedMeetingIds.length === 0
        ? h('p', { class: 'hint', text: 'Nothing saved yet.' })
        : h('ul', { class: 'plain-list' },
            ...MEETINGS_SAMPLE.filter((meeting) => ctx.state.savedMeetingIds.includes(meeting.id)).map((meeting) =>
              h('li', { text: `${meeting.name} (${meeting.org})` })))),
  );
}
