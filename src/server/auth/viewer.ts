import 'server-only';
import { eq } from 'drizzle-orm';
import type { Viewer } from '@/features/session/types';
import { getDatabase } from '../db/client';
import { merchants, studentProfiles, universities } from '../db/schema';
import type { SessionUser } from './session';

/** The same Viewer shape the mock returns from /session. */
export async function toViewer(user: SessionUser | null): Promise<Viewer> {
  if (!user) return { kind: 'visitor' };
  const db = getDatabase();

  if (user.role === 'admin') {
    return { kind: 'admin', id: user.id, name: user.name, email: user.email };
  }

  if (user.role !== 'student') {
    const [merchant] = user.merchantId
      ? await db.select().from(merchants).where(eq(merchants.id, user.merchantId)).limit(1)
      : [];
    return {
      kind: 'merchant',
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      merchant: {
        id: merchant?.id ?? '',
        name: merchant?.name ?? '',
        status: merchant?.status ?? 'applied',
        rejectionReason: merchant?.rejectionReason ?? null,
      },
    };
  }

  const [row] = await db
    .select({ profile: studentProfiles, university: universities })
    .from(studentProfiles)
    .leftJoin(universities, eq(universities.id, studentProfiles.universityId))
    .where(eq(studentProfiles.userId, user.id))
    .limit(1);
  const profile = row?.profile;
  const university = row?.university;
  return {
    kind: 'student',
    id: user.id,
    name: user.name,
    email: user.email,
    university: university && university.emailDomains.length > 0 ? university.name : null,
    verification: {
      status: profile?.status ?? 'unverified',
      method: profile?.method ?? null,
      methodLabel: profile?.methodLabel ?? null,
      rejectionReason: profile?.rejectionReason ?? null,
      submittedAt: profile?.submittedAt?.toISOString() ?? null,
    },
  };
}
