/**
 * Urge surf: a timed breathing exercise. Pure schedule math so the pacing is
 * testable without a screen. Cravings peak and fall like a wave; the exercise
 * is simply staying with it until it breaks.
 */

export const URGE_DURATION_MS = 3 * 60_000;

export type BreathPhase = 'inhale' | 'hold' | 'exhale';

export interface BreathState {
  phase: BreathPhase;
  /** 0–1 progress within the current phase. */
  phaseProgress: number;
  /** 0–1 progress through the whole exercise. */
  progress: number;
  done: boolean;
  secondsLeft: number;
}

const INHALE_MS = 4_000;
const HOLD_MS = 4_000;
const EXHALE_MS = 6_000;
const CYCLE_MS = INHALE_MS + HOLD_MS + EXHALE_MS;

export const PHASE_LABEL: Record<BreathPhase, string> = {
  inhale: 'Breathe in',
  hold: 'Hold',
  exhale: 'Breathe out',
};

export function breathAt(elapsedMs: number): BreathState {
  const elapsed = Math.max(0, elapsedMs);
  const done = elapsed >= URGE_DURATION_MS;
  const progress = Math.min(1, elapsed / URGE_DURATION_MS);
  const inCycle = elapsed % CYCLE_MS;

  let phase: BreathPhase;
  let phaseProgress: number;
  if (inCycle < INHALE_MS) {
    phase = 'inhale';
    phaseProgress = inCycle / INHALE_MS;
  } else if (inCycle < INHALE_MS + HOLD_MS) {
    phase = 'hold';
    phaseProgress = (inCycle - INHALE_MS) / HOLD_MS;
  } else {
    phase = 'exhale';
    phaseProgress = (inCycle - INHALE_MS - HOLD_MS) / EXHALE_MS;
  }

  return {
    phase,
    phaseProgress,
    progress,
    done,
    secondsLeft: Math.max(0, Math.ceil((URGE_DURATION_MS - elapsed) / 1_000)),
  };
}

/** Copy for the wave metaphor, keyed by progress. No shame, no streaks. */
export function surfCopy(progress: number): string {
  if (progress < 0.25) return 'Notice the urge like a wave. You do not have to fight it.';
  if (progress < 0.5) return 'Waves rise, peak, and fall. This one is moving.';
  if (progress < 0.75) return 'You are still here. That is the whole practice.';
  if (progress < 1) return 'Almost through. Keep breathing with it.';
  return 'The wave passed. Whatever you decide next, you rode this one out.';
}
