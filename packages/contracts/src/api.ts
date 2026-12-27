import { z } from 'zod';

/**
 * Standard machine-readable error codes shared across web & admin APIs.
 * Requirement refs: 15-M05, 15-M09.
 */
export const ApiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'REAUTH_REQUIRED',
  'APPROVAL_REQUIRED',
  'DEPENDENCY_UNAVAILABLE',
  'INTERNAL_ERROR',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiFieldErrorSchema = z.object({
  field: z.string().min(1),
  message: z.string().min(1),
});
export type ApiFieldError = z.infer<typeof ApiFieldErrorSchema>;

export const ApiErrorResponseSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    correlationId: z.string().min(1),
    details: z.array(ApiFieldErrorSchema).optional(),
  }),
  timestamp: z.iso.datetime({ offset: true }),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export function createApiSuccessSchema<T extends z.ZodType>(dataSchema: T) {
  return z.object({
    ok: z.literal(true),
    data: dataSchema,
    correlationId: z.string().min(1),
    timestamp: z.iso.datetime({ offset: true }),
  });
}

export type ApiSuccessResponse<T> = {
  ok: true;
  data: T;
  correlationId: string;
  timestamp: string;
};
