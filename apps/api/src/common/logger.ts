import type { LoggerService } from '@nestjs/common';

// Structured JSON logs with a request ID (SKILL.md §10.8). Callers pass an event name and an
// allow-listed set of fields. Never pass names, emails, phone numbers, message text,
// request bodies, cookies, Zoom links, IP addresses or fee amounts.

export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

/** Values allowed in a log line: short codes and numbers only. */
export type LogFields = Readonly<Record<string, string | number | boolean | null | undefined>>;

export type LogSink = (line: string) => void;

const defaultSink: LogSink = (line) => {
  process.stdout.write(`${line}\n`);
};

let sink: LogSink = defaultSink;

/** Tests swap the sink to inspect what would be written. */
export function setLogSink(next: LogSink | null): void {
  sink = next ?? defaultSink;
}

export function log(level: LogLevel, event: string, fields: LogFields = {}): void {
  sink(JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));
}

/** Only the stack frames, never the first line: an error message can quote input. */
export function stackFrames(error: unknown): string | undefined {
  if (!(error instanceof Error) || typeof error.stack !== 'string') {
    return undefined;
  }
  return error.stack
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .slice(0, 8)
    .map((line) => line.trim())
    .join(' | ');
}

/**
 * Logger handed to Nest. Nest's own messages (route mapping, start-up) hold no personal
 * data. Error stacks from Nest are reduced to frames so an exception message can't leak.
 */
export class JsonLogger implements LoggerService {
  log(message: unknown, context?: string): void {
    log('info', 'nest', { context, detail: typeof message === 'string' ? message : 'object' });
  }

  error(message: unknown, stack?: unknown, context?: string): void {
    const frames =
      typeof stack === 'string'
        ? stack
            .split('\n')
            .filter((l) => l.trimStart().startsWith('at '))
            .slice(0, 8)
            .map((l) => l.trim())
            .join(' | ')
        : undefined;
    log('error', 'nest_error', {
      context: typeof context === 'string' ? context : undefined,
      errorName: message instanceof Error ? message.name : 'Error',
      stack: frames,
    });
  }

  warn(message: unknown, context?: string): void {
    log('warn', 'nest', { context, detail: typeof message === 'string' ? message : 'object' });
  }

  debug(): void {
    // Debug output is off in every environment.
  }

  verbose(): void {
    // Verbose output is off in every environment.
  }
}
