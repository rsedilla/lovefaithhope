import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { idempotencyKey } from '../booking/booking.service.js';
import {
  AddedProof,
  ClinicProof,
  NoProofList,
  NoProofQuery,
  ParentAddedProof,
  ParentRemovedProof,
  PaymentParams,
  PaymentReview,
  PaymentSeat,
  RejectDto,
  RemoveOwnProofDto,
  ReviewDecision,
  ReviewList,
  SeatParams,
  StaffProofDto,
} from './payments.dto.js';
import { PaymentsService } from './payments.service.js';

// /api/v1 payment screenshot routes (SKILL.md §5.22-5.27; ADR 0046 Decision 3, ADR 0047).
// - /staff/payments/... and /staff/seats/...: coordinator and admin only, second step done (§4.3, case 10). A
//   therapist never adds or sees a payment proof (§5.24, §5.26, case 15).
// - /portal/seats/...: parents only, their own seat (§4.1, §4.4).
// The upload takes the image as base64 JSON on its own body limit (UPLOAD_BODY_LIMIT, app.ts), needs an
// `Idempotency-Key` (§11.5) and is rate-limited per account (§5.24); it never confirms a seat. Only the approve
// route confirms one, through lfh.approve_payment() (§5.25). The image route alone returns image bytes, with the
// headers §5.26 lists. No route returns a file name or a meeting link, and the reference number goes only to
// the office reviewer. Nothing is cached (§9.8).

/** The two upload routes (staff and parent) the upload body parser serves; every other route keeps the 8 kB limit (app.ts). */
export const UPLOAD_PATH = /^\/api\/v1\/(staff|portal)\/seats\/[0-9a-fA-F-]{36}\/payment-proofs$/;
/** Base64 of a 5 MB file plus the other fields, with room to spare (ADR 0011). */
export const UPLOAD_BODY_LIMIT = '7mb';

