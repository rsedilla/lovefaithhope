import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { log, stackFrames } from './logger.js';

// RFC 9457 Problem Details with a stable `code` (SKILL.md §11.2). No stack traces, SQL,
// internal IDs or echoed input in any error body (§11.3).

export interface FieldError {
  readonly field: string;
  readonly code: string;
}

export interface ProblemBody {
  readonly type: 'about:blank';
  readonly title: string;
  readonly status: number;
  readonly code: string;
  readonly detail?: string;
  readonly errors?: readonly FieldError[];
}

const TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

export function problemBody(
  status: number,
  code: string,
  detail?: string,
  errors?: readonly FieldError[],
): ProblemBody {
  return {
    type: 'about:blank',
    title: TITLES[status] ?? 'Error',
    status,
    code,
    ...(detail ? { detail } : {}),
    ...(errors && errors.length > 0 ? { errors } : {}),
  };
}

/** Throw this from controllers and services for a known, caller-facing error. */
export class ProblemException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    readonly detail?: string,
    readonly errors?: readonly FieldError[],
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(problemBody(status, code, detail, errors), status);
  }
}

export function sendProblem(
  res: Response,
  body: ProblemBody,
  headers: Readonly<Record<string, string>> = {},
): void {
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(body.status).type('application/problem+json').send(JSON.stringify(body));
}

/** Maps every exception to Problem Details. Unknown errors become a generic 500. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    if (exception instanceof ProblemException) {
      sendProblem(res, exception.getResponse() as ProblemBody, exception.headers);
      return;
    }

    if (exception instanceof HttpException) {
      // Framework errors (unknown route, wrong method): keep the status, drop Nest's message.
      const status = exception.getStatus();
      const code =
        status === HttpStatus.NOT_FOUND
          ? 'not_found'
          : status === HttpStatus.METHOD_NOT_ALLOWED
            ? 'method_not_allowed'
            : status === HttpStatus.UNAUTHORIZED
              ? 'unauthorized'
              : status === HttpStatus.FORBIDDEN
                ? 'forbidden'
                : status >= 500
                  ? 'internal_error'
                  : 'bad_request';
      sendProblem(res, problemBody(status, code));
      return;
    }

    log('error', 'unhandled_error', {
      reqId: res.locals.reqId as string | undefined,
      method: req.method,
      errorName: exception instanceof Error ? exception.name : typeof exception,
      stack: stackFrames(exception),
    });
    sendProblem(res, problemBody(500, 'internal_error', 'Something went wrong on our side.'));
  }
}
