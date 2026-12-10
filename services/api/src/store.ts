import { randomUUID } from 'node:crypto';

export const CONSENT_SCOPES = [
  'location',
  'notifications',
  'cloud_sync',
  'ai_processing',
  'analytics',
  'supporter_sharing',
  'research',
] as const;

export type ConsentScope = (typeof CONSENT_SCOPES)[number];

export interface HaltScores {
  hungry?: number;
  angry?: number;
  lonely?: number;
  tired?: number;
}

export interface CheckinRow {
  id: string;
  userId: string;
  ts: number;
  mood?: number;
  craving?: number;
  sleepHours?: number;
  halt?: HaltScores;
}

export interface CravingRow {
  id: string;
  userId: string;
  ts: number;
  intensity: number;
  triggerTags: string[];
  zoneKind?: string;
  skillIds: string[];
  outcome: 'rode_it_out' | 'used' | 'unknown';
}

export interface LapseRow {
  id: string;
  userId: string;
  ts: number;
  substanceCategory?: string;
  planOfAction: string[];
}

export interface ZoneEventRow {
  id: string;
  userId: string;
  ts: number;
  zoneKind: 'safe' | 'caution' | 'meeting' | 'transit' | 'event';
  eventType: 'enter' | 'exit' | 'nudge_shown' | 'dwell' | 'leave_prompt';
  responded?: boolean;
  actionTaken?: string;
}

export interface ConsentRecord {
  userId: string;
  scope: ConsentScope;
  granted: boolean;
  version: string;
  at: number;
}

export interface JournalRow {
  id: string;
  userId: string;
  ts: number;
  /** Base64 end-to-end ciphertext. The server never sees plaintext. */
  bodyCiphertext: string;
  moodTag?: string;
  sharedWithAi: boolean;
}

export interface PingRow {
  id: string;
  userId: string;
  ts: number;
  templateId: string;
  noteCiphertext?: string;
}

export interface ThreadRow {
  id: string;
  userId: string;
  kind: 'ai' | 'supporter' | 'buddy';
  createdAt: number;
}

export interface MessageRow {
  id: string;
  threadId: string;
  sender: 'user' | 'supporter' | 'buddy';
  ts: number;
  /** Base64 end-to-end ciphertext. The server never sees plaintext. */
  bodyCiphertext: string;
}

export interface Store {
  addCheckin(input: Omit<CheckinRow, 'id'>): CheckinRow;
  addCraving(input: Omit<CravingRow, 'id'>): CravingRow;
  addLapse(input: Omit<LapseRow, 'id'>): LapseRow;
  addZoneEvent(input: Omit<ZoneEventRow, 'id'>): ZoneEventRow;
  addJournal(input: Omit<JournalRow, 'id'>): JournalRow;
  addPing(input: Omit<PingRow, 'id'>): PingRow;
  createThread(userId: string, kind: ThreadRow['kind']): ThreadRow;
  findThread(userId: string, threadId: string): ThreadRow | undefined;
  addMessage(threadId: string, input: Omit<MessageRow, 'id' | 'threadId'>): MessageRow;
  listMessages(threadId: string): MessageRow[];
  listCheckins(userId: string): CheckinRow[];
  listZoneEvents(userId: string): ZoneEventRow[];
  listJournal(userId: string): JournalRow[];
  setConsent(userId: string, scope: ConsentScope, granted: boolean, version: string): ConsentRecord;
  isGranted(userId: string, scope: ConsentScope): boolean;
  consentHistory(userId: string, scope: ConsentScope): ConsentRecord[];
}

/**
 * Reference store. The real implementation writes to Postgres using
 * db/schema.sql; this exists so the HTTP layer is testable and so the shape of
 * every write is explicit.
 */
export class InMemoryStore implements Store {
  private checkins: CheckinRow[] = [];
  private cravings: CravingRow[] = [];
  private lapses: LapseRow[] = [];
  private zoneEvents: ZoneEventRow[] = [];
  private consents: ConsentRecord[] = [];
  private journals: JournalRow[] = [];
  private pings: PingRow[] = [];
  private threads: ThreadRow[] = [];
  private messages: MessageRow[] = [];

  addCheckin(input: Omit<CheckinRow, 'id'>): CheckinRow {
    const row: CheckinRow = { id: randomUUID(), ...input };
    this.checkins.push(row);
    return row;
  }

  addCraving(input: Omit<CravingRow, 'id'>): CravingRow {
    const row: CravingRow = { id: randomUUID(), ...input };
    this.cravings.push(row);
    return row;
  }

  addLapse(input: Omit<LapseRow, 'id'>): LapseRow {
    const row: LapseRow = { id: randomUUID(), ...input };
    this.lapses.push(row);
    return row;
  }

  addZoneEvent(input: Omit<ZoneEventRow, 'id'>): ZoneEventRow {
    const row: ZoneEventRow = { id: randomUUID(), ...input };
    this.zoneEvents.push(row);
    return row;
  }

  addJournal(input: Omit<JournalRow, 'id'>): JournalRow {
    const row: JournalRow = { id: randomUUID(), ...input };
    this.journals.push(row);
    return row;
  }

  addPing(input: Omit<PingRow, 'id'>): PingRow {
    const row: PingRow = { id: randomUUID(), ...input };
    this.pings.push(row);
    return row;
  }

  createThread(userId: string, kind: ThreadRow['kind']): ThreadRow {
    const row: ThreadRow = { id: randomUUID(), userId, kind, createdAt: Date.now() };
    this.threads.push(row);
    return row;
  }

  findThread(userId: string, threadId: string): ThreadRow | undefined {
    return this.threads.find((row) => row.id === threadId && row.userId === userId);
  }

  addMessage(threadId: string, input: Omit<MessageRow, 'id' | 'threadId'>): MessageRow {
    const row: MessageRow = { id: randomUUID(), threadId, ...input };
    this.messages.push(row);
    return row;
  }

  listMessages(threadId: string): MessageRow[] {
    return this.messages
      .filter((row) => row.threadId === threadId)
      .sort((a, b) => a.ts - b.ts);
  }

  listJournal(userId: string): JournalRow[] {
    return this.journals
      .filter((row) => row.userId === userId)
      .sort((a, b) => b.ts - a.ts);
  }

  listCheckins(userId: string): CheckinRow[] {
    return this.checkins.filter((row) => row.userId === userId);
  }

  listZoneEvents(userId: string): ZoneEventRow[] {
    return this.zoneEvents.filter((row) => row.userId === userId);
  }

  setConsent(
    userId: string,
    scope: ConsentScope,
    granted: boolean,
    version: string,
  ): ConsentRecord {
    const record: ConsentRecord = { userId, scope, granted, version, at: Date.now() };
    this.consents.push(record);
    return record;
  }

  isGranted(userId: string, scope: ConsentScope): boolean {
    const history = this.consentHistory(userId, scope);
    const last = history.at(-1);
    return last?.granted === true;
  }

  consentHistory(userId: string, scope: ConsentScope): ConsentRecord[] {
    return this.consents.filter((row) => row.userId === userId && row.scope === scope);
  }

  // Test/maintenance helpers.
  counts(): {
    checkins: number;
    cravings: number;
    lapses: number;
    zoneEvents: number;
    journal: number;
    pings: number;
    threads: number;
    messages: number;
  } {
    return {
      checkins: this.checkins.length,
      cravings: this.cravings.length,
      lapses: this.lapses.length,
      zoneEvents: this.zoneEvents.length,
      journal: this.journals.length,
      pings: this.pings.length,
      threads: this.threads.length,
      messages: this.messages.length,
    };
  }
}
