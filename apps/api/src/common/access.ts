import { SetMetadata, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import type { HumanRole } from '../db/app-db.js';

// Deny by default (SKILL.md §4.3). Every route says who may call it, with exactly one of:
//   @Public()           no session needed (the session, if any, is still read: sign-in replaces it, sign-out ends it)
//   @Roles(...)         a live session whose second factor is done (staff, §3.13) and whose role is listed
//   @SessionStage(...)  a live session in one of the listed stages; only the sign-in step routes use it
// The global SessionGuard (auth/session.guard.ts) enforces them; a route with none fails the start-up check.

export const PUBLIC_KEY = 'lfh:public';
export const ROLES_KEY = 'lfh:roles';
export const STAGES_KEY = 'lfh:stages';

/**
 * Where a live session stands. `ready`: a parent, or staff whose second factor is done in this session.
 * `second_factor`: staff with TOTP enrolled, code not given yet. `enrol`: staff with no TOTP enrolled yet.
 */
export type SessionStageName = 'ready' | 'second_factor' | 'enrol';

export const STAFF_ROLES: readonly HumanRole[] = ['therapist', 'coordinator', 'admin'];
/** Office: coordinator or admin (ADR 0002 roles table). */
export const OFFICE_ROLES: readonly HumanRole[] = ['coordinator', 'admin'];

/** Marks a route (or a whole controller) as reachable without signing in. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_KEY, true);

/** Signed in, second factor done where it applies, and one of these roles. */
export const Roles = (...roles: HumanRole[]): MethodDecorator & ClassDecorator => SetMetadata(ROLES_KEY, roles);

/** Signed in, in one of these stages, any role. Only for the sign-in steps themselves (DM 1.1 exceptions). */
export const SessionStage = (...stages: SessionStageName[]): MethodDecorator & ClassDecorator =>
  SetMetadata(STAGES_KEY, stages);

/** Who is calling, as the session guard found them. Never taken from the request body. */
export interface Principal {
  readonly userId: string;
  readonly role: HumanRole;
  readonly stage: SessionStageName;
  readonly email: string;
  readonly displayName: string;
  /** SHA-256 of the session cookie: the only handle lfh_auth uses for the signed-in user (§3.19). */
  readonly sessionHash: Buffer;
}

function hasRule(target: object): boolean {
  return (
    Reflect.getMetadata(PUBLIC_KEY, target) === true ||
    Array.isArray(Reflect.getMetadata(ROLES_KEY, target)) ||
    Array.isArray(Reflect.getMetadata(STAGES_KEY, target))
  );
}

/**
 * Start-up check (SKILL.md §4.3): every route handler must say who may call it. Returns the handlers that
 * don't, as "Controller.method". createApp refuses to start if any are found.
 */
export function routesWithoutAccessRule(controllers: readonly Type<unknown>[]): string[] {
  const missing: string[] = [];
  for (const controller of controllers) {
    const proto = controller.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor') {
        continue;
      }
      const handler = proto[name];
      if (typeof handler !== 'function') {
        continue;
      }
      const isRoute =
        Reflect.getMetadata(METHOD_METADATA, handler) !== undefined &&
        Reflect.getMetadata(PATH_METADATA, handler) !== undefined;
      if (isRoute && !hasRule(controller) && !hasRule(handler)) {
        missing.push(`${controller.name}.${name}`);
      }
    }
  }
  return missing;
}

/** Every route with its rule, for the permission tests (case 10). */
export interface RouteRule {
  readonly route: string;
  readonly method: number;
  readonly path: string;
  readonly roles: readonly HumanRole[] | null;
  readonly isPublic: boolean;
  readonly stages: readonly SessionStageName[] | null;
}

export function routeRules(controllers: readonly Type<unknown>[]): RouteRule[] {
  const out: RouteRule[] = [];
  for (const controller of controllers) {
    const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
    const proto = controller.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (name === 'constructor' || typeof handler !== 'function') {
        continue;
      }
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
      const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
      if (method === undefined || path === undefined) {
        continue;
      }
      const pick = <T>(key: string): T | undefined =>
        (Reflect.getMetadata(key, handler) as T | undefined) ?? (Reflect.getMetadata(key, controller) as T | undefined);
      out.push({
        route: `${controller.name}.${name}`,
        method,
        path: `/${[base, path].filter((p) => p && p !== '/').join('/')}`.replace(/\/+/g, '/'),
        roles: pick<HumanRole[]>(ROLES_KEY) ?? null,
        isPublic: pick<boolean>(PUBLIC_KEY) === true,
        stages: pick<SessionStageName[]>(STAGES_KEY) ?? null,
      });
    }
  }
  return out;
}
