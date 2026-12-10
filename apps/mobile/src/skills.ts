/**
 * Vetted micro-skills, bundled so they work at 2 a.m. with no signal.
 * Framework-neutral (doc 01): no program assumptions, no medical advice.
 * Every skill is something a person can do in under five minutes.
 */

export interface Skill {
  id: string;
  title: string;
  minutes: number;
  steps: string[];
}

export const SKILLS: readonly Skill[] = [
  {
    id: 'urge_surf',
    title: 'Ride the wave (urge surf)',
    minutes: 3,
    steps: [
      'Settle somewhere you can sit for three minutes.',
      'Notice the urge in your body. Where is it strongest?',
      'Breathe in for four, hold for four, out for six.',
      'Watch the urge rise, peak, and fall. You do not have to act on it.',
    ],
  },
  {
    id: 'grounding',
    title: '5-4-3-2-1 grounding',
    minutes: 2,
    steps: [
      'Name five things you can see.',
      'Four things you can touch.',
      'Three things you can hear.',
      'Two things you can smell.',
      'One thing you can taste.',
    ],
  },
  {
    id: 'halt',
    title: 'HALT check',
    minutes: 2,
    steps: [
      'Hungry? Eat something small and real.',
      'Angry? Write the sentence you cannot say out loud.',
      'Lonely? Text one person. A single word counts.',
      'Tired? Lower the bar for the rest of today.',
    ],
  },
  {
    id: 'call_script',
    title: 'Make the call easier',
    minutes: 1,
    steps: [
      'Pick one person. You do not need a reason.',
      'Open with: "Hey, can you talk for a minute? I\'m having a rough patch."',
      'If they cannot talk, ask when they can. Then call the next person.',
      'A crisis line is always a valid call. That is what it is for.',
    ],
  },
  {
    id: 'play_tape',
    title: 'Play the tape forward',
    minutes: 2,
    steps: [
      'Picture the next hour if you use. Not the first minute — the whole hour.',
      'Then picture tomorrow morning.',
      'Now picture the next hour if you do not. What is one good thing in it?',
      'You are not deciding your whole life. Just the next ten minutes.',
    ],
  },
  {
    id: 'change_scene',
    title: 'Change the scene',
    minutes: 3,
    steps: [
      'Stand up. Move to a different room, or step outside.',
      'Put physical distance between you and the trigger.',
      'Cold water on your face or hands can help the wave pass.',
      'Text someone while you walk.',
    ],
  },
];

export function skillById(id: string): Skill | undefined {
  return SKILLS.find((skill) => skill.id === id);
}

/** Offline reflection prompts used when AI is off or unreachable. */
export const REFLECTION_PROMPTS: readonly string[] = [
  'What would make the next ten minutes a little easier?',
  'If a friend felt exactly this, what would you want them to know?',
  'What is one thing you are protecting by staying the course today?',
  'Name the feeling under the craving. What does it need?',
  'What did you survive before that you once thought you could not?',
];

export function reflectionPrompt(seed: number): string {
  const index = Math.abs(Math.floor(seed)) % REFLECTION_PROMPTS.length;
  return REFLECTION_PROMPTS[index] ?? REFLECTION_PROMPTS[0]!;
}
