// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SESSION_COOKIE,
  hashCode,
  hashToken,
  newCode,
  newSessionToken,
  normaliseEmail,
  readCookie,
  sameHash,
  sessionCookie,
} from './crypto';

const previous = process.env.SESSION_SECRET;
beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-that-is-at-least-32-characters-long';
});
afterAll(() => {
  process.env.SESSION_SECRET = previous;
});

describe('sign-in codes', () => {
  it('are always six digits', () => {
    for (let i = 0; i < 500; i += 1) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('hash the same for the same email in any case, and differently per email', () => {
    expect(hashCode(' Ali@LUMS.edu.pk ', '123456')).toBe(hashCode('ali@lums.edu.pk', '123456'));
    expect(hashCode('ali@lums.edu.pk', '123456')).not.toBe(hashCode('sara@lums.edu.pk', '123456'));
    expect(hashCode('ali@lums.edu.pk', '123456')).not.toContain('123456');
  });

  it('compare safely', () => {
    const hash = hashCode('ali@lums.edu.pk', '123456');
    expect(sameHash(hash, hashCode('ali@lums.edu.pk', '123456'))).toBe(true);
    expect(sameHash(hash, hashCode('ali@lums.edu.pk', '654321'))).toBe(false);
    expect(sameHash(hash, 'short')).toBe(false);
  });

  it('refuse to run without a long secret', () => {
    process.env.SESSION_SECRET = 'short';
    expect(() => hashCode('a@b.c', '123456')).toThrow(/SESSION_SECRET/);
    process.env.SESSION_SECRET = 'test-secret-that-is-at-least-32-characters-long';
  });
});

describe('sessions', () => {
  it('use long random tokens and store only a hash', () => {
    const token = newSessionToken();
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(newSessionToken()).not.toBe(token);
    expect(hashToken(token)).not.toBe(token);
  });

  it('set an httpOnly cookie, Secure in production, and clear it on sign-out', () => {
    expect(sessionCookie('abc', true)).toMatch(
      /^mp_session=abc; Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=\d+$/,
    );
    expect(sessionCookie('abc', false)).not.toContain('Secure');
    expect(sessionCookie(null, true)).toContain('Max-Age=0');
  });

  it('read the session cookie from a request', () => {
    const request = new Request('http://x', {
      headers: { cookie: `mp_theme=dark; ${SESSION_COOKIE}=tok.en=; other=1` },
    });
    expect(readCookie(request, SESSION_COOKIE)).toBe('tok.en=');
    expect(readCookie(new Request('http://x'), SESSION_COOKIE)).toBeUndefined();
  });

  it('normalise email', () => {
    expect(normaliseEmail('  Sara@NUST.edu.PK ')).toBe('sara@nust.edu.pk');
  });
});
