import { getDb } from '@arovyannt/db';
import { AdminShell } from '../../../components/admin-shell';
import { MediaLibraryView } from '../../../components/media-library-view';
import { listMediaInventory } from '../../../lib/cms-queries';
import { getMediaStorage } from '../../../lib/media-storage';
import { requireAdminPage } from '../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function MediaPage() {
  const session = await requireAdminPage('media:read');
  const db = await getDb();
  const initialData = await listMediaInventory(db, { page: 1, pageSize: 12 });
  const { status } = getMediaStorage();
  const isPrivilegedDeleter =
    session.roles.includes('super_administrator') || session.roles.includes('administrator');

  return (
    <AdminShell user={session}>
      <MediaLibraryView
        initialData={initialData}
        storageStatus={status}
        canUpload={session.permissions.includes('media:upload')}
        canDelete={session.permissions.includes('media:delete')}
        currentUserId={session.userId}
        isPrivilegedDeleter={isPrivilegedDeleter}
      />
    </AdminShell>
  );
}
