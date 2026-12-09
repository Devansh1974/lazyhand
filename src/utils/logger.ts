export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

export interface Logger {
  debug: (message: string, details?: unknown) => void;
  info: (message: string, details?: unknown) => void;
  warn: (message: string, details?: unknown) => void;
  error: (message: string, details?: unknown) => void;
}

/**
 * Creates a scoped logger for a specific LazyHand module.
 */
export function createLogger(scope: string): Logger {
  const prefix = `[LazyHand:${scope}]`;

  const log = (level: LogLevel, message: string, details?: unknown): void => {
    const formatted = `${prefix} ${message}`;
    if (details !== undefined) {
      console[level](formatted, details);
    } else {
      console[level](formatted);
    }
  };

  return {
    debug: (message, details) => log('debug', message, details),
    info: (message, details) => log('info', message, details),
    warn: (message, details) => log('warn', message, details),
    error: (message, details) => log('error', message, details),
  };
}
