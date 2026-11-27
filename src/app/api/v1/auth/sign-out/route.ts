import { endSession } from '@/server/auth/session';
import { ok, route } from '@/server/http';

export const dynamic = 'force-dynamic';

export const POST = route(async (request) => endSession(request, ok({ signedOut: true })));
