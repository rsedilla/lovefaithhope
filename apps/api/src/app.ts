import 'reflect-metadata';
import {
  type DynamicModule,
  HttpStatus,
  Module,
  type Type,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { DenyByDefaultGuard, routesWithoutAccessRule } from './common/access.js';
import { bodyParserErrors, requestContext, sameOriginJsonOnly } from './common/http.js';
import { JsonLogger } from './common/logger.js';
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
import { SmtpMailer } from './mail/smtp-mailer.js';

export const CONTROLLERS: readonly Type<unknown>[] = [HealthController, AssessmentRequestsController];

/** Largest JSON body accepted. The form's longest answer is 300 characters. */
const BODY_LIMIT = '8kb';

export function mailerFor(config: AppConfig): Mailer {
  if (config.mailTransport === 'smtp' && config.smtp) {
    return new SmtpMailer(config.smtp, config.mailFrom);
  }
  return new MemoryMailer();
}

@Module({})
class AppModule {
  static register(config: AppConfig, mailer: Mailer): DynamicModule {
    return {
      module: AppModule,
      controllers: [...CONTROLLERS],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: MAILER, useValue: mailer },
        { provide: RATE_LIMITER, useValue: new SlidingWindowLimiter() },
        { provide: IDEMPOTENCY_STORE, useValue: new IdempotencyStore() },
        { provide: APP_GUARD, useClass: DenyByDefaultGuard },
        AssessmentRequestsService,
        SubmissionRateLimitGuard,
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

/** Builds the app. main.ts and the tests both use this, so tests run the real stack. */
export async function createApp(config: AppConfig, mailer: Mailer): Promise<NestExpressApplication> {
  const unguarded = routesWithoutAccessRule(CONTROLLERS);
  if (unguarded.length > 0) {
    // SKILL.md §4.3: a route without @Public() (or, from Launch 2, @Roles) must not start.
    throw new StartupError(`Routes without an access rule: ${unguarded.join(', ')}`);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, mailer), {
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
  app.use(express.json({ limit: BODY_LIMIT, strict: true, type: 'application/json' }));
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
