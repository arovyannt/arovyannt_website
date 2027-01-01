import { notFound } from 'next/navigation';
import { getDb } from '@arovyannt/db';
import { AdminShell } from '../../../../components/admin-shell';
import { ContentDetailView } from '../../../../components/content-detail-view';
import { getContentDetail } from '../../../../lib/cms-queries';
import { requireAdminPage } from '../../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function ContentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await requireAdminPage('content:read');
  const { id } = await params;
  const sp = await searchParams;
  const initialTab = sp.tab === 'workflow' ? 'workflow' : 'editor';
  const db = await getDb();
  const detail = await getContentDetail(db, id);
  if (!detail) {
    notFound();
  }

  return (
    <AdminShell user={session}>
      <ContentDetailView
        initialDetail={detail}
        initialTab={initialTab}
        currentUserId={session.userId}
        permissions={session.permissions}
        isRoutineFresh={session.isRoutineFresh}
        isCriticalFresh={session.isCriticalFresh}
        googleConfigured={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
      />
    </AdminShell>
  );
}
