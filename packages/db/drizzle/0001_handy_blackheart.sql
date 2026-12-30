ALTER TABLE "approval_requests" DROP CONSTRAINT "approval_requests_quorum_check";--> statement-breakpoint
ALTER TABLE "governance_policies" DROP CONSTRAINT "governance_policies_quorum_check";--> statement-breakpoint
ALTER TABLE "approval_requests" ADD COLUMN "threshold_mode" text DEFAULT 'fixed_count' NOT NULL;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD COLUMN "voting_population" text DEFAULT 'active_directors_excluding_requester' NOT NULL;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD COLUMN "eligible_voter_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD COLUMN "eligible_denominator" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD COLUMN "deadlock_state" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "governance_policies" ADD COLUMN "threshold_mode" text DEFAULT 'all_other_active_directors' NOT NULL;--> statement-breakpoint
ALTER TABLE "governance_policies" ADD COLUMN "threshold_fixed_count" integer;--> statement-breakpoint
ALTER TABLE "governance_policies" ADD COLUMN "voting_population" text DEFAULT 'active_directors_excluding_requester' NOT NULL;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_threshold_mode_check" CHECK ("approval_requests"."threshold_mode" IN ('fixed_count', 'all_other_active_directors', 'simple_majority', 'supermajority_two_thirds'));--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_population_check" CHECK ("approval_requests"."voting_population" IN ('active_directors_excluding_requester', 'all_active_directors'));--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_eligible_counts_check" CHECK ("approval_requests"."eligible_voter_count" >= 0 AND "approval_requests"."eligible_denominator" >= 0);--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_quorum_check" CHECK ("approval_requests"."quorum_required" >= 1);--> statement-breakpoint
ALTER TABLE "governance_policies" ADD CONSTRAINT "governance_policies_threshold_mode_check" CHECK ("governance_policies"."threshold_mode" IN ('fixed_count', 'all_other_active_directors', 'simple_majority', 'supermajority_two_thirds'));--> statement-breakpoint
ALTER TABLE "governance_policies" ADD CONSTRAINT "governance_policies_population_check" CHECK ("governance_policies"."voting_population" IN ('active_directors_excluding_requester', 'all_active_directors'));--> statement-breakpoint
ALTER TABLE "governance_policies" ADD CONSTRAINT "governance_policies_fixed_count_check" CHECK ("governance_policies"."threshold_fixed_count" IS NULL OR "governance_policies"."threshold_fixed_count" >= 1);--> statement-breakpoint
ALTER TABLE "governance_policies" ADD CONSTRAINT "governance_policies_quorum_check" CHECK ("governance_policies"."required_quorum" >= 1);