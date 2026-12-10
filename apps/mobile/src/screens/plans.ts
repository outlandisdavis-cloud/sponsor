/**
 * If-then plans. Validation and matching come from the shared domain engine,
 * so the app, the AI, and the geofence all agree on what a plan matches.
 */

import { addPlan, removePlan, togglePlan } from '../state.ts';
import { card, h, primaryButton, quietButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

export function renderPlans(ctx: AppContext): HTMLElement {
  const { state } = ctx;
  const errors = h('p', { class: 'errors', role: 'alert' });

  const ifInput = h('input', { class: 'input', type: 'text', placeholder: 'I drive past the bar on my way home', 'aria-label': 'If (the trigger)', maxlength: '200' });
  const thenInput = h('input', { class: 'input', type: 'text', placeholder: 'I call Sam and keep driving', 'aria-label': 'Then (the commitment)', maxlength: '200' });
  const tagsInput = h('input', { class: 'input', type: 'text', placeholder: 'driving, evening (comma separated)', 'aria-label': 'Tags', maxlength: '200' });

  const list = h(
    'div',
    { class: 'stack-sm' },
    ...state.plans.map((plan) =>
      h(
        'div',
        { class: `card plan-card${plan.active ? '' : ' plan-inactive'}` },
        h('p', { class: 'plan-if', text: `If ${plan.ifText}` }),
        h('p', { class: 'plan-then', text: `Then ${plan.thenText}` }),
        plan.tags.length > 0 ? h('p', { class: 'hint', text: plan.tags.join(' · ') }) : null,
        h('div', { class: 'row' },
          quietButton(plan.active ? 'Pause' : 'Activate', () => ctx.update((current) => togglePlan(current, plan.id))),
          quietButton('Delete', () => ctx.update((current) => removePlan(current, plan.id)))),
      ),
    ),
  );

  return h(
    'div',
    { class: 'stack' },
    h('h1', { class: 'page-title', text: 'If-then plans' }),
    h('p', { class: 'hint', text: 'Decide now, while it is calm. The plan shows up when the trigger does.' }),
    state.plans.length === 0 ? h('p', { class: 'hint', text: 'No plans yet. One sentence is enough.' }) : list,
    card(
      'Write a plan',
      h('label', { class: 'field-label' }, 'If…', ifInput),
      h('label', { class: 'field-label' }, 'Then…', thenInput),
      h('label', { class: 'field-label' }, 'Tags (when should it surface?)', tagsInput),
      errors,
      primaryButton('Save plan', () => {
        const tags = tagsInput.value.split(',').map((tag) => tag.trim()).filter(Boolean);
        const result = addPlan(ctx.state, {
          id: crypto.randomUUID(),
          ifText: ifInput.value,
          thenText: thenInput.value,
          tags,
        });
        if (!result.ok) {
          errors.textContent = result.errors.join(' · ');
          return;
        }
        ctx.update(() => result.state);
      }),
    ),
  );
}