const reqIdOf = (res: Response): string => res.locals.reqId as string;

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...OFFICE_ROLES)
@Controller('staff')
export class StaffPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Seats waiting for a payment screenshot: none waiting for review and none approved (ADR 0047 Decision 1). */
  @Get('payments/no-proof')
  @ApiOkResponse({ type: NoProofList })
  @ApiProblems(400, 401, 403)
  async noProof(@Query() query: NoProofQuery, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<NoProofList> {
    return this.payments.noProof(principal, reqIdOf(res), query.q ?? '');
  }

  /** Proofs waiting for review, with who added each (ADR 0047 Decision 4). */
  @Get('payments/to-review')
  @ApiOkResponse({ type: ReviewList })
  @ApiProblems(401, 403)
  async toReview(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<ReviewList> {
    return this.payments.toReview(principal, reqIdOf(res));
  }

  /** One seat and where its payment stands, for the add form. */
  @Get('seats/:participantId/payment')
  @ApiOkResponse({ type: PaymentSeat })
  @ApiProblems(400, 401, 403, 404)
  async seat(@Param() params: SeatParams, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<PaymentSeat> {
    return this.payments.seat(principal, reqIdOf(res), params.participantId);
  }

  /**
   * Adds the payment screenshot a family sent by message or email to their seat. It waits for review like a
   * family's own upload; it never confirms the seat (§5.25).
   */
  @Post('seats/:participantId/payment-proofs')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A UUID made by the client for this one picture (SKILL.md §11.5). Sending it again never adds it twice.',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiCreatedResponse({ type: AddedProof })
  @ApiProblems(400, 401, 403, 404, 409, 413, 422, 429, 503)
  async add(
    @Param() params: SeatParams,
    @Body() body: StaffProofDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AddedProof> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/seats/${params.participantId}/payment-proofs`, body: null };
    const written = await this.payments.addProof(principal, reqIdOf(res), params.participantId, body, idem);
    if (written.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return written.value;
  }

  /** One proof for the review screen: the seat, what was sent, who added it, where it stands. Never the image. */
  @Get('payments/:paymentId')
  @ApiOkResponse({ type: PaymentReview })
  @ApiProblems(400, 401, 403, 404)
  async review(@Param() params: PaymentParams, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<PaymentReview> {
    return this.payments.review(principal, reqIdOf(res), params.paymentId);
  }

  /**
   * The proof's image (§5.26): only through this route, with the type checked when it was stored, `nosniff`, a
   * sandboxing CSP and `no-store`. Never a public URL. Every call writes an access-log row, a refused one too.
   */
  @Get('payments/:paymentId/image')
  @ApiProduces('image/png', 'image/jpeg', 'image/webp')
  @ApiOkResponse({ description: 'The image bytes.', schema: { type: 'string', format: 'binary' } })
  @ApiProblems(400, 401, 403, 404)
  async image(@Param() params: PaymentParams, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'no-store');
    const picture = await this.payments.image(principal, reqIdOf(res), params.paymentId);
    return new StreamableFile(picture.bytes, { type: picture.type, length: picture.bytes.length });
  }

  /**
   * Approves the proof and confirms its seat in the same transaction; the confirmation email is queued then. A
   * refused confirm keeps nothing (§5.25). Nothing in the body: no override sets aside the payment (§5.18).
   */
  @Post('payments/:paymentId/approve')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A UUID made by the client for this one decision (SKILL.md §11.5). Sending it again never decides twice.',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiOkResponse({ type: ReviewDecision })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async approve(
    @Param() params: PaymentParams,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReviewDecision> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/payments/${params.paymentId}/approve`, body: {} };
    const written = await this.payments.decide(principal, reqIdOf(res), params.paymentId, { kind: 'approve' }, idem);
    if (written.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return written.value;
  }

  /** Rejects the proof with a reason from the list; the seat stays waiting for payment (§5.25). */
  @Post('payments/:paymentId/reject')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A UUID made by the client for this one decision (SKILL.md §11.5). Sending it again never decides twice.',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiOkResponse({ type: ReviewDecision })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async reject(
    @Param() params: PaymentParams,
    @Body() body: RejectDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReviewDecision> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/payments/${params.paymentId}/reject`, body: { reason: body.reason } };
    const written = await this.payments.decide(principal, reqIdOf(res), params.paymentId, { kind: 'reject', reason: body.reason }, idem);
    if (written.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return written.value;
  }
}

@ApiTags('portal')
@ApiCookieAuth(SESSION_COOKIE)
@Roles('parent')
@Controller('portal')
export class PortalPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /**
   * Whether the clinic added a payment screenshot for this seat of yours, and where it stands. Never the
   * picture or its details (ADR 0047 Decision 2).
   */
  @Get('seats/:participantId/clinic-proof')
  @ApiOkResponse({ type: ClinicProof })
  @ApiProblems(400, 401, 403, 404)
  async clinicProof(@Param() params: SeatParams, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<ClinicProof> {
    return this.payments.clinicProof(principal, reqIdOf(res), params.participantId);
  }

  /**
   * Sends a payment screenshot for your own seat (§5.24; design/payment-proof option A). It waits for the clinic
   * to check it and never confirms the seat by itself (§5.25). Another family's seat answers 404 (case 15).
   */
  @Post('seats/:participantId/payment-proofs')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A UUID made by the client for this one upload (SKILL.md §11.5). Sending it again never adds twice.',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiCreatedResponse({ type: ParentAddedProof })
  @ApiProblems(400, 401, 403, 404, 409, 413, 422, 429, 503)
  async addOwn(
    @Param() params: SeatParams,
    @Body() body: StaffProofDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ParentAddedProof> {
    const idem = { key: idempotencyKey(key), route: `POST /portal/seats/${params.participantId}/payment-proofs`, body: null };
    const written = await this.payments.addOwnProof(principal, reqIdOf(res), params.participantId, body, idem);
    if (written.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return written.value;
  }

  /**
   * Removes the screenshot you sent yourself for this seat while the clinic hasn't checked it yet (§5.29; ADR 0057).
   * The body is `{}`. Another family's seat answers 404 (case 15). 409 `proof_not_waiting`: nothing of yours waits
   * there (approved, not accepted, already removed, or added by the clinic): read the appointment again. It never
   * confirms or cancels the seat, and no email goes out.
   */
  @Post('seats/:participantId/payment-proofs/withdraw')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A UUID made by the client for this one removal (SKILL.md §11.5). Sending it again never removes twice.',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiOkResponse({ type: ParentRemovedProof })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async removeOwn(
    @Param() params: SeatParams,
    @Body() body: RemoveOwnProofDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ParentRemovedProof> {
    const idem = { key: idempotencyKey(key), route: `POST /portal/seats/${params.participantId}/payment-proofs/withdraw`, body };
    const written = await this.payments.removeOwnProof(principal, reqIdOf(res), params.participantId, idem);
    if (written.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return written.value;
  }
}
