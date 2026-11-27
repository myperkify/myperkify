import 'server-only';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { API_ERROR_CODES } from '@/lib/api/types';
import { getDatabase } from '../db/client';
import { authCodes } from '../db/schema';
import { HttpError } from '../http';
import {
  CODE_MAX_ATTEMPTS,
  CODE_MAX_PER_WINDOW,
  CODE_TTL_MS,
  CODE_WINDOW_MS,
  hashCode,
  newCode,
  normaliseEmail,
  sameHash,
} from './crypto';

type Purpose = 'sign_in' | 'verify_email';

const WRONG_CODE = "That code doesn't match. Check the latest email from MyPerkify and try again.";
const EXPIRED = 'That code has expired. Send a new one.';

/** Makes a new code and stores only its hash. Returns the code so the caller can email it. */
export async function issueCode(rawEmail: string, purpose: Purpose): Promise<string> {
  const db = getDatabase();
  const email = normaliseEmail(rawEmail);
  const since = new Date(Date.now() - CODE_WINDOW_MS);
  const [counted] = await db
    .select({ recent: sql<number>`count(*)::int` })
    .from(authCodes)
    .where(
      and(
        eq(authCodes.email, email),
        eq(authCodes.purpose, purpose),
        gt(authCodes.createdAt, since),
      ),
    );
  if ((counted?.recent ?? 0) >= CODE_MAX_PER_WINDOW) {
    throw new HttpError(
      429,
      API_ERROR_CODES.limitReached,
      'Too many codes. Wait a few minutes and try again.',
    );
  }

  const code = newCode();
  await db.transaction(async (tx) => {
    // Only the newest code works.
    await tx
      .update(authCodes)
      .set({ usedAt: new Date() })
      .where(
        and(eq(authCodes.email, email), eq(authCodes.purpose, purpose), isNull(authCodes.usedAt)),
      );
    await tx.insert(authCodes).values({
      email,
      purpose,
      codeHash: hashCode(email, code),
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
  });
  return code;
}

/** Checks a code once. Wrong guesses count, and five end the code. */
export async function consumeCode(rawEmail: string, code: string, purpose: Purpose): Promise<void> {
  const db = getDatabase();
  const email = normaliseEmail(rawEmail);
  const [latest] = await db
    .select()
    .from(authCodes)
    .where(
      and(eq(authCodes.email, email), eq(authCodes.purpose, purpose), isNull(authCodes.usedAt)),
    )
    .orderBy(desc(authCodes.createdAt))
    .limit(1);

  if (!latest || latest.attempts >= CODE_MAX_ATTEMPTS) {
    throw new HttpError(422, API_ERROR_CODES.codeMismatch, WRONG_CODE);
  }
  if (latest.expiresAt.getTime() < Date.now()) {
    throw new HttpError(422, API_ERROR_CODES.codeExpired, EXPIRED);
  }
  if (!/^\d{6}$/.test(code) || !sameHash(latest.codeHash, hashCode(email, code))) {
    await db
      .update(authCodes)
      .set({ attempts: sql`${authCodes.attempts} + 1` })
      .where(eq(authCodes.id, latest.id));
    throw new HttpError(422, API_ERROR_CODES.codeMismatch, WRONG_CODE);
  }
  // Checking "still unused" in the same update stops one code from being used twice.
  const used = await db
    .update(authCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(authCodes.id, latest.id), isNull(authCodes.usedAt)))
    .returning({ id: authCodes.id });
  if (used.length === 0) throw new HttpError(422, API_ERROR_CODES.codeMismatch, WRONG_CODE);
}
