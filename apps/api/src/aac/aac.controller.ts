import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles, STAFF_ROLES } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { IdempotencyHeader, answer, reqIdOf } from '../booking/booking.controller.js';
import { idempotencyKey } from '../booking/booking.service.js';
import { AppointmentParams } from '../schedule/schedule.dto.js';
import {
  AacBookDto,
  AacBooked,
  AacCloseDto,
  AacContactedDto,
  AacDone,
  AacForm,
  AacListQuery,
  AacRequestDto,
  AacRequestParams,
  AacSent,
  AacWaitingCount,
  AacWithdrawDto,
  AppointmentAacRequest,
  PortalAacRequest,
  StaffAacList,
  StaffAacRequest,
} from './aac.dto.js';
import { AacService } from './aac.service.js';

// /api/v1 routes for AAC screening requests (PRD FR-29, J9; ADR 0052).
// - /portal/aac-requests...: parents only, own children (§4.1, §4.4). No answer carries the close reason or the date
//   of closing (§5.31). The card's AAC section comes with GET /portal/children.
// - /staff/aac-requests...: office roles only (§4.23); a therapist gets 403 (§4.2).
// - /staff/appointments/:id/aac-request: staff; a therapist only for their own screening (AR-170).
// Every write needs an `Idempotency-Key` (§11.5). Nothing is cached (§9.8).

@ApiTags('portal')
@ApiCookieAuth(SESSION_COOKIE)
@Roles('parent')
@Controller('portal/aac-requests')
export class PortalAacController {
  constructor(private readonly aac: AacService) {}

  /** What the form needs: the children it may name, with "may ask", and the account's contact details. */
  @Get('form')
  @ApiOkResponse({ type: AacForm })
  @ApiProblems(401, 403)
  form(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<AacForm> {
    return this.aac.form(principal, reqIdOf(res));
  }

  /**
   * Sends a request to the clinic. 404 for a child the parent doesn't see. 409 `already_requested`: the child has an
   * open request. 409 `request_not_possible`: the child can't get one now.
   */
  @Post()
  @IdempotencyHeader()
  @ApiCreatedResponse({ type: AacSent })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async create(
    @Body() body: AacRequestDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AacSent> {
    const idem = { key: idempotencyKey(key), route: 'POST /portal/aac-requests', body };
    return answer(res, await this.aac.create(principal, reqIdOf(res), idem, body));
  }

  /** "See what you sent": only the account that sent it. Anything else answers the same 404 (§4.4). */
  @Get(':requestId')
  @ApiOkResponse({ type: PortalAacRequest })
  @ApiProblems(400, 401, 403, 404)
  one(
    @Param() params: AacRequestParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PortalAacRequest> {
    return this.aac.ownRequest(principal, reqIdOf(res), params.requestId);
  }

  /** Withdraws a waiting request. 409 `already_answered` once booked or closed. */
  @Post(':requestId/withdraw')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: AacDone })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async withdraw(
    @Param() params: AacRequestParams,
    @Body() body: AacWithdrawDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AacDone> {
    const idem = { key: idempotencyKey(key), route: `POST /portal/aac-requests/${params.requestId.toLowerCase()}/withdraw`, body };
    return answer(res, await this.aac.withdraw(principal, reqIdOf(res), idem, params.requestId));
  }
}

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...OFFICE_ROLES)
@Controller('staff/aac-requests')
export class StaffAacController {
  constructor(private readonly aac: AacService) {}

  /** Waiting (oldest first), Booked (soonest first) or Past (newest first). */
  @Get()
  @ApiOkResponse({ type: StaffAacList })
  @ApiProblems(400, 401, 403)
  list(@Query() query: AacListQuery, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<StaffAacList> {
    return this.aac.list(principal, reqIdOf(res), query.list);
  }

  /** How many requests wait, for the menu. Names nobody. */
  @Get('count')
  @ApiOkResponse({ type: AacWaitingCount })
  @ApiProblems(401, 403)
  count(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<AacWaitingCount> {
    return this.aac.waitingCount(principal, reqIdOf(res));
  }

  /** One request with the answers, its version and what booking needs. 409 `request_withdrawn`. Logged. */
  @Get(':requestId')
  @ApiOkResponse({ type: StaffAacRequest })
  @ApiProblems(400, 401, 403, 404, 409)
  one(@Param() params: AacRequestParams, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<StaffAacRequest> {
    return this.aac.request(principal, reqIdOf(res), params.requestId);
  }

  /** "Mark as contacted". No email. 409 `request_withdrawn`, `request_withdrawn_link_ended` or `request_answered`. */
  @Post(':requestId/contacted')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: AacDone })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async contacted(
    @Param() params: AacRequestParams,
    @Body() body: AacContactedDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AacDone> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/aac-requests/${params.requestId.toLowerCase()}/contacted`, body };
    return answer(res, await this.aac.contacted(principal, reqIdOf(res), idem, params.requestId, body.version));
  }

  /**
   * Closes a waiting request with a reason; the family gets a nameless email. 409 `request_withdrawn`,
   * `request_withdrawn_link_ended` (withdrawn when the parent's link to the child ended, ADR 0055) or `request_answered`.
   */
  @Post(':requestId/close')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: AacDone })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async close(
    @Param() params: AacRequestParams,
    @Body() body: AacCloseDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AacDone> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/aac-requests/${params.requestId.toLowerCase()}/close`, body };
    return answer(res, await this.aac.close(principal, reqIdOf(res), idem, params.requestId, body.version, body.reason));
  }

  /**
   * Books the screening and moves the request to Booked, in one transaction. 409 `slot_taken`, `child_already_booked`,
   * `consent_required`, `online_closed`, `child_not_linked`, `request_withdrawn`, `request_withdrawn_link_ended`,
   * `request_answered`.
   */
  @Post(':requestId/book')
  @IdempotencyHeader()
  @ApiCreatedResponse({ type: AacBooked })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async book(
    @Param() params: AacRequestParams,
    @Body() body: AacBookDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AacBooked> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/aac-requests/${params.requestId.toLowerCase()}/book`, body };
    return answer(res, await this.aac.book(principal, reqIdOf(res), idem, params.requestId, body));
  }
}

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...STAFF_ROLES)
@Controller('staff/appointments')
export class StaffAacAppointmentController {
  constructor(private readonly aac: AacService) {}

  /** The answers of the request behind a screening (AR-170). A therapist only for their own screening. Logged. */
  @Get(':appointmentId/aac-request')
  @ApiOkResponse({ type: AppointmentAacRequest })
  @ApiProblems(400, 401, 403, 404)
  appointmentRequest(
    @Param() params: AppointmentParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AppointmentAacRequest> {
    return this.aac.appointmentRequest(principal, reqIdOf(res), params.appointmentId);
  }
}
