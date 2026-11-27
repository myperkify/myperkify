import 'server-only';
import { and, eq, gt } from 'drizzle-orm';
import { API_ERROR_CODES } from '@/lib/api/types';
import { getDatabase } from '../db/client';
import { sessions, users } from '../db/schema';
import { HttpError } from '../http';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  hashToken,
  newSessionToken,
  readCookie,
  sessionCookie,
} from './crypto';

export type SessionUser = typeof users.$inferSelect;

const secure = () => process.env.NODE_ENV === 'production';

/** Starts a session and sets its cookie on the response. */
export async function startSession(response: Response, userId: string): Promise<Response> {
  const token = newSessionToken();
  await getDatabase()
    .insert(sessions)
    .values({
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });
  response.headers.append('set-cookie', sessionCookie(token, secure()));
  return response;
}

export async function endSession(request: Request, response: Response): Promise<Response> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token)
    await getDatabase()
      .delete(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)));
  response.headers.append('set-cookie', sessionCookie(null, secure()));
  return response;
}

export async function currentUser(request: Request): Promise<SessionUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const [row] = await getDatabase()
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row || row.user.disabledAt) return null;
  return row.user;
}

export async function requireUser(request: Request): Promise<SessionUser> {
  const user = await currentUser(request);
  if (!user) throw new HttpError(401, API_ERROR_CODES.unauthenticated, 'Sign in to continue.');
  return user;
}

/** Every staff endpoint starts here. Hiding a page is never the protection. */
export async function requireRole(
  request: Request,
  ...roles: SessionUser['role'][]
): Promise<SessionUser> {
  const user = await requireUser(request);
  if (!roles.includes(user.role)) {
    throw new HttpError(403, API_ERROR_CODES.forbidden, "You don't have access to that.");
  }
  return user;
}
