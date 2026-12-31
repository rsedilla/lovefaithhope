import 'reflect-metadata';
import {
  type DynamicModule,
  Global,
  HttpStatus,
  Module,
  type Type,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { routesWithoutAccessRule } from './common/access.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { AppDbModule } from './db/app-db.js';
import { PortalController } from './portal/portal.controller.js';
import { ScheduleController } from './schedule/schedule.controller.js';
import { ScheduleService } from './schedule/schedule.service.js';
import { PortalBookingController, StaffBookingController } from './booking/booking.controller.js';
import { BookingService } from './booking/booking.service.js';
import { PortalChildrenController, StaffChildLinksController } from './children/children.controller.js';
import { ChildrenService } from './children/children.service.js';
import { PortalAacController, StaffAacAppointmentController, StaffAacController } from './aac/aac.controller.js';
import { AacService } from './aac/aac.service.js';
import { StaffClientsController } from './clients/clients.controller.js';
import { ClientsService } from './clients/clients.service.js';
import { StaffFamiliesController } from './families/families.controller.js';
import { FamiliesService } from './families/families.service.js';
import { PortalAccountController } from './account/account.controller.js';
import { AccountService } from './account/account.service.js';
import { StaffLinksController } from './links/links.controller.js';
import { LinksService } from './links/links.service.js';
import { StaffBookingRequestsController } from './booking-requests/booking-requests.controller.js';
import { BookingRequestsService } from './booking-requests/booking-requests.service.js';
import { PortalPaymentsController, StaffPaymentsController, UPLOAD_BODY_LIMIT, UPLOAD_PATH } from './payments/payments.controller.js';
import { PROOF_UPLOAD_LIMITER, PaymentsService, uploadLimiter } from './payments/payments.service.js';
import { AnswerTime } from './auth/answer-time.js';
import { SESSION_COOKIE } from './auth/cookie.js';
import { UnknownEmailCooldown } from './auth/limits.js';
import { AUTH_IP_LIMITER } from './auth/session.guard.js';
import { bodyParserErrors, requestContext, sameOriginJsonOnly } from './common/http.js';
import { JsonLogger } from './common/logger.js';
import { MemorySweeper, type Sweepable } from './common/memory-sweeper.js';
import { type FieldError, ProblemException, ProblemFilter } from './common/problem.js';
import { APP_CONFIG, type AppConfig } from './config/config.js';
import {
  AssessmentRequestsController,
  SubmissionRateLimitGuard,
} from './assessment-requests/assessment-requests.controller.js';
import {
  AssessmentRequestsService,
  IDEMPOTENCY_STORE,
  RATE_LIMITER,
} from './assessment-requests/assessment-requests.service.js';
import { IdempotencyStore } from './assessment-requests/idempotency.js';
import { SlidingWindowLimiter } from './assessment-requests/rate-limiter.js';
import { HealthController } from './health/health.controller.js';
import { MAILER, type Mailer } from './mail/mailer.js';
import { MemoryMailer } from './mail/memory-mailer.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { SmtpMailer } from './mail/smtp-mailer.js';
import { AllowlistMailer } from './mail/staging-allowlist.js';

export const CONTROLLERS: readonly Type<unknown>[] = [
  HealthController,
  AssessmentRequestsController,
  AuthController,
  ScheduleController,
  PortalController,
  StaffBookingController,
  PortalBookingController,
  StaffPaymentsController,
  PortalPaymentsController,
  PortalChildrenController,
  StaffChildLinksController,
  PortalAacController,
  StaffAacController,
  StaffAacAppointmentController,
  StaffClientsController,
  StaffFamiliesController,
  PortalAccountController,
  StaffLinksController,
  StaffBookingRequestsController,
];

/**
 * The only controllers served while accounts are off (SKILL.md §3.1; ADR 0042 Decision 2): an allow-list, so a new
 * controller stays closed until it is named here. HealthController: the image's health check and the uptime monitor
 * (§2.20). AssessmentRequestsController: the public request form, the one API call the Launch 1 site makes. The rest
 * are not registered at all, so their paths get the same answer from the same code as a path that never existed.
 */
export const ACCOUNTS_OFF_CONTROLLERS: readonly Type<unknown>[] = [HealthController, AssessmentRequestsController];

/** Largest JSON body accepted. The form's longest answer is 300 characters; a password is at most 1 KB. */
const BODY_LIMIT = '8kb';

export function mailerFor(config: AppConfig): Mailer {
  if (config.mailTransport === 'smtp' && config.smtp) {
    return new SmtpMailer(config.smtp, config.mailFrom);
  }
  return new MemoryMailer();
}

/** Configuration, the mailer and the answer time, for every module (the database pools need APP_CONFIG). */
@Global()
@Module({})
class CoreModule {
  static register(config: AppConfig, mailer: Mailer, answerTime: AnswerTime): DynamicModule {
    // With a staging recipient list, every send goes through the guard, whichever mailer was given (§2.13).
    const guarded = config.stagingMailAllowlist === null ? mailer : new AllowlistMailer(mailer, config.stagingMailAllowlist);
    return {
      module: CoreModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: MAILER, useValue: guarded },
        { provide: AnswerTime, useValue: answerTime },
      ],
      exports: [APP_CONFIG, MAILER, AnswerTime],
    };
  }
}

