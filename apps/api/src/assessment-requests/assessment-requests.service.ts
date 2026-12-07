import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { log } from '../common/logger.js';
import { type FieldError, ProblemException } from '../common/problem.js';
import { MAILER, MailSendError, type Mailer } from '../mail/mailer.js';
import type { AssessmentRequestDto } from './assessment-request.dto.js';
import { clinicEmail, familyConfirmationEmail } from './emails.js';
import { IdempotencyStore } from './idempotency.js';
import { agesFor, FACE_TO_FACE_ONLY } from './options.js';
import { SlidingWindowLimiter } from './rate-limiter.js';

// Launch 1 request form (PRD FR-09–FR-11, SKILL.md §8.16–8.18): email the clinic and send the
// family a generic confirmation. Nothing is written to a database, file or log (§8.16, §10.8).

export type Outcome = 'sent' | 'replayed' | 'dropped';

export const RATE_LIMITER = Symbol('RATE_LIMITER');
export const IDEMPOTENCY_STORE = Symbol('IDEMPOTENCY_STORE');

/** Answers that only make sense together (checked after the DTO, same as the page). */
export function crossFieldErrors(req: AssessmentRequestDto): FieldError[] {
  const errors: FieldError[] = [];
  if (!agesFor(req.who).includes(req.age)) {
    errors.push({ field: 'age', code: 'does_not_match_who' });
  }
  if (FACE_TO_FACE_ONLY.includes(req.service) && req.mode === 'online') {
    errors.push({ field: 'mode', code: 'face_to_face_only' });
  }
  return errors;
}

/** Stable text of the answers, for the idempotency check only (never stored as is). */
function canonical(req: AssessmentRequestDto): string {
  return JSON.stringify([
    req.who,
    req.age,
    req.service,
    req.mode,
    req.name,
    req.phone,
    req.email,
    req.message ?? '',
    req.consent,
    req.website ?? '',
  ]);
}

@Injectable()
export class AssessmentRequestsService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(RATE_LIMITER) private readonly limiter: SlidingWindowLimiter,
    @Inject(IDEMPOTENCY_STORE) private readonly idempotency: IdempotencyStore,
  ) {}

  /** Counted before validation, so floods of bad requests are limited too (§8.18). */
  checkRateLimit(clientIp: string, reqId: string): void {
    const decision = this.limiter.hit(clientIp);
    if (!decision.allowed) {
      log('warn', 'assessment_request.rate_limited', { reqId });
      throw new ProblemException(
        429,
        'rate_limited',
        'Too many requests from this connection. Please call or message us instead.',
        undefined,
        { 'Retry-After': String(decision.retryAfterSeconds) },
      );
    }
  }

  async submit(req: AssessmentRequestDto, idempotencyKey: string, reqId: string): Promise<Outcome> {
    const errors = crossFieldErrors(req);
    if (errors.length > 0) {
      throw new ProblemException(400, 'validation_failed', 'Some answers need checking.', errors);
    }

    const claim = this.idempotency.claim(idempotencyKey, canonical(req));
    if (claim.kind === 'conflict') {
      throw new ProblemException(422, 'idempotency_key_reused');
    }
    if (claim.kind === 'in_progress') {
      throw new ProblemException(409, 'request_in_progress');
    }
    if (claim.kind === 'replay') {
      log('info', 'assessment_request.replayed', { reqId });
      return 'replayed';
    }

    // Honeypot filled: answer like a success so bots learn nothing, but send nothing (§8.18).
    if (req.website !== undefined && req.website.trim() !== '') {
      this.idempotency.complete(idempotencyKey);
      log('info', 'assessment_request.dropped', { reqId, reason: 'honeypot' });
      return 'dropped';
    }

    try {
      await this.mailer.send(clinicEmail(req, this.config.clinicInbox, new Date()));
    } catch (error) {
      this.idempotency.release(idempotencyKey);
      this.logSendFailure(reqId, 'clinic', error);
      throw new ProblemException(
        503,
        'send_failed',
        "Your request wasn't sent. Please call or message us instead.",
      );
    }

    // The clinic has the request. A failed confirmation doesn't undo that, so the family
    // still sees "sent"; the page and the email both give the phone and Messenger (§8.17).
    this.idempotency.complete(idempotencyKey);
    try {
      await this.mailer.send(
        familyConfirmationEmail(
          req.email,
          this.config.clinicInbox,
          this.config.feeList,
          this.config.publicOrigin,
        ),
      );
    } catch (error) {
      this.logSendFailure(reqId, 'family_confirmation', error);
    }

    log('info', 'assessment_request.sent', {
      reqId,
      feeList: this.config.feeList.length > 0 ? 'included' : 'not_set',
    });
    return 'sent';
  }

  /** Only a short code and SMTP reply code: the error text can hold email addresses. */
  private logSendFailure(reqId: string, which: string, error: unknown): void {
    log('error', 'assessment_request.mail_failed', {
      reqId,
      which,
      code: error instanceof MailSendError ? error.code : 'UNKNOWN',
      smtpCode: error instanceof MailSendError ? error.responseCode : undefined,
    });
  }
}
