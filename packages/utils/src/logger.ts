import { redactRecord } from './redaction';
import { nowUtcIso } from './time';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  level: LogLevel;
  service: 'web' | 'admin' | 'shared';
  message: string;
  timestamp: string;
  correlationId?: string;
  context?: Record<string, unknown>;
}

export interface Logger {
  debug: (message: string, context?: Record<string, unknown>, correlationId?: string) => void;
  info: (message: string, context?: Record<string, unknown>, correlationId?: string) => void;
  warn: (message: string, context?: Record<string, unknown>, correlationId?: string) => void;
  error: (message: string, context?: Record<string, unknown>, correlationId?: string) => void;
}

function writeLog(entry: StructuredLogEntry): void {
  const safeEntry: StructuredLogEntry = {
    ...entry,
    context: entry.context ? redactRecord(entry.context) : undefined,
  };
  const serialized = JSON.stringify(safeEntry);
  if (entry.level === 'error') {
    console.error(serialized);
  } else if (entry.level === 'warn') {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

export function createLogger(service: StructuredLogEntry['service']): Logger {
  const emit =
    (level: LogLevel) =>
    (message: string, context?: Record<string, unknown>, correlationId?: string) => {
      writeLog({
        level,
        service,
        message,
        timestamp: nowUtcIso(),
        correlationId,
        context,
      });
    };

  return {
    debug: emit('debug'),
    info: emit('info'),
    warn: emit('warn'),
    error: emit('error'),
  };
}
