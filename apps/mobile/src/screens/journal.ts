/**
 * Journal. Entries are sealed with the device key BEFORE they touch storage;
 * what persists is ciphertext. Decryption happens only on demand, on screen,
 * on this device. The server (if sync is on) stores the same opaque blob.
 */

import { generateKey, open, seal } from '@sponsor/e2ee';
import { addJournalEntry, removeJournalEntry } from '../state.ts';
import { fmtDate, h, primaryButton, quietButton } from '../ui.ts';
import type { AppContext } from '../app.ts';

const MOOD_TAGS = ['', 'okay', 'heavy', 'hopeful', 'grateful', 'tired'];

export function renderJournal(ctx: AppContext): HTMLElement {
  const { state } = ctx;
  const status = h('p', { class: 'hint', role: 'status' });
  const textarea = h('textarea', {
    class: 'textarea',
    rows: '5',
    placeholder: 'This is yours. Write it like nobody is reading — because nobody can.',
    'aria-label': 'Journal entry',
  });
  const moodSelect = h(
    'select',
    { class: 'select', 'aria-label': 'Optional mood tag' },
    ...MOOD_TAGS.map((tag) => h('option', { value: tag, text: tag === '' ? 'No mood tag' : tag })),
  );

  async function save(): Promise<void> {
    const text = textarea.value.trim();
    if (!text) return;
    try {
      let key = ctx.state.journalKey;
      if (!key) {
        key = generateKey();
        const newKey = key;
        ctx.mutate((current) => ({ ...current, journalKey: newKey }));
      }
      const ciphertext = await seal(text, key);
      const moodTag = moodSelect.value;
      ctx.update((current) =>
        addJournalEntry(current, {
          id: crypto.randomUUID(),
          ts: Date.now(),
          ciphertext,
          ...(moodTag === '' ? {} : { moodTag }),
        }),
      );
    } catch {
      status.textContent = 'Could not seal the entry. Nothing was saved in the clear.';
    }
  }

  const entries = h(
    'div',
    { class: 'stack-sm' },
    ...state.journal.map((entry) => {
      const body = h('div', { class: 'journal-body' });
      const readButton = quietButton('Read', () => {
        void (async () => {
          const key = ctx.state.journalKey;
          if (!key) {
            body.textContent = 'This entry cannot be opened on this device (the key is gone).';
            return;
          }
          try {
            const plaintext = await open(entry.ciphertext, key);
            body.replaceChildren(h('p', { class: 'journal-text', text: plaintext }));
            readButton.disabled = true;
          } catch {
            body.textContent = 'This entry cannot be opened on this device.';
          }
        })();
      });
      return h(
        'div',
        { class: 'card journal-card' },
        h('p', { class: 'hint', text: `${fmtDate(entry.ts)}${entry.moodTag ? ` · ${entry.moodTag}` : ''} · sealed` }),
        body,
        h('div', { class: 'row' },
          readButton,
          quietButton('Delete', () => ctx.update((current) => removeJournalEntry(current, entry.id)))),
      );
    }),
  );

  return h(
    'div',
    { class: 'stack' },
    h('h1', { class: 'page-title', text: 'Journal' }),
    h('p', { class: 'hint', text: 'Encrypted on this device before it is stored. Sync, if enabled, carries only ciphertext.' }),
    textarea,
    h('label', { class: 'field-label' }, 'Mood tag (optional)', moodSelect),
    status,
    primaryButton('Seal and save', () => void save()),
    state.journal.length === 0 ? h('p', { class: 'hint', text: 'No entries yet.' }) : entries,
  );
}
