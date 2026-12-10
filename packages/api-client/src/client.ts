/**
 * Typed client for the Sponsor API.
 *
 * The point of this package is to make the privacy rules hard to violate from
 * the app layer:
 *
 *   - There is no `lat`/`lng` anywhere in the zone-event input type, and the
 *     serializer builds the body from an explicit allowlist, so a stray
 *     coordinate cannot be sent even at runtime.
 *   - Journal and message methods only accept `*Ciphertext` fields. App code
 *     must seal content with `@sponsor/e2ee` first.
 *   - Every non-2xx response becomes an `ApiError` with the server's code and
 *     validation path, so screens can show useful copy instead of "failed".
 *
 * Wire types are imported type-only from the services so there is one source of
 * truth; nothing from the server is bundled at runtime.
 */

import type { CoachResult } from '@sponsor/llm-gateway';
import type {
  CheckinRow,
  ConsentRecord,
  ConsentScope,
  CravingRow,
  HaltScores,
  JournalRow,
  LapseRow,
  MessageRow,
  PingRow,
  ThreadRow,
  ZoneEventRow,
} from '@sponsor/api';

export type { CoachResult, ConsentRecord, ConsentScope, ThreadRow, MessageRow };

export type ZoneKind = ZoneEventRow['zoneKind'];
export type ZoneEventType = ZoneEventRow['eventType'];
export type Region = 'US' | 'CA' | 'GB' | 'AU' | 'EU' | 'INTL';
export type PingTemplate =
  | 'struggling_call'
  | 'im_safe'
  | 'going_to_meeting'
  | 'need_a_ride';

export interface CheckinInput {
  ts: number;
  mood?: number;
  craving?: number;
  sleepHours?: number;
  halt?: HaltScores;
}

export interface CravingInput {
  ts: number;
  intensity: number;
  triggerTags?: string[];
  zoneKind?: ZoneKind;
  skillIds?: string[];
  outcome: 'rode_it_out' | 'used' | 'unknown';
}

export interface LapseInput {
  ts: number;
  substanceCategory?: string;
  planOfAction?: string[];
}

/**
 * Deliberately has no coordinate fields. The client serializer also strips
 * unknown keys as a second line of defence.
 */
export interface ZoneEventInput {
  ts: number;
  zoneKind: ZoneKind;
  eventType: ZoneEventType;
  responded?: boolean;
  actionTaken?: string;
}

export interface JournalInput {
  ts: number;
  bodyCiphertext: string;
  moodTag?: string;
  sharedWithAi?: boolean;
}

export interface PingInput {
  ts: number;
  templateId: PingTemplate;
  noteCiphertext?: string;
}

export interface CoachInput {
  message: string;
  region?: Region;
}

export interface MessageInput {
  ts: number;
  sender: 'user' | 'supporter' | 'buddy';
  bodyCiphertext: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly path?: string;

  constructor(status: number, code: string, path?: string) {
    super(`${status} ${code}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.path = path;
  }
}

export interface SponsorClientOptions {
  baseUrl: string;
  token: string;
  /** Injectable for tests, React Native, or a retrying wrapper. */
  fetch?: typeof fetch;
}

export interface SponsorClient {
  health(): Promise<{ ok: boolean }>;
  setConsent(input: {
    scope: ConsentScope;
    granted: boolean;
    version: string;
  }): Promise<ConsentRecord>;
  getConsent(scope: ConsentScope): Promise<{ scope: ConsentScope; granted: boolean }>;
  checkin(input: CheckinInput): Promise<CheckinRow>;
  craving(input: CravingInput): Promise<CravingRow>;
  lapse(input: LapseInput): Promise<LapseRow>;
  zoneEvent(input: ZoneEventInput): Promise<ZoneEventRow>;
  journal(input: JournalInput): Promise<JournalRow>;
  listJournal(): Promise<JournalRow[]>;
  ping(input: PingInput): Promise<PingRow>;
  coach(input: CoachInput): Promise<CoachResult>;
  createThread(kind: ThreadRow['kind']): Promise<ThreadRow>;
  sendMessage(threadId: string, input: MessageInput): Promise<MessageRow>;
  listMessages(threadId: string): Promise<MessageRow[]>;
}

export function createClient(options: SponsorClientOptions): SponsorClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const doFetch = options.fetch ?? fetch;

  async function request<T>(
    method: string,
    path: string,
    body?: object,
  ): Promise<T> {
    const response = await doFetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${options.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const error = (parsed ?? {}) as { error?: unknown; path?: unknown };
      throw new ApiError(
        response.status,
        typeof error.error === 'string' ? error.error : 'http_error',
        typeof error.path === 'string' ? error.path : undefined,
      );
    }

    return parsed as T;
  }

  const threadPath = (threadId: string): string =>
    `/v1/threads/${encodeURIComponent(threadId)}/messages`;

  return {
    health: () => request('GET', '/v1/health'),

    setConsent: (input) => request('POST', '/v1/consent', input),

    getConsent: (scope) =>
      request('GET', `/v1/consent/${encodeURIComponent(scope)}`),

    checkin: (input) => request('POST', '/v1/checkins', input),

    craving: (input) => request('POST', '/v1/cravings', input),

    lapse: (input) => request('POST', '/v1/lapses', input),

    // Explicit allowlist: coordinates can never ride along, whatever the caller
    // passed at runtime.
    zoneEvent: (input) =>
      request('POST', '/v1/zone-events', {
        ts: input.ts,
        zoneKind: input.zoneKind,
        eventType: input.eventType,
        ...(input.responded === undefined ? {} : { responded: input.responded }),
        ...(input.actionTaken === undefined ? {} : { actionTaken: input.actionTaken }),
      }),

    journal: (input) => request('POST', '/v1/journal', input),

    listJournal: async () => {
      const result = await request<{ entries: JournalRow[] }>('GET', '/v1/journal');
      return result.entries;
    },

    ping: (input) => request('POST', '/v1/pings', input),

    coach: (input) => request('POST', '/v1/coach', input),

    createThread: (kind) => request('POST', '/v1/threads', { kind }),

    sendMessage: (threadId, input) =>
      request('POST', threadPath(threadId), input),

    listMessages: async (threadId) => {
      const result = await request<{ messages: MessageRow[] }>(
        'GET',
        threadPath(threadId),
      );
      return result.messages;
    },
  };
}