@Module({})
class AppModule {
  static register(config: AppConfig, mailer: Mailer, answerTime: AnswerTime): DynamicModule {
    return {
      module: AppModule,
      // AuthModule holds the global session guard (deny by default, SKILL.md §4.3). NotificationsModule holds
      // the outbox worker and the lfh_worker pool; it has no route (ADR 0038 Decision 1).
      imports: [CoreModule.register(config, mailer, answerTime), AppDbModule, AuthModule, NotificationsModule],
      controllers: [...(config.accountsOn ? CONTROLLERS : ACCOUNTS_OFF_CONTROLLERS)],
      providers: [
        { provide: RATE_LIMITER, useValue: new SlidingWindowLimiter() },
        { provide: IDEMPOTENCY_STORE, useValue: new IdempotencyStore() },
        AssessmentRequestsService,
        SubmissionRateLimitGuard,
        ScheduleService,
        BookingService,
        { provide: PROOF_UPLOAD_LIMITER, useFactory: () => uploadLimiter() },
        PaymentsService,
        // Every in-memory store provided here or by AuthModule forgets on time (common/memory-sweeper.ts). A new one
        // is provided through Nest and goes in this list too: test/memory-sweeper.test.ts fails if a provided one is
        // left out, but can't see one that a service makes for itself.
        {
          provide: MemorySweeper,
          useFactory: (...stores: Sweepable[]) => new MemorySweeper(stores),
          inject: [RATE_LIMITER, IDEMPOTENCY_STORE, AUTH_IP_LIMITER, UnknownEmailCooldown, PROOF_UPLOAD_LIMITER],
        },
        ChildrenService,
        AacService,
        ClientsService,
        FamiliesService,
        AccountService,
        LinksService,
        BookingRequestsService,
      ],
    };
  }
}

/** Field errors only: the constraint name as a code, never the value that was sent. */
export function validationProblem(errors: ValidationError[]): ProblemException {
  const fields: FieldError[] = [];
  for (const error of errors) {
    const codes = Object.keys(error.constraints ?? {});
    fields.push({ field: error.property, code: codes[0] ?? 'invalid' });
  }
  return new ProblemException(
    HttpStatus.BAD_REQUEST,
    'validation_failed',
    'Some answers need checking.',
    fields,
  );
}

export class StartupError extends Error {
  override name = 'StartupError';
}

/**
 * Builds the app. main.ts and the tests both use this, so tests run the real stack. Only tests pass `answerTime`:
 * without it the sign-in answers keep the fixed 1 second (ADR 0068).
 */
export async function createApp(
  config: AppConfig,
  mailer: Mailer,
  answerTime: AnswerTime = new AnswerTime(),
): Promise<NestExpressApplication> {
  const unguarded = routesWithoutAccessRule(CONTROLLERS);
  if (unguarded.length > 0) {
    // SKILL.md §4.3: a route without @Public(), @Roles() or @SessionStage() must not start.
    throw new StartupError(`Routes without an access rule: ${unguarded.join(', ')}`);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, mailer, answerTime), {
    bodyParser: false,
    logger: new JsonLogger(),
    abortOnError: false,
  });
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.disable('etag');
  app.setGlobalPrefix('api/v1');

  app.use(requestContext);
  app.use(sameOriginJsonOnly(config.publicOrigin));
  // Every body is JSON of at most 8 kB, except the staff payment screenshot upload (ADR 0011, ADR 0047), and
  // that only for a request whose Cookie header carries a session cookie name. This only checks that the cookie
  // is there, not that the session is real: a request with no session cookie never gets the large parser, but
  // a made-up cookie does, and is then refused by the session guard (401) after parsing, with nothing stored
  // (§4.3); the upload limit (7 MB) bounds what such a request can cost. body-parser skips a body only once it
  // was read to the end, so the parser is chosen here, one per request. While accounts are off there is no upload
  // route, so its path gets the 8 kB limit of any unknown path (§3.1).
  const smallJson = express.json({ limit: BODY_LIMIT, strict: true, type: 'application/json' });
  const uploadJson = express.json({ limit: UPLOAD_BODY_LIMIT, strict: true, type: 'application/json' });
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    const withSession = (req.headers.cookie ?? '').includes(`${SESSION_COOKIE}=`);
    const parser = config.accountsOn && req.method === 'POST' && withSession && UPLOAD_PATH.test(req.path) ? uploadJson : smallJson;
    parser(req, res, next);
  });
  app.use(bodyParserErrors);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      transform: true,
      stopAtFirstError: true,
      validationError: { target: false, value: false },
      exceptionFactory: validationProblem,
    }),
  );
  app.useGlobalFilters(new ProblemFilter());
  app.enableShutdownHooks();
  return app;
}
