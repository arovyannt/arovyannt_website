import { toNextJsHandler } from 'better-auth/next-js';
import { createAuth } from '@arovyannt/auth';
import { getDb } from '@arovyannt/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const db = await getDb();
  const handler = toNextJsHandler(createAuth(db));
  return handler.GET(req);
}

export async function POST(req: Request) {
  const db = await getDb();
  const handler = toNextJsHandler(createAuth(db));
  return handler.POST(req);
}
