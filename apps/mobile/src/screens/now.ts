/**
 * "Now" — the one-handed home screen. Big targets, calm copy, the plan the
 * user wrote when calm surfaced exactly when it matters.
 */

import { matchPlans } from '@sponsor/domain';
import { situationTags } from '../state.ts';
import { card, fmtDate, greeting, h, primaryButton, quietButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

export function renderNow(ctx: AppContext): HTMLElement {
  const { state } = ctx;
  const hour = new Date().getHours();
  const latest = state.checkins.at(-1);
  const tags = situationTags(latest, hour);
  const matched = matchPlans(state.plans, tags).slice(0, 2);
  const reasons = state.safetyPlan.reasons.filter(Boolean);

  const actions = h(
    'div',
    { class: 'action-grid' },
    h('button', { class: 'action action-accent', type: 'button', onclick: () => ctx.navigate('urge') },
      h('strong', { text: 'Ride out a craving' }), h('span', { text: '3-minute urge surf' })),
    h('button', { class: 'action', type: 'button', onclick: () => ctx.navigate('checkin') },
      h('strong', { text: 'Check in' }), h('span', { text: 'Mood, craving, HALT' })),
    h('button', { class: 'action', type: 'button', onclick: () => ctx.navigate('talk') },
      h('strong', { text: 'Talk it through' }), h('span', { text: 'Private coaching' })),
    h('button', { class: 'action', type: 'button', onclick: () => ctx.navigate('meetings') },
      h('strong', { text: 'Find a meeting' }), h('span', { text: 'On-device search' })),
  );

  const children: (Node | string)[] = [
    h('p', { class: 'greeting', text: greeting(hour, state.settings.discreet) }),
    h('p', { class: 'hint', text: 'One day at a time is a whole strategy.' }),
    actions,
  ];

  if (matched.length > 0) {
    children.push(
      card(
        'Your plan for right now',
        ...matched.map((plan) =>
          h('div', { class: 'plan-match' },
            h('p', { class: 'plan-if', text: `If ${plan.ifText}` }),
            h('p', { class: 'plan-then', text: `Then ${plan.thenText}` })),
        ),
        h('p', { class: 'hint', text: 'You wrote this when things were calmer. It still counts.' }),
      ),
    );
  } else if (state.plans.length === 0) {
    children.push(
      card(
        'Make a plan before you need it',
        h('p', { text: 'An if-then plan is one sentence you write now, so the decision is already made later.' }),
        primaryButton('Write my first plan', () => ctx.navigate('plans')),
      ),
    );
  }

  if (reasons.length > 0) {
    children.push(
      card('What you are protecting', h('ul', { class: 'plain-list' }, ...reasons.map((reason) => h('li', { text: reason })))),
    );
  }

  if (latest) {
    children.push(
      h('p', { class: 'hint', text: `Last check-in ${fmtDate(latest.ts)} · mood ${latest.mood}/5 · craving ${latest.craving}/10` }),
    );
  }

  children.push(
    h('div', { class: 'row' },
      quietButton('Safety plan', () => ctx.navigate('safety')),
      quietButton('Journal', () => ctx.navigate('journal'))),
  );

  return h('div', { class: 'stack' }, ...children);
}
