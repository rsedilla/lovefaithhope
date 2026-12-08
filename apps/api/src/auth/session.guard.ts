import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import {
  type Principal,
  PUBLIC_KEY,
  ROLES_KEY,
  type SessionStageName,
  STAGES_KEY,
} from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import type { HumanRole } from '../db/app-db.js';
import type { SlidingWindowLimiter } from '../assessment-requests/rate-limiter.js';
import { tooManyAttempts } from './answers.js';
import { AuthService } from './auth.service.js';
import { clearSessionCookie, readSessionId } from './cookie.js';

// The global guard (SKILL.md §4.3, §4.4): deny by default. Reads the session cookie, finds the session through
// its hash (lfh_auth), and checks the route's rule. The role always comes from app_user, never from the request
// or the cookie (§3.8, §4.19). Public routes don't look the session up.

const PRINCIPAL = 'principal';

function unauthorized(res: Response, hadCookie: boolean): ProblemException {
  if (hadCookie) {
    clearSessionCookie(res); // the cookie names no live session: drop it (case 11)
  }
  return new ProblemException(401, 'unauthorized', 'Please sign in.');
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets) === true) {
      return true;
    }
    const roles = this.reflector.getAllAndOverride<HumanRole[] | undefined>(ROLES_KEY, targets);
    const stages = this.reflector.getAllAndOverride<SessionStageName[] | undefined>(STAGES_KEY, targets);
    if (!roles && !stages) {
      // The start-up check stops this; refuse anyway (deny by default).
      throw new ProblemException(403, 'forbidden');
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const sessionId = readSessionId(req);
    const principal = sessionId ? await this.auth.lookup(sessionId) : null;
    if (!principal) {
      throw unauthorized(res, typeof req.headers.cookie === 'string' && req.headers.cookie.length > 0);
    }

    if (stages) {
      if (!stages.includes(principal.stage)) {
        throw new ProblemException(403, 'forbidden');
      }
    } else if (roles) {
      if (principal.stage !== 'ready') {
        // Staff who haven't passed the second factor reach nothing else (§3.13, case 10).
        throw new ProblemException(401, 'second_factor_required', 'Please finish signing in.');
      }
      if (!roles.includes(principal.role)) {
        throw new ProblemException(403, 'forbidden');
      }
    }
    res.locals[PRINCIPAL] = principal;
    return true;
  }
}

/** The signed-in person, as the session guard found them. */
export const CurrentPrincipal = createParamDecorator((_data: unknown, ctx: ExecutionContext): Principal => {
  const principal = ctx.switchToHttp().getResponse<Response>().locals[PRINCIPAL] as Principal | undefined;
  if (!principal) {
    throw new ProblemException(401, 'unauthorized', 'Please sign in.');
  }
  return principal;
});

export const AUTH_IP_LIMITER = Symbol('AUTH_IP_LIMITER');

/** §3.18: 20 attempts per IP per 15 minutes across the sign-in, code and invite routes. Before validation. */
@Injectable()
export class AuthIpLimitGuard implements CanActivate {
  constructor(@Inject(AUTH_IP_LIMITER) private readonly limiter: SlidingWindowLimiter) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const decision = this.limiter.hit(req.ip ?? 'unknown');
    if (!decision.allowed) {
      throw tooManyAttempts(new Date(Date.now() + decision.retryAfterSeconds * 1000));
    }
    return true;
  }
}
