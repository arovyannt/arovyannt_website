import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { rateLimitBuckets, type AppDb } from '@arovyannt/db';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtUtc: string;
}

/**
 * Durable PostgreSQL-backed fixed-window rate limiter.
 * Safe across serverless/multi-instance deployments without external Redis.
 */
export async function consumeRateLimit(
  db: AppDb,
  key: string,
  maxAttempts: number,
  windowMs: number,
  nowMs: number = Date.now(),
): Promise<RateLimitResult> {
  const now = new Date(nowMs);
  const nextWindowEnd = new Date(nowMs + windowMs);

  const [existing] = await db
    .select()
    .from(rateLimitBuckets)
    .where(eq(rateLimitBuckets.key, key))
    .limit(1);

  if (!existing || existing.windowEndsAt.getTime() <= nowMs) {
    await db
      .insert(rateLimitBuckets)
      .values({
        key,
        count: 1,
        windowEndsAt: nextWindowEnd,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: rateLimitBuckets.key,
        set: {
          count: 1,
          windowEndsAt: nextWindowEnd,
          updatedAt: now,
        },
      });
    return {
      allowed: true,
      remaining: Math.max(0, maxAttempts - 1),
      resetAtUtc: nextWindowEnd.toISOString(),
    };
  }

  const [updated] = await db
    .update(rateLimitBuckets)
    .set({
      count: sql`${rateLimitBuckets.count} + 1`,
      updatedAt: now,
    })
    .where(eq(rateLimitBuckets.key, key))
    .returning();

  const count = updated?.count ?? existing.count + 1;
  return {
    allowed: count <= maxAttempts,
    remaining: Math.max(0, maxAttempts - count),
    resetAtUtc: existing.windowEndsAt.toISOString(),
  };
}
