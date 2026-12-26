export type AppErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'REAUTH_REQUIRED'
  | 'APPROVAL_REQUIRED'
  | 'DEPENDENCY_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface AppErrorOptions {
  code: AppErrorCode;
  message: string;
  statusCode: number;
  correlationId?: string;
  details?: ReadonlyArray<{ field: string; message: string }>;
  cause?: unknown;
}

export class AppError extends Error {
  public readonly code: AppErrorCode;
  public readonly statusCode: number;
  public readonly correlationId?: string;
  public readonly details?: ReadonlyArray<{ field: string; message: string }>;

  constructor(options: AppErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.correlationId = options.correlationId;
    this.details = options.details;
  }
}
