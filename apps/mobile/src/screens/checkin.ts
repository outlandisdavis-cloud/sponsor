/**
 * Check-in: mood, craving, sleep, HALT. Sliders with big targets. After
 * saving, the shared plan engine surfaces the if-then plans that match this
 * exact situation. No streaks, no scores that judge.
 */

import { matchPlans } from '@sponsor/domain';
import { addCheckin, situationTags } from '../state.ts';
import type { Halt } from '../state.ts';
import { card, fmtDate, h, primaryButton, sliderRow } from '../ui.ts';
import type { AppContext } from '../app.ts';

export function renderCheckin(ctx: AppContext): HTMLElement {
  const { state } = ctx;
  const latest = state.checkins.at(-1);
  const fresh = latest !== undefined && Date.now() - latest.ts < 60_000;

  let mood = 3;
  let craving = 0;
  let sleepHours = 7;
  const halt: Halt = { hungry: 1, angry: 1, lonely: 1, tired: 1 };

  const children: (Node | string)[] = [h('h1', { class: 'page-title', text: 'Check in' })];

  if (latest && fresh) {
    const tags = situationTags(latest, new Date().getHours());
    const matched = matchPlans(state.plans, tags).slice(0, 3);
    children.push(
      card(
        'Saved. Thank you for noticing.',
        h('p', { text: `Mood ${latest.mood}/5 · craving ${latest.craving}/10 · sleep ${latest.sleepHours}h` }),
        ...(matched.length > 0
          ? matched.map((plan) =>
              h('div', { class: 'plan-match' },
                h('p', { class: 'plan-if', text: `If ${plan.ifText}` }),
                h('p', { class: 'plan-then', text: `Then ${plan.thenText}` })))
          : [h('p', { class: 'hint', text: 'No plans match this situation yet. Writing one now is a strong move.' })]),
        latest.craving >= 7
          ? primaryButton('Ride this wave now (3 min)', () => ctx.navigate('urge'))
          : primaryButton('Done', () => ctx.navigate('now')),
      ),
    );
  }

  children.push(
    card(
      fresh ? 'Check in again' : 'How is it right now?',
      sliderRow('Mood', 1, 5, 1, mood, (value) => (mood = value), '1 = heavy, 5 = good'),
      sliderRow('Craving', 0, 10, 1, craving, (value) => (craving = value), '0 = none, 10 = strongest'),
      sliderRow('Sleep (hours)', 0, 12, 0.5, sleepHours, (value) => (sleepHours = value)),
      h('p', { class: 'section-label', text: 'HALT — the four quiet triggers' }),
      sliderRow('Hungry', 1, 5, 1, halt.hungry, (value) => (halt.hungry = value)),
      sliderRow('Angry', 1, 5, 1, halt.angry, (value) => (halt.angry = value)),
      sliderRow('Lonely', 1, 5, 1, halt.lonely, (value) => (halt.lonely = value)),
      sliderRow('Tired', 1, 5, 1, halt.tired, (value) => (halt.tired = value)),
      primaryButton('Save check-in', () => {
        ctx.update((current) =>
          addCheckin(current, {
            id: crypto.randomUUID(),
            ts: Date.now(),
            mood,
            craving,
            sleepHours,
            halt: { ...halt },
          }),
        );
        ctx.toast('checkin_reminder');
      }),
      h('p', { class: 'hint', text: 'Stays on this device unless you turn on sync in Settings.' }),
    ),
  );

  if (latest && !fresh) {
    children.push(h('p', { class: 'hint', text: `Last check-in ${fmtDate(latest.ts)}` }));
  }

  return h('div', { class: 'stack' }, ...children);
}
