import { Body, Controller, Get, Headers, HttpCode, Param, Post, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { IdempotencyHeader, answer, reqIdOf } from '../booking/booking.controller.js';
import { idempotencyKey } from '../booking/booking.service.js';
import { AppointmentParams } from '../schedule/schedule.dto.js';
import { BookingAnswerDto, BookingAnswered, BookingDeclined, BookingRequest, BookingRequests, BookingRequestsCount } from './booking-requests.dto.js';
import { BookingRequestsService } from './booking-requests.service.js';

// /api/v1/staff/booking-requests (SKILL.md §5.35; ADR 0056): the bookings that wait for the clinic's answer and need
// no payment. Office roles only (§4.23): a therapist and a parent get 403 (permission case 10). Confirm and Decline
// need an `Idempotency-Key` (§11.5) and the `version` the page showed. Nothing is cached (§9.8).

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...OFFICE_ROLES)
@Controller('staff/booking-requests')
export class StaffBookingRequestsController {
  constructor(private readonly requests: BookingRequestsService) {}

  /** How many bookings wait, for the menu. Names nobody, so it isn't a look at a record (§10.5). */
  @Get('count')
  @ApiOkResponse({ type: BookingRequestsCount })
  @ApiProblems(401, 403)
  count(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<BookingRequestsCount> {
    return this.requests.count(principal, reqIdOf(res));
  }

  /** The waiting bookings, soonest first, also those whose session has ended (`sessionEnded`). */
  @Get()
  @ApiOkResponse({ type: BookingRequests })
  @ApiProblems(401, 403)
  list(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<BookingRequests> {
    return this.requests.list(principal, reqIdOf(res));
  }

  /** One waiting booking. 404 for anything that doesn't wait here, the same as for one that doesn't exist. */
  @Get(':appointmentId')
  @ApiOkResponse({ type: BookingRequest })
  @ApiProblems(400, 401, 403, 404)
  one(
    @Param() params: AppointmentParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BookingRequest> {
    return this.requests.one(principal, reqIdOf(res), params.appointmentId);
  }

  /**
   * Confirms the booking; the database queues the confirmation once per recipient. 409 `booking_changed` (read it
   * again), `appointment_closed` (cancelled), `already_confirmed`, `payment_needed` (answered in Payment proofs, never
   * here), `session_over` (the end time has passed), `link_ended` (the contact's link to the client has ended: the
   * database confirms no seat for them), `request_in_progress` (the first try is still running).
   */
  @Post(':appointmentId/confirm')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: BookingAnswered })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async confirm(
    @Param() params: AppointmentParams,
    @Body() body: BookingAnswerDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BookingAnswered> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/booking-requests/${params.appointmentId}/confirm`, body };
    return answer(res, await this.requests.confirm(principal, reqIdOf(res), params.appointmentId, body.version, idem));
  }

  /**
   * Declines the booking: cancelled as `clinic_declined`, the time free again, the existing cancellation email queued.
   * 409 `booking_changed`, `appointment_closed`, `already_confirmed`, `session_over`, `request_in_progress`.
   */
  @Post(':appointmentId/decline')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: BookingDeclined })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async decline(
    @Param() params: AppointmentParams,
    @Body() body: BookingAnswerDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BookingDeclined> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/booking-requests/${params.appointmentId}/decline`, body };
    return answer(res, await this.requests.decline(principal, reqIdOf(res), params.appointmentId, body.version, idem));
  }
}
