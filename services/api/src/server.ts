import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

import { buildCrisisResponse, screenCrisis } from '@sponsor/domain';
import type { CoachResult } from '@sponsor/llm-gateway';
import { requirePrincipal } from './auth.ts';
import type { TokenStore } from './auth.ts';
import { HttpError, readJson, sendJson } from './http.ts';
import type { MemoryQueue } from './queue.ts';
import { enforceRateLimit } from './rateLimit.ts';
import type { RateLimiter } from './rateLimit.ts';
import { createStaticHandler } from './static.ts';
import type { StaticHandler } from './static.ts';
import {
  CONSENT_SCOPES,
} from './store.ts';
import type { ConsentScope, Store } from './store.ts';
import {
  arrayOf,
  boolean,
  number,
  object,
  oneOf,
  optional,
  string,
  ValidationError,
} from './validate.ts';

export const ZONE_KINDS = ['safe', 'caution', 'meeting', 'transit', 'event'] as const;
export const ZONE_EVENT_TYPES = ['enter', 'exit', 'nudge_shown', 'dwell', 'leave_prompt'] as const;
export const PING_TEMPLATES = [
  'struggling_call',
  'im_safe',
  'going_to_meeting',
  'need_a_ride',
] as const;
export const REGIONS = ['US', 'CA', 'GB', 'AU', 'EU', 'INTL'] as const;

export type CoachFn = (input: {
  userId: string;
  message: string;
  region: string;
}) => Promise<CoachResult>;

export interface AppDeps {
  tokens: TokenStore;
  store: Store;
  limiter: RateLimiter;
  coach: CoachFn;
  queue?: MemoryQueue;
  now?: () => number;
  /** When set, non-/v1 GET requests serve the mobile app shell from this directory. */
  staticRoot?: string;
}

const ConsentBody = object({
  scope: oneOf(CONSENT_SCOPES),
  granted: boolean(),
  version: string({ min: 1, max: 32 }),
});

const CheckinBody = object({
  ts: number({ min: 0 }),
  mood: optional(number({ int: true, min: 1, max: 5 })),
  craving: optional(number({ int: true, min: 0, max: 10 })),
  sleepHours: optional(number({ min: 0, max: 24 })),
  halt: optional(
    object({
      hungry: optional(number({ int: true, min: 1, max: 5 })),
      angry: optional(number({ int: true, min: 1, max: 5 })),
      lonely: optional(number({ int: true, min: 1, max: 5 })),
      tired: optional(number({ int: true, min: 1, max: 5 })),
    }),
  ),
});

const CravingBody = object({
  ts: number({ min: 0 }),
  intensity: number({ int: true, min: 0, max: 10 }),
  triggerTags: optional(arrayOf(string({ max: 64 }), { max: 12 })),
  zoneKind: optional(oneOf(ZONE_KINDS)),
  skillIds: optional(arrayOf(string({ max: 64 }), { max: 12 })),
  outcome: oneOf(['rode_it_out', 'used', 'unknown']),
});

const LapseBody = object({
  ts: number({ min: 0 }),
  substanceCategory: optional(string({ max: 64 })),
  planOfAction: optional(arrayOf(string({ max: 200 }), { max: 20 })),
});

const ZoneEventBody = object({
  ts: number({ min: 0 }),
  zoneKind: oneOf(ZONE_KINDS),
  eventType: oneOf(ZONE_EVENT_TYPES),
  responded: optional(boolean()),
  actionTaken: optional(string({ max: 64 })),
});

const CoachBody = object({
  message: string({ min: 1, max: 2_000 }),
  region: optional(oneOf(REGIONS)),
});

const JournalBody = object({
  ts: number({ min: 0 }),
  bodyCiphertext: string({ min: 1, max: 20_000 }),
  moodTag: optional(string({ max: 32 })),
  sharedWithAi: optional(boolean()),
});

const PingBody = object({
  ts: number({ min: 0 }),
  templateId: oneOf(PING_TEMPLATES),
  noteCiphertext: optional(string({ min: 1, max: 20_000 })),
});

const ThreadBody = object({
  kind: oneOf(['ai', 'supporter', 'buddy'] as const),
});

const MessageBody = object({
  ts: number({ min: 0 }),
  sender: oneOf(['user', 'supporter', 'buddy'] as const),
  bodyCiphertext: string({ min: 1, max: 20_000 }),
});

/**
 * The server must never receive coordinates. Unknown keys are dropped by the
 * validator, but this rejects them outright so a client bug is loud, not silent.
 */
