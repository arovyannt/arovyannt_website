import { z } from 'zod';

/**
 * Service health endpoint contract.
 * Requirement refs: 17-M02, 17-M03.
 */
export const ServiceNameSchema = z.enum(['web', 'admin']);
export type ServiceName = z.infer<typeof ServiceNameSchema>;

export const AppEnvironmentSchema = z.enum([
  'development',
  'preview',
  'staging',
  'production',
  'test',
]);
export type AppEnvironment = z.infer<typeof AppEnvironmentSchema>;

export const DependencyCheckStatusSchema = z.enum(['ok', 'degraded', 'not_configured', 'down']);
export type DependencyCheckStatus = z.infer<typeof DependencyCheckStatusSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  service: ServiceNameSchema,
  environment: AppEnvironmentSchema,
  version: z.string().min(1),
  timestamp: z.iso.datetime({ offset: true }),
  checks: z.object({
    app: DependencyCheckStatusSchema,
    database: DependencyCheckStatusSchema,
  }),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
