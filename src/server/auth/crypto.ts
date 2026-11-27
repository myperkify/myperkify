import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** Pure helpers, kept free of the database so they can be unit tested. */

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
/** At most this many codes per email in CODE_WINDOW_MS. */
export const CODE_MAX_PER_WINDOW = 5;
export const CODE_WINDOW_MS = 15 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = 'mp_session';

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new Error('SESSION_SECRET must be set to at least 32 characters.');
  }
  return value;
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** A 6-digit code from a secure random source. */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Codes are short, so they are keyed with the server secret, not just hashed. */
export function hashCode(email: string, code: string): string {
  return createHmac('sha256', secret())
    .update(`${normaliseEmail(email)}:${code}`)
    .digest('base64url');
}

export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

export function sessionCookie(token: string | null, secure: boolean): string {
  const flags = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  if (token === null) return `${SESSION_COOKIE}=; ${flags}; Max-Age=0`;
  return `${SESSION_COOKIE}=${token}; ${flags}; Max-Age=${SESSION_TTL_MS / 1000}`;
}

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=') || undefined;
  }
  return undefined;
}
