import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  SetMetadata,
  type Type,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import { ProblemException } from './problem.js';

// Deny by default (SKILL.md §4.3). Launch 1 has no sign-in (§3.1), so the only way to open a
// route is @Public(). Launch 2 adds @Roles(...) and the session guard here, in one place.

export const PUBLIC_KEY = 'lfh:public';

/** Marks a route (or a whole controller) as reachable without signing in. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_KEY, true);

@Injectable()
export class DenyByDefaultGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) {
      return true;
    }
    throw new ProblemException(401, 'unauthorized');
  }
}

/**
 * Start-up check (SKILL.md §4.3): every route handler must say who may call it. Returns the
 * handlers that don't, as "Controller.method". main.ts refuses to start if any are found.
 */
export function routesWithoutAccessRule(controllers: readonly Type<unknown>[]): string[] {
  const missing: string[] = [];
  for (const controller of controllers) {
    const classPublic = Reflect.getMetadata(PUBLIC_KEY, controller) === true;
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
      if (!isRoute) {
        continue;
      }
      const handlerPublic = Reflect.getMetadata(PUBLIC_KEY, handler) === true;
      if (!classPublic && !handlerPublic) {
        missing.push(`${controller.name}.${name}`);
      }
    }
  }
  return missing;
}
