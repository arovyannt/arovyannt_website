import type { NextRequest } from 'next/server';
import {
  ContentClassificationSchema,
  ContentStatusSchema,
  ContentTypeSchema,
} from '@arovyannt/contracts';
import { createContentDraft } from '@arovyannt/auth';
import { apiError, apiOk, requireApiAuth } from '../../../../lib/admin-context';
import { listContentInventory } from '../../../../lib/cms-queries';

export async function GET(req: NextRequest) {
  try {
    const { db } = await requireApiAuth(req, { permission: 'content:read' });
    const sp = req.nextUrl.searchParams;
    const typeParsed = sp.get('contentType')
      ? ContentTypeSchema.safeParse(sp.get('contentType'))
      : null;
    const statusParsed = sp.get('status') ? ContentStatusSchema.safeParse(sp.get('status')) : null;
    const classParsed = sp.get('classification')
      ? ContentClassificationSchema.safeParse(sp.get('classification'))
      : null;

    const data = await listContentInventory(db, {
      q: sp.get('q') ?? undefined,
      contentType: typeParsed?.success ? typeParsed.data : undefined,
      status: statusParsed?.success ? statusParsed.data : undefined,
      classification: classParsed?.success ? classParsed.data : undefined,
      page: Number(sp.get('page') ?? 1) || 1,
      pageSize: Number(sp.get('pageSize') ?? 12) || 12,
    });
    return apiOk(data);
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { db, actor } = await requireApiAuth(req, { permission: 'content:write' });
    const body = (await req.json()) as unknown;
    const result = await createContentDraft(db, actor, body);
    return apiOk(result, 201);
  } catch (err) {
    return apiError(err);
  }
}
