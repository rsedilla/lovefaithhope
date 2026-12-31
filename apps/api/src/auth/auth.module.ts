import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthDb } from './auth-db.js';
import { AuthService } from './auth.service.js';
import { UnknownEmailCooldown, ipLimiter } from './limits.js';
import { AUTH_IP_LIMITER, AuthIpLimitGuard, SessionGuard } from './session.guard.js';

// The auth module: the only place that holds the lfh_auth pool (SKILL.md §4.9, §15.5). Its controller is listed
// in app.ts CONTROLLERS, so the start-up access check sees it.
@Module({
  providers: [
    AuthDb,
    AuthService,
    AuthIpLimitGuard,
    { provide: AUTH_IP_LIMITER, useFactory: () => ipLimiter() },
    { provide: UnknownEmailCooldown, useFactory: () => new UnknownEmailCooldown() },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [AuthService, AuthIpLimitGuard, AUTH_IP_LIMITER, UnknownEmailCooldown],
})
export class AuthModule {}
