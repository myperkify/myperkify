import { currentUser } from '@/server/auth/session';
import { toViewer } from '@/server/auth/viewer';
import { ok, route } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Who is signed in. A visitor gets { kind: 'visitor' }, never an error. */
export const GET = route(async (request) => ok(await toViewer(await currentUser(request))));
