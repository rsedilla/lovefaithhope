import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { log } from './logger.js';
import { problemBody, sendProblem } from './problem.js';

// Plain Express middleware that runs before Nest routing.

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Request ID, `Cache-Control: no-store` on every response (SKILL.md §9.8), and one access
 * log line per request with method, matched route, status and duration only (§10.8): no
 * query string, body, IP, cookie or header values.
 */
export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const reqId = randomUUID();
  const started = process.hrtime.bigint();
  res.locals.reqId = reqId;
  res.setHeader('X-Request-Id', reqId);
  res.setHeader('Cache-Control', 'no-store');
  res.on('finish', () => {
    const route = (req.route as { path?: string } | undefined)?.path;
    log(res.statusCode >= 500 ? 'error' : 'info', 'request', {
      reqId,
      method: req.method,
      route: route ? `${req.baseUrl}${route}` : 'unmatched',
      status: res.statusCode,
      ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
    });
  });
  next();
}

/**
 * SKILL.md §3.12: a state-changing request must come from our own origin and carry a JSON
 * body. Checked before the body is parsed.
 */
export function sameOriginJsonOnly(allowedOrigin: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!STATE_CHANGING.has(req.method)) {
      next();
      return;
    }
    if (req.get('origin') !== allowedOrigin) {
      sendProblem(res, problemBody(403, 'origin_not_allowed'));
      return;
    }
    const contentType = (req.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (contentType !== 'application/json') {
      sendProblem(res, problemBody(415, 'unsupported_media_type', 'Send the request as JSON.'));
      return;
    }
    next();
  };
}

interface BodyParserError {
  readonly type?: string;
  readonly status?: number;
}

/**
 * Turns body-parser failures into Problem Details. The parser's own message can quote the
 * raw body, so it is never sent or logged (SKILL.md §10.8, §11.3).
 */
export function bodyParserErrors(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const e = err as BodyParserError | undefined;
  if (e?.type === 'entity.parse.failed') {
    sendProblem(res, problemBody(400, 'invalid_json', 'The request body is not valid JSON.'));
    return;
  }
  if (e?.type === 'entity.too.large') {
    sendProblem(res, problemBody(413, 'payload_too_large'));
    return;
  }
  if (typeof e?.status === 'number' && e.status >= 400 && e.status < 500) {
    sendProblem(res, problemBody(400, 'bad_request'));
    return;
  }
  next(err);
}
