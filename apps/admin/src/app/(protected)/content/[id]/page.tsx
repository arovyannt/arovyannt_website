import { notFound } from 'next/navigation';
import { getDb } from '@arovyannt/db';
import { AdminShell } from '../../../../components/admin-shell';
import { ContentDetailView } from '../../../../components/content-detail-view';
import { getContentDetail } from '../../../../lib/cms-queries';
import { requireAdminPage } from '../../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function ContentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdminPage('content:read');
  const { id } = await params;
  const db = await getDb();
  const detail = await getContentDetail(db, id);
  if (!detail) {
    notFound();
  }

  return (
    <AdminShell user={session}>
      <ContentDetailView
        initialDetail={detail}
        currentUserId={session.userId}
        permissions={session.permissions}
        isRoutineFresh={session.isRoutineFresh}
        isCriticalFresh={session.isCriticalFresh}
      />
    </AdminShell>
  );
}
