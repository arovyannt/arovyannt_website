import { z } from 'zod';

/**
 * Sentinel & transactional notification event contract.
 * Never include sensitive customer data in Telegram payloads.
 * Requirement refs: 13-M04, 13-M08, 13-M09, 13-M10, 15-M07.
 */
export const NotificationChannelSchema = z.enum(['in_app', 'email', 'telegram']);
export type NotificationChannel = z.infer<typeof NotificationChannelSchema>;

export const NotificationSeveritySchema = z.enum(['info', 'warning', 'critical']);
export type NotificationSeverity = z.infer<typeof NotificationSeveritySchema>;

export const NotificationDeliveryStatusSchema = z.enum([
  'pending',
  'sent',
  'delivered',
  'failed',
  'suppressed',
]);
export type NotificationDeliveryStatus = z.infer<typeof NotificationDeliveryStatusSchema>;

export const NotificationEventSchema = z
  .object({
    eventId: z.string().min(1),
    dedupKey: z.string().min(1).max(160),
    templateKey: z.string().min(1).max(120),
    channel: NotificationChannelSchema,
    severity: NotificationSeveritySchema,
    status: NotificationDeliveryStatusSchema,
    attempts: z.number().int().nonnegative(),
    createdAtUtc: z.iso.datetime({ offset: true }),
    correlationId: z.string().min(1),
    containsCustomerPii: z.boolean().default(false),
    payload: z.record(z.string(), z.unknown()),
  })
  .superRefine((event, ctx) => {
    if (event.channel === 'telegram' && event.containsCustomerPii) {
      ctx.addIssue({
        code: 'custom',
        path: ['containsCustomerPii'],
        message: 'Sensitive customer data must never be dispatched to Telegram.',
      });
    }
  });
export type NotificationEvent = z.infer<typeof NotificationEventSchema>;
