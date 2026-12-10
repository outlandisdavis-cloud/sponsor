import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import { HttpError } from './http.ts';

export interface Principal {
  userId: string;
  deviceId: string;
}

export interface TokenStore {
  resolve(token: string): Principal | null;
}

/**
 * Reference implementation. In production this resolves a signed, short-lived
 * device token; the interface is what matters.
 */
export class InMemoryTokenStore implements TokenStore {
  private tokens = new Map<string, Principal>();

  issue(userId: string, deviceId: string): string {
    const token = randomBytes(24).toString('base64url');
    this.tokens.set(token, { userId, deviceId });
    return token;
  }

  revoke(token: string): void {
    this.tokens.delete(token);
  }

  resolve(token: string): Principal | null {
    return this.tokens.get(token) ?? null;
  }
}

export function requirePrincipal(req: IncomingMessage, store: TokenStore): Principal {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new HttpError(401, 'unauthorized');
  }
  const principal = store.resolve(header.slice('Bearer '.length).trim());
  if (!principal) throw new HttpError(401, 'unauthorized');
  return principal;
}
