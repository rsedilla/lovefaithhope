import { Body, Controller, Get, Headers, Param, Post, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { idempotencyKey } from '../booking/booking.service.js';
import { AddedProof, ClinicProof, NoProofList, NoProofQuery, PaymentSeat, ReviewList, SeatParams, StaffProofDto } from './payments.dto.js';
import { PaymentsService } from './payments.service.js';

// /api/v1 payment screenshot routes (SKILL.md §5.22-5.27; ADR 0046 Decision 3, ADR 0047).
// - /staff/payments/... and /staff/seats/...: coordinator and admin only, second step done (§4.3, case 10). A
//   therapist never adds or sees a payment proof (§5.24, §5.26, case 15).
// - /portal/seats/...: parents only, their own seat (§4.1, §4.4).
// The upload takes the image as base64 JSON on its own body limit (UPLOAD_BODY_LIMIT, app.ts), needs an
// `Idempotency-Key` (§11.5) and is rate-limited per account (§5.24). No route here confirms a seat or returns an
// image, a file name, a reference number or a meeting link. Nothing is cached (§9.8).

/** The route the upload body parser serves; every other route keeps the 8 kB limit (app.ts). */
export const UPLOAD_PATH = /^\/api\/v1\/staff\/seats\/[0-9a-fA-F-]{36}\/payment-proofs$/;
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

  /** Proofs waiting for review, with who added each (ADR 0047 Decision 4). Approving and rejecting are not here yet. */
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
}
