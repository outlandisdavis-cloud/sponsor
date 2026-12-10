import test from 'node:test';
import assert from 'node:assert/strict';

import { REFLECTION_PROMPTS, SKILLS, reflectionPrompt, skillById } from '../src/skills.ts';
import { MEETINGS_SAMPLE } from '../src/data/meetings.ts';
import { findMeetings } from '@sponsor/domain';
import { DEMO_CENTER } from '../src/data/meetings.ts';

test('every skill is short, concrete, and non-medical', () => {
  assert.ok(SKILLS.length >= 5);
  for (const skill of SKILLS) {
    assert.ok(skill.minutes <= 5, `${skill.id} too long`);
    assert.ok(skill.steps.length >= 3, `${skill.id} too thin`);
    const text = skill.steps.join(' ').toLowerCase();
    assert.equal(/\b(mg|dose|dosage|prescribe|diagnose)\b/.test(text), false, `${skill.id} medical`);
    assert.equal(/you failed|disappointing|weakness/i.test(text), false, `${skill.id} shaming`);
  }
  assert.equal(skillById('urge_surf')?.id, 'urge_surf');
  assert.equal(skillById('nope'), undefined);
});

test('reflection prompts are stable for a seed and always defined', () => {
  assert.equal(reflectionPrompt(3), reflectionPrompt(3));
  assert.ok(REFLECTION_PROMPTS.includes(reflectionPrompt(-7)));
  assert.ok(REFLECTION_PROMPTS.includes(reflectionPrompt(10_000)));
});

test('the sample directory works with the on-device finder', () => {
  const results = findMeetings(MEETINGS_SAMPLE, { center: DEMO_CENTER, radiusKm: 5, limit: 5 });
  assert.ok(results.length > 0 && results.length <= 5);
  for (let index = 1; index < results.length; index += 1) {
    assert.ok(results[index]!.distanceM >= results[index - 1]!.distanceM);
  }
  const smartOnly = findMeetings(MEETINGS_SAMPLE, { center: DEMO_CENTER, radiusKm: 10, orgs: ['SMART'] });
  assert.ok(smartOnly.every((meeting) => meeting.org === 'SMART'));
});
