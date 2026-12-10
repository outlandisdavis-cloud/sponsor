/**
 * Safety plan (Stanley–Brown inspired, simplified). Written when calm,
 * reachable from SOS in one tap. Stored only on this device.
 */

import type { SafetyPlan } from '../state.ts';
import { card, h, primaryButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

function linesToArea(items: string[]): string {
  return items.join('\n');
}

function areaToLines(value: string): string[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 20);
}

export function renderSafety(ctx: AppContext): HTMLElement {
  const plan = ctx.state.safetyPlan;

  const warning = h('textarea', { class: 'textarea', rows: '3', 'aria-label': 'Warning signs', text: linesToArea(plan.warningSigns) });
  const coping = h('textarea', { class: 'textarea', rows: '3', 'aria-label': 'Coping strategies', text: linesToArea(plan.coping) });
  const places = h('textarea', { class: 'textarea', rows: '3', 'aria-label': 'Safe places', text: linesToArea(plan.places) });
  const reasons = h('textarea', { class: 'textarea', rows: '3', 'aria-label': 'Reasons to stay', text: linesToArea(plan.reasons) });

  const peopleHost = h('div', { class: 'stack-sm' });
  function addPersonRow(name = '', phone = ''): void {
    const nameInput = h('input', { class: 'input', type: 'text', placeholder: 'Name', value: name, 'aria-label': 'Person name', maxlength: '64' });
    const phoneInput = h('input', { class: 'input', type: 'tel', placeholder: 'Phone', value: phone, 'aria-label': 'Person phone', maxlength: '32' });
    const row = h('div', { class: 'row person-row' }, nameInput, phoneInput,
      h('button', { class: 'btn btn-quiet', type: 'button', text: 'Remove', onclick: () => row.remove() }));
    peopleHost.append(row);
  }
  for (const person of plan.people) addPersonRow(person.name, person.phone);
  if (plan.people.length === 0) addPersonRow();

  const status = h('p', { class: 'hint', role: 'status' });

  return h(
    'div',
    { class: 'stack' },
    h('h1', { class: 'page-title', text: 'Safety plan' }),
    h('p', { class: 'hint', text: 'Write it when calm. SOS can open it in one tap. One item per line.' }),
    card('My warning signs', warning),
    card('What helps me cope', coping),
    card('People I can call', peopleHost,
      h('button', { class: 'btn btn-quiet', type: 'button', text: 'Add person', onclick: () => addPersonRow() })),
    card('Places I feel safe', places),
    card('Reasons I am protecting', reasons),
    status,
    primaryButton('Save safety plan', () => {
      const people = [...peopleHost.querySelectorAll('.person-row')].map((row) => {
        const inputs = row.querySelectorAll('input');
        return {
          name: (inputs[0] as HTMLInputElement | undefined)?.value.trim() ?? '',
          phone: (inputs[1] as HTMLInputElement | undefined)?.value.trim() ?? '',
        };
      }).filter((person) => person.name !== '');
      const next: SafetyPlan = {
        warningSigns: areaToLines(warning.value),
        coping: areaToLines(coping.value),
        people,
        places: areaToLines(places.value),
        reasons: areaToLines(reasons.value),
      };
      ctx.mutate((current) => ({ ...current, safetyPlan: next }));
      status.textContent = 'Saved on this device.';
    }),
  );
}
