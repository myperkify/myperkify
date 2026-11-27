import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { API_ERROR_CODES } from '@/lib/api/types';
import { consumeCode } from '@/server/auth/codes';
import { normaliseEmail } from '@/server/auth/crypto';
import { startSession } from '@/server/auth/session';
import { toViewer } from '@/server/auth/viewer';
import { getDatabase } from '@/server/db/client';
import { users } from '@/server/db/schema';
import { HttpError, ok, readJson, route } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Step 2 of sign-in: check the code and start a session. Returns the Viewer. */
export const POST = route(async (request) => {
  const body = await readJson(
    request,
    z.object({ email: z.string().max(254), code: z.string().max(12) }),
  );
  const email = normaliseEmail(body.email);
  await consumeCode(email, body.code.trim(), 'sign_in');
  const [user] = await getDatabase().select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || user.disabledAt) {
    throw new HttpError(401, API_ERROR_CODES.unauthenticated, 'Sign in to continue.');
  }
  return startSession(ok(await toViewer(user)), user.id);
});
