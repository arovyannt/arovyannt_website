import { getDb } from '@arovyannt/db';
import { AdminShell } from '../../../components/admin-shell';
import { ContentInventoryView } from '../../../components/content-inventory-view';
import { listContentInventory } from '../../../lib/cms-queries';
import { requireAdminPage } from '../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function ContentPage() {
  const session = await requireAdminPage('content:read');
  const db = await getDb();
  const initialData = await listContentInventory(db, { page: 1, pageSize: 12 });

  return (
    <AdminShell user={session}>
      <ContentInventoryView
        initialData={initialData}
        canWrite={session.permissions.includes('content:write')}
      />
    </AdminShell>
  );
}
