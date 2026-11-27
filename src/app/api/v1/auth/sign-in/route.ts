import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { API_ERROR_CODES } from '@/lib/api/types';
import { issueCode } from '@/server/auth/codes';
import { normaliseEmail } from '@/server/auth/crypto';
import { getDatabase } from '@/server/db/client';
import { users } from '@/server/db/schema';
import { sendEmail } from '@/server/email/send';
import { HttpError, ok, readJson, route } from '@/server/http';

export const dynamic = 'force-dynamic';

const NO_ACCOUNT = "We couldn't find an account with that email.";

/** Step 1 of sign-in: email a 6-digit code. Same contract as the mock's POST /auth/sign-in. */
export const POST = route(async (request) => {
  const body = await readJson(request, z.object({ email: z.string().max(254) }));
  const email = normaliseEmail(body.email);
  const [user] = await getDatabase().select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || user.disabledAt) {
    throw new HttpError(404, API_ERROR_CODES.notFound, NO_ACCOUNT, { email: NO_ACCOUNT });
  }
  const code = await issueCode(email, 'sign_in');
  await sendEmail({
    to: email,
    subject: `${code} is your MyPerkify code`,
    text: `Your MyPerkify sign-in code is ${code}. It works for 10 minutes.\n\nIf you didn't ask for it, you can ignore this email.`,
  });
  return ok({ sent: true });
});
