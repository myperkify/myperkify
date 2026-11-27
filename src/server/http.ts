import 'server-only';
import type { z } from 'zod';
import { API_ERROR_CODES } from '@/lib/api/types';

/** The same response envelope the mock API uses, so the frontend needs no changes. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export function ok<T>(data: T, status = 200): Response {
  return Response.json({ data }, { status });
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const body: unknown = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(
      422,
      API_ERROR_CODES.validation,
      'That request was not valid. Refresh and try again.',
    );
  }
  return parsed.data;
}

/** Wraps a route handler: known errors become JSON, anything else a logged 500. */
export function route<A extends unknown[]>(
  handler: (request: Request, ...args: A) => Promise<Response>,
) {
  return async (request: Request, ...args: A): Promise<Response> => {
    try {
      return await handler(request, ...args);
    } catch (error) {
      if (error instanceof HttpError) {
        return Response.json(
          { error: { code: error.code, message: error.message, fields: error.fields } },
          { status: error.status },
        );
      }
      console.error('[api]', error);
      return Response.json(
        { error: { code: API_ERROR_CODES.unknown, message: 'Something went wrong. Try again.' } },
        { status: 500 },
      );
    }
  };
}
