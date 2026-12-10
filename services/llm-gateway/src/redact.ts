/**
 * Redaction before anything leaves the device.
 *
 * Goal: the provider should never receive a name, phone number, email, handle,
 * URL, or long identifier that the user did not choose to disclose. Over-
 * redaction is acceptable; under-redaction is not.
 *
 * Order matters: structured identifiers go first so a name inside an email
 * address is removed with the address, not orphaned.
 */

export interface RedactionResult {
  text: string;
  count: number;
  kinds: string[];
}

const EMAIL = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;
const URL = /\bhttps?:\/\/[^\s]+/g;
const HANDLE = /(^|\s)@[A-Za-z0-9_]{2,30}\b/g;
const PHONE = /(?:\+?\d[\d().\s-]{6,}\d)/g;
const LONG_DIGITS = /\b\d{6,}\b/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countDigits(value: string): number {
  return (value.match(/\d/g) ?? []).length;
}

export function redactPII(input: string, entities: readonly string[] = []): RedactionResult {
  let text = input;
  let count = 0;
  const kinds = new Set<string>();

  const replaceAll = (
    pattern: RegExp,
    kind: string,
    accept?: (match: string) => boolean,
  ): void => {
    text = text.replace(pattern, (match) => {
      if (accept && !accept(match)) return match;
      count += 1;
      kinds.add(kind);
      return '[redacted]';
    });
  };

  replaceAll(EMAIL, 'email');
  replaceAll(URL, 'url');

  // Preserve the leading whitespace captured by the handle pattern.
  text = text.replace(HANDLE, (match, lead: string) => {
    count += 1;
    kinds.add('handle');
    return `${lead}[redacted]`;
  });

  // Phone-like strings: 9–15 digits, so ordinary dates survive.
  replaceAll(PHONE, 'phone', (match) => {
    const digits = countDigits(match);
    return digits >= 9 && digits <= 15;
  });

  replaceAll(LONG_DIGITS, 'identifier');

  for (const entity of entities) {
    const trimmed = entity.trim();
    if (trimmed.length < 2) continue;
    replaceAll(new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, 'gi'), 'entity');
  }

  return { text, count, kinds: [...kinds].sort() };
}
