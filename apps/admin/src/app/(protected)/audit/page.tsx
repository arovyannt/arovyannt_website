import { searchAuditEvents } from '@arovyannt/auth';
import { getDb } from '@arovyannt/db';
import { AdminShell } from '../../../components/admin-shell';
import { AuditView } from '../../../components/audit-view';
import { requireAdminPage } from '../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function AuditPage() {
  const session = await requireAdminPage('audit:events:read');
  const db = await getDb();
  const results = await searchAuditEvents(db, { page: 1, pageSize: 20 });

  return (
    <AdminShell user={session}>
      <AuditView
        initialData={{
          ...results,
          items: results.items.map((row) => ({
            id: row.id,
            occurredAtUtc: row.occurredAtUtc.toISOString(),
            actorId: row.actorId,
            actorRole: row.actorRole,
            category: row.category,
            action: row.action,
            outcome: row.outcome,
            entityType: row.entityType,
            entityId: row.entityId,
            revision: row.revision,
            correlationId: row.correlationId,
            beforeRedactedJson: row.beforeRedactedJson,
            afterRedactedJson: row.afterRedactedJson,
            changedFieldsJson: row.changedFieldsJson ?? [],
            redactedFieldsJson: row.redactedFieldsJson ?? [],
            referenceRevisionId: row.referenceRevisionId,
            referenceHash: row.referenceHash,
            previousEventHash: row.previousEventHash,
            eventHash: row.eventHash,
          })),
        }}
      />
    </AdminShell>
  );
}
