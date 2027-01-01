import type { NextRequest } from 'next/server';
import { cancelContentSchedule } from '@arovyannt/auth';
import { apiError, apiOk, requireApiAuth } from '../../../../../../../lib/admin-context';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string; scheduleId: string }> },
) {
  try {
    const { db, actor } = await requireApiAuth(req, { permission: 'content:schedule' });
    const { scheduleId } = await context.params;
    const result = await cancelContentSchedule(db, actor, scheduleId);
    return apiOk(result);
  } catch (err) {
    return apiError(err);
  }
}
