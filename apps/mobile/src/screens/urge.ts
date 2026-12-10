/**
 * Urge surf screen. The pacing math is in urge.ts (tested); this file only
 * paints it. The craving event is logged when the wave passes — or when the
 * user stops, without judgment.
 */

import { addCraving } from '../state.ts';
import { PHASE_LABEL, URGE_DURATION_MS, breathAt, surfCopy } from '../urge.ts';
import { card, h, primaryButton, quietButton, sliderRow } from '../ui.ts';
import type { AppContext } from '../app.ts';

export function renderUrge(ctx: AppContext): HTMLElement {
  let intensity = 6;
  let timer: number | null = null;
  let startedAt = 0;

  const root = h('div', { class: 'stack' });

  function stopTimer(): void {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  }

  function log(outcome: 'rode_it_out' | 'unknown'): void {
    ctx.mutate((current) =>
      addCraving(current, {
        id: crypto.randomUUID(),
        ts: Date.now(),
        intensity,
        outcome,
        skillIds: ['urge_surf'],
      }),
    );
  }

  function finished(): void {
    stopTimer();
    log('rode_it_out');
    root.replaceChildren(
      h('h1', { class: 'page-title', text: 'The wave passed.' }),
      card(
        'You stayed with it.',
        h('p', { text: surfCopy(1) }),
        h('p', { class: 'hint', text: 'Logged as a craving you rode out. That is evidence, not a streak.' }),
        h('div', { class: 'row' },
          primaryButton('Check in', () => ctx.navigate('checkin')),
          quietButton('Back to now', () => ctx.navigate('now'))),
      ),
    );
  }

  function start(): void {
    startedAt = Date.now();
    const circle = h('div', { class: 'breath-circle' });
    const phaseLabel = h('p', { class: 'breath-phase', text: PHASE_LABEL.inhale });
    const countdown = h('p', { class: 'breath-count', text: '3:00' });
    const copy = h('p', { class: 'hint surf-copy', text: surfCopy(0) });
    const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
    const fill = bar.firstElementChild as HTMLElement;

    root.replaceChildren(
      h('h1', { class: 'page-title', text: 'Ride the wave' }),
      h('div', { class: 'breath-stage' }, circle),
      phaseLabel,
      countdown,
      bar,
      copy,
      quietButton('Stop — that is okay too', () => {
        stopTimer();
        log('unknown');
        ctx.navigate('now');
      }),
    );

    timer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const breath = breathAt(elapsed);
      if (breath.done) {
        finished();
        return;
      }
      const scale =
        breath.phase === 'inhale'
          ? 0.6 + 0.4 * breath.phaseProgress
          : breath.phase === 'hold'
            ? 1
            : 1 - 0.4 * breath.phaseProgress;
      circle.style.transform = `scale(${scale.toFixed(3)})`;
      phaseLabel.textContent = PHASE_LABEL[breath.phase];
      const minutes = Math.floor(breath.secondsLeft / 60);
      const seconds = String(breath.secondsLeft % 60).padStart(2, '0');
      countdown.textContent = `${minutes}:${seconds}`;
      fill.style.width = `${(breath.progress * 100).toFixed(1)}%`;
      copy.textContent = surfCopy(breath.progress);
    }, 200);
  }

  root.append(
    h('h1', { class: 'page-title', text: 'Ride out a craving' }),
    card(
      'Three minutes. One wave.',
      h('p', { text: 'A craving rises, peaks, and falls — usually within minutes. You do not have to fight it or obey it. Just breathe with it until it passes.' }),
      sliderRow('How strong is it right now?', 0, 10, 1, intensity, (value) => (intensity = value)),
      primaryButton('Start the 3-minute surf', start),
      h('p', { class: 'hint', text: `You can stop at any time. ${URGE_DURATION_MS / 60_000} minutes, breathing in for 4, hold 4, out 6.` }),
    ),
  );

  // If the screen is torn down (navigation), the interval must not leak.
  // Observe after mount: app.ts appends this root synchronously after return.
  queueMicrotask(() => {
    if (!root.isConnected) return;
    const observer = new MutationObserver(() => {
      if (!root.isConnected) {
        stopTimer();
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

  return root;
}