const FORBIDDEN_LOCATION_KEYS = new Set([
  'lat',
  'lng',
  'latitude',
  'longitude',
  'coords',
  'location',
  'geohash',
]);

function rejectCoordinates(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_LOCATION_KEYS.has(key.toLowerCase())) {
      throw new HttpError(400, 'coordinates_not_accepted');
    }
  }
}

/**
 * Journal and ping payloads must be ciphertext. A client that sends `body` or
 * `note` in the clear is a bug we refuse to store.
 */
const PLAINTEXT_KEYS = new Set(['body', 'text', 'content', 'journal', 'note', 'message']);

function rejectPlaintext(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  for (const key of Object.keys(value)) {
    if (PLAINTEXT_KEYS.has(key.toLowerCase())) {
      throw new HttpError(400, 'plaintext_not_accepted');
    }
  }
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function assertCiphertext(value: string): void {
  if (value.length % 4 !== 0 || !BASE64.test(value)) {
    throw new HttpError(400, 'invalid_ciphertext');
  }
}

export function createApp(deps: AppDeps): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const now = deps.now ?? (() => Date.now());
  const staticHandler: StaticHandler | null = deps.staticRoot
    ? createStaticHandler(deps.staticRoot)
    : null;

  return async function handle(req, res) {
    try {
      const method = req.method ?? 'GET';
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;

      if (method === 'GET' && path === '/v1/health') {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'POST' && path === '/v1/consent') {
        const principal = requirePrincipal(req, deps.tokens);
        const body = ConsentBody.parse(await readJson(req));
        const record = deps.store.setConsent(
          principal.userId,
          body.scope,
          body.granted,
          body.version,
        );
        sendJson(res, 201, record);
        return;
      }

      if (method === 'GET' && path.startsWith('/v1/consent/')) {
        const principal = requirePrincipal(req, deps.tokens);
        const scope = decodeURIComponent(path.slice('/v1/consent/'.length));
        if (!(CONSENT_SCOPES as readonly string[]).includes(scope)) {
          throw new HttpError(404, 'unknown_scope');
        }
        sendJson(res, 200, {
          scope,
          granted: deps.store.isGranted(principal.userId, scope as ConsentScope),
        });
        return;
      }

      if (method === 'POST' && path === '/v1/checkins') {
        const principal = requirePrincipal(req, deps.tokens);
        const body = CheckinBody.parse(await readJson(req));
        const row = deps.store.addCheckin({ userId: principal.userId, ...body });
        sendJson(res, 201, row);
        return;
      }

      if (method === 'POST' && path === '/v1/cravings') {
        const principal = requirePrincipal(req, deps.tokens);
        const body = CravingBody.parse(await readJson(req));
        const row = deps.store.addCraving({
          userId: principal.userId,
          ts: body.ts,
          intensity: body.intensity,
          triggerTags: body.triggerTags ?? [],
          zoneKind: body.zoneKind,
          skillIds: body.skillIds ?? [],
          outcome: body.outcome,
        });

        // A follow-up is scheduled as a durable job, never a setTimeout.
        if (body.intensity >= 7) {
          deps.queue?.enqueue(
            'craving_followup',
            { userId: principal.userId, cravingId: row.id },
            30 * 60 * 1000,
            now(),
          );
        }

        sendJson(res, 201, row);
        return;
      }

      if (method === 'POST' && path === '/v1/lapses') {
        const principal = requirePrincipal(req, deps.tokens);
        const body = LapseBody.parse(await readJson(req));
        const row = deps.store.addLapse({
          userId: principal.userId,
          ts: body.ts,
          substanceCategory: body.substanceCategory,
          planOfAction: body.planOfAction ?? [],
        });
        sendJson(res, 201, row);
        return;
      }

      if (method === 'POST' && path === '/v1/zone-events') {
        const principal = requirePrincipal(req, deps.tokens);
        const raw = await readJson(req);
        rejectCoordinates(raw);
        const body = ZoneEventBody.parse(raw);
        const row = deps.store.addZoneEvent({
          userId: principal.userId,
          ts: body.ts,
          zoneKind: body.zoneKind,
          eventType: body.eventType,
          responded: body.responded,
          actionTaken: body.actionTaken,
        });
        sendJson(res, 201, row);
        return;
      }

      if (method === 'POST' && path === '/v1/journal') {
        const principal = requirePrincipal(req, deps.tokens);
        const raw = await readJson(req);
        rejectPlaintext(raw);
        const body = JournalBody.parse(raw);
        assertCiphertext(body.bodyCiphertext);
        const row = deps.store.addJournal({
          userId: principal.userId,
          ts: body.ts,
          bodyCiphertext: body.bodyCiphertext,
          moodTag: body.moodTag,
          sharedWithAi: body.sharedWithAi ?? false,
        });
        sendJson(res, 201, row);
        return;
      }

      if (method === 'POST' && path === '/v1/pings') {
        const principal = requirePrincipal(req, deps.tokens);
        if (!deps.store.isGranted(principal.userId, 'supporter_sharing')) {
          throw new HttpError(403, 'consent_required');
        }
        const raw = await readJson(req);
        rejectPlaintext(raw);
        const body = PingBody.parse(raw);
        if (body.noteCiphertext !== undefined) assertCiphertext(body.noteCiphertext);

        enforceRateLimit(deps.limiter, `ping:${principal.userId}`, now());
        const row = deps.store.addPing({
          userId: principal.userId,
          ts: body.ts,
          templateId: body.templateId,
          noteCiphertext: body.noteCiphertext,
        });
        sendJson(res, 201, row);
        return;
      }

      if (method === 'GET' && path === '/v1/journal') {
        const principal = requirePrincipal(req, deps.tokens);
        sendJson(res, 200, { entries: deps.store.listJournal(principal.userId) });
        return;
      }

      if (method === 'POST' && path === '/v1/threads') {
        const principal = requirePrincipal(req, deps.tokens);
        const body = ThreadBody.parse(await readJson(req));
        if (
          (body.kind === 'supporter' || body.kind === 'buddy') &&
          !deps.store.isGranted(principal.userId, 'supporter_sharing')
        ) {
          throw new HttpError(403, 'consent_required');
        }
        sendJson(res, 201, deps.store.createThread(principal.userId, body.kind));
        return;
      }

      const threadMessages = /^\/v1\/threads\/([^/]+)\/messages$/.exec(path);
      if (threadMessages) {
        const principal = requirePrincipal(req, deps.tokens);
        const threadId = decodeURIComponent(threadMessages[1] ?? '');
        const thread = deps.store.findThread(principal.userId, threadId);
        // A thread the caller does not own is indistinguishable from a missing one.
        if (!thread) throw new HttpError(404, 'not_found');

        if (method === 'GET') {
          sendJson(res, 200, { messages: deps.store.listMessages(thread.id) });
          return;
        }

        if (method === 'POST') {
          if (!deps.store.isGranted(principal.userId, 'supporter_sharing')) {
            throw new HttpError(403, 'consent_required');
          }
          const raw = await readJson(req);
          rejectPlaintext(raw);
          const body = MessageBody.parse(raw);
          assertCiphertext(body.bodyCiphertext);
          enforceRateLimit(deps.limiter, `message:${principal.userId}`, now());
          const row = deps.store.addMessage(thread.id, {
            ts: body.ts,
            sender: body.sender,
            bodyCiphertext: body.bodyCiphertext,
          });
          sendJson(res, 201, row);
          return;
        }
      }

      if (method === 'POST' && path === '/v1/coach') {
        const principal = requirePrincipal(req, deps.tokens);
        const body = CoachBody.parse(await readJson(req));
        const region = body.region ?? 'US';

        // Crisis is handled here, not by the injected coach, so the guarantee
        // holds even if a caller wires a coach that forgot to screen. It also
        // means a crisis turn never touches the rate limiter or the model.
        const signal = screenCrisis(body.message).signal;
        if (signal !== null) {
          sendJson(res, 200, {
            kind: 'crisis',
            response: buildCrisisResponse(signal, region),
            deterministic: true,
          });
          return;
        }

        enforceRateLimit(deps.limiter, `coach:${principal.userId}`, now());

        const result = await deps.coach({
          userId: principal.userId,
          message: body.message,
          region,
        });
        sendJson(res, 200, result);
        return;
      }

      // Not an API route: serve the mobile app shell when configured.
      if (staticHandler && !path.startsWith('/v1/') && (method === 'GET' || method === 'HEAD')) {
        if (await staticHandler(req, res)) return;
      }

      throw new HttpError(404, 'not_found');
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.code });
        return;
      }
      if (error instanceof ValidationError) {
        sendJson(res, 400, { error: 'invalid_request', path: error.path });
        return;
      }
      // Never leak internals to the client.
      sendJson(res, 500, { error: 'internal' });
    }
  };
}

export interface RunningServer {
  server: Server;
  port: number;
}

export async function startServer(deps: AppDeps, port = 0, host = '127.0.0.1'): Promise<RunningServer> {
  const server = createServer(createApp(deps));
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve();
    });
  });
  const address = server.address();
  const boundPort = address && typeof address === 'object' ? address.port : port;
  return { server, port: boundPort };
}
