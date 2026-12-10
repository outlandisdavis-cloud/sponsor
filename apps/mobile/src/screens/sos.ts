/**
 * SOS. Every word shown here is deterministic — built by the shared crisis
 * router, never by a model, never by the network. Free text is screened ON
 * DEVICE (tier 0) before anything else happens. This screen works in airplane
 * mode, from the lock screen, at 2 a.m.
 */

import { buildCrisisResponse, screenCrisis } from '@sponsor/domain';
import type { CrisisResponse, CrisisSignal } from '@sponsor/domain';
import { addCraving } from '../state.ts';
import { skillById } from '../skills.ts';
import { card, h, primaryButton, quietButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

const SIGNAL_CHOICES: { label: string; signal: CrisisSignal }[] = [
  { label: 'I might use', signal: 'imminent_use' },
  { label: 'I used', signal: 'lapse' },
  { label: 'I am thinking about suicide', signal: 'suicide' },
  { label: 'Overdose risk', signal: 'overdose' },
  { label: 'Withdrawal symptoms', signal: 'withdrawal' },
  { label: 'Someone may get hurt', signal: 'violence' },
];

const REGION_OPTIONS = ['US', 'CA', 'GB', 'AU', 'EU', 'INTL'] as const;

function resourceHref(resource: CrisisResponse['resources'][number]): string {
  if (resource.kind === 'call') return `tel:${resource.value.replace(/[^0-9+]/g, '')}`;
  if (resource.kind === 'text') {
    const number = resource.value.match(/\d{5,6}/)?.[0] ?? '';
    return `sms:${number}?body=HOME`;
  }
  return resource.value;
}

/** The deterministic crisis card. Shared with the Talk screen. */
export function crisisCard(ctx: AppContext, response: CrisisResponse): HTMLElement {
  const resourceLinks = response.resources.map((resource) =>
    h('a', {
      class: `btn ${resource.kind === 'call' ? 'btn-primary' : 'btn-quiet'} resource-link`,
      href: resourceHref(resource),
      text: `${resource.label} — ${resource.value}`,
    }),
  );

  const actionButtons = response.actions.map((action) => {
    switch (action.id) {
      case 'start_urge_surf':
        return primaryButton(action.label, () => ctx.navigate('urge'));
      case 'open_safety_plan':
        return quietButton(action.label, () => ctx.navigate('safety'));
      case 'leave_area':
        return quietButton(action.label, () => ctx.navigate('meetings'));
      case 'call_contact': {
        const person = ctx.state.safetyPlan.people.find((entry) => entry.phone);
        if (person) {
          return h('a', { class: 'btn btn-quiet', href: `tel:${person.phone.replace(/[^0-9+]/g, '')}`, text: `${action.label}: ${person.name}` });
        }
        return quietButton(action.label, () => ctx.navigate('safety'));
      }
      case 'log_lapse':
        return quietButton(action.label, () => {
          ctx.mutate((current) =>
            addCraving(current, { id: crypto.randomUUID(), ts: Date.now(), intensity: 8, outcome: 'used' }),
          );
          ctx.navigate('checkin');
        });
      case 'stay_with_me': {
        const grounding = skillById('grounding');
        return quietButton(action.label, () => {
          const host = document.getElementById('sos-detail');
          if (!host || !grounding) return;
          host.append(
            card('I am right here. Let us ground together.',
              h('ol', { class: 'plain-list' }, ...grounding.steps.map((step) => h('li', { text: step })))),
          );
        });
      }
      default:
        // call_crisis / text_crisis / call_emergency are the resource links above.
        return null;
    }
  });

  return h(
    'section',
    { class: 'card crisis-card', role: 'alert' },
    h('h2', { class: 'crisis-headline', text: response.headline }),
    h('ol', { class: 'crisis-steps' }, ...response.steps.map((step) => h('li', { text: step }))),
    h('div', { class: 'stack-sm' }, ...resourceLinks),
    h('div', { class: 'stack-sm' }, ...actionButtons.filter((node) => node !== null)),
    h('p', { class: 'hint', text: 'This guidance is fixed and reviewed. It is not medical advice; in an emergency, call emergency services.' }),
  );
}

export function renderSos(ctx: AppContext): HTMLElement {
  const detail = h('div', { id: 'sos-detail', class: 'stack' });

  const regionSelect = h(
    'select',
    {
      class: 'select',
      'aria-label': 'Your region (changes the phone numbers shown)',
      onchange: () => {
        const region = regionSelect.value as (typeof REGION_OPTIONS)[number];
        ctx.mutate((current) => ({ ...current, settings: { ...current.settings, region } }));
      },
    },
    ...REGION_OPTIONS.map((region) =>
      h('option', { value: region, selected: region === ctx.state.settings.region, text: region }),
    ),
  );

  const chips = h(
    'div',
    { class: 'chip-row' },
    ...SIGNAL_CHOICES.map((choice) =>
      h('button', {
        class: 'chip chip-sos',
        type: 'button',
        text: choice.label,
        onclick: () => {
          detail.replaceChildren(crisisCard(ctx, buildCrisisResponse(choice.signal, ctx.state.settings.region)));
        },
      }),
    ),
  );

  const textarea = h('textarea', {
    class: 'textarea',
    rows: '3',
    placeholder: 'Or type what is happening. It is screened on this device first.',
    'aria-label': 'What is happening',
  });

  const screenButton = primaryButton('Get guidance', () => {
    const text = textarea.value.trim();
    if (!text) return;
    const screen = screenCrisis(text);
    if (screen.signal) {
      detail.replaceChildren(crisisCard(ctx, buildCrisisResponse(screen.signal, ctx.state.settings.region)));
      return;
    }
    detail.replaceChildren(
      card(
        'Thank you for saying it.',
        h('p', { text: 'Nothing in what you wrote needs an emergency response right now. Two things that help:' }),
        h('div', { class: 'row' },
          primaryButton('Ride out a craving', () => ctx.navigate('urge')),
          quietButton('Talk it through', () => ctx.navigate('talk'))),
        h('p', { class: 'hint', text: 'If you feel unsafe at any point, tap one of the options above or call a crisis line.' }),
      ),
    );
  });

  return h(
    'div',
    { class: 'stack' },
    h('h1', { class: 'page-title', text: 'You reached out. That counts.' }),
    h('p', { class: 'hint', text: 'Pick what fits, or type. Everything here works offline.' }),
    h('label', { class: 'field-label' }, 'Region for phone numbers', regionSelect),
    chips,
    textarea,
    screenButton,
    detail,
  );
}
