import { asc } from 'drizzle-orm';
import { getActiveDirectorIds, getOperatingMode, listGovernanceRequests } from '@arovyannt/auth';
import { getAdminRuntimeEnv, getDb, governancePolicies } from '@arovyannt/db';
import { AdminShell } from '../../../components/admin-shell';
import { GovernanceView } from '../../../components/governance-view';
import { requireAdminPage } from '../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function GovernancePage() {
  const session = await requireAdminPage('governance:requests:read');
  const db = await getDb();
  const runtime = getAdminRuntimeEnv();
  const perms = new Set(session.permissions);

  const canReadPolicies = perms.has('governance:policies:read');
  const canCreateRequests = perms.has('governance:requests:create');
  const canManagePolicies = perms.has('governance:policies:manage');
  const canManageMode = perms.has('governance:mode:manage');
  const canReview = perms.has('governance:requests:review');
  const canExecute = perms.has('governance:requests:execute');

  const [operatingMode, policies, requests, activeDirectors] = await Promise.all([
    getOperatingMode(db),
    canReadPolicies
      ? db.select().from(governancePolicies).orderBy(asc(governancePolicies.key))
      : Promise.resolve([]),
    listGovernanceRequests(db),
    getActiveDirectorIds(db),
  ]);

  return (
    <AdminShell user={session}>
      <GovernanceView
        initialData={{
          currentUserId: session.userId,
          isFresh: session.isCriticalFresh,
          isRoutineFresh: session.isRoutineFresh,
          isCriticalFresh: session.isCriticalFresh,
          freshAuthPolicy: session.freshAuthPolicy,
          isProduction: runtime.appEnv === 'production',
          activeDirectorCount: activeDirectors.length,
          canCreateRequests,
          canReadPolicies,
          canManagePolicies,
          canManageMode,
          canReview,
          canExecute,
          operatingMode,
          policies: policies.map((p) => ({
            key: p.key,
            label: p.label,
            description: p.description,
            category: p.category,
            isEnabled: p.isEnabled,
            isMandatoryCore: p.isMandatoryCore,
            requiredQuorum: p.requiredQuorum,
            thresholdMode: p.thresholdMode,
            thresholdFixedCount: p.thresholdFixedCount,
            votingPopulation: p.votingPopulation,
            revision: p.revision,
          })),
          requests: requests.map((r) => ({
            id: r.id,
            requestType: r.requestType,
            title: r.title,
            summary: r.summary,
            targetResourceType: r.targetResourceType,
            targetResourceId: r.targetResourceId,
            targetRevision: r.targetRevision,
            payloadHash: r.payloadHash,
            quorumRequired: r.quorumRequired,
            thresholdMode: r.thresholdMode,
            votingPopulation: r.votingPopulation,
            eligibleVoterCount: r.eligibleVoterCount,
            eligibleDenominator: r.eligibleDenominator,
            deadlockState: r.deadlockState,
            status: r.status,
            operatingMode: r.operatingMode,
            requestedByUserId: r.requestedByUserId,
            executedAt: r.executedAt?.toISOString() ?? null,
            createdAt: r.createdAt.toISOString(),
            decisions: r.decisions.map((d) => ({
              ...d,
              createdAt: d.createdAt.toISOString(),
            })),
            comments: r.comments.map((c) => ({
              ...c,
              createdAt: c.createdAt.toISOString(),
            })),
          })),
        }}
      />
    </AdminShell>
  );
}
