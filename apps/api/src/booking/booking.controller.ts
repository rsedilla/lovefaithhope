import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles, STAFF_ROLES } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { AppointmentParams, LinkToOpen, TherapistParams } from '../schedule/schedule.dto.js';
import {
  ClientParams,
  DaysQuery,
  FamiliesQuery,
  FamiliesSearchDto,
  FamilyChoices,
  GuardianParams,
  InviteCode,
  MoveDto,
  PortalAppointmentDetail,
  PortalAppointments,
  PortalBookDto,
  PortalCancelDto,
  PortalOpenZoomDto,
  PortalServices,
  PortalSlotsQuery,
  ServicesQuery,
  Slots,
  SlotsQuery,
  StaffAppointment,
  StaffBookDto,
  StaffCancelDto,
  StaffServices,
  TherapistClientParams,
} from './booking.dto.js';
import { BookingService, type Written, idempotencyKey } from './booking.service.js';

// /api/v1 booking routes (build plan Increment 3; PRD FR-23 to FR-27, FR-30, FR-30a).
// - /staff/...: staff only, second step done (SKILL.md §3.13, §4.3; permission case 10). `:therapistId` is `me`
//   or an ID; a therapist reaches only the own calendar and caseload, the office any (§4.2); someone else's row
//   answers the same 404 as a row that doesn't exist (§4.4).
// - /portal/...: parents only, own confirmed-linked children (§4.1, §4.6).
// A booking, move or cancel needs an `Idempotency-Key` header (§11.5). Only `POST
// /portal/appointments/:appointmentId/zoom-link/open` returns a meeting link, from lfh.join_link() (§7.4; ADR 0050).
// Nothing is cached (§9.8).

export const reqIdOf = (res: Response): string => res.locals.reqId as string;

export const IdempotencyHeader = (): MethodDecorator =>
  ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A UUID made by the client for this one action (SKILL.md §11.5). Sending it again never does it twice.',
    schema: { type: 'string', format: 'uuid' },
  });

/** The answer, marked when the same key had already done this (the status is the route's own both times). */
export function answer<T>(res: Response, written: Written<T>): T {
  if (written.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  return written.value;
}

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...STAFF_ROLES)
@Controller('staff')
export class StaffBookingController {
  constructor(private readonly booking: BookingService) {}

  /** Families the account may book for, with their clients. Search by a parent's or a client's name. Changes nothing. */
  @Post('booking/families/search')
  @HttpCode(200)
  @ApiOkResponse({ type: FamilyChoices })
  @ApiProblems(400, 401, 403)
  async searchFamilies(
    @Body() body: FamiliesSearchDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<FamilyChoices> {
    return { families: await this.booking.families(principal, reqIdOf(res), body.q ?? '', body.clientId ?? null) };
  }

  // TODO(feat/add-family): remove in this same branch, once the booking page uses the POST above (ADR 0054 Follow-ups).
  // It puts the typed name in the address.
  @Get('booking/families')
  @ApiOperation({ deprecated: true, description: 'Replaced by POST /staff/booking/families/search.' })
  @ApiOkResponse({ type: FamilyChoices })
  @ApiProblems(400, 401, 403)
  async families(
    @Query() query: FamiliesQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<FamilyChoices> {
    return { families: await this.booking.families(principal, reqIdOf(res), query.q ?? '', query.clientId ?? null) };
  }

  /** The services one client can be booked into with this therapist, and the consent wording in force. */
  @Get('therapists/:therapistId/clients/:clientId/services')
  @ApiOkResponse({ type: StaffServices })
  @ApiProblems(400, 401, 403, 404)
  services(
    @Param() params: TherapistClientParams,
    @Query() query: ServicesQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StaffServices> {
    return this.booking.staffServices(principal, reqIdOf(res), params.therapistId, params.clientId, query.guardianId);
  }

  /** Free start times in the therapist's calendar for a service and mode (lfh.free_slots(), §5.13). */
  @Get('therapists/:therapistId/free-slots')
  @ApiOkResponse({ type: Slots })
  @ApiProblems(400, 401, 403, 404)
  slots(
    @Param() params: TherapistParams,
    @Query() query: SlotsQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Slots> {
    return this.booking.staffSlots(principal, reqIdOf(res), params.therapistId, query);
  }

  /**
   * Books a client for a family (§5.19). 409 `slot_taken` when the time was just taken (§6.11); 409
   * `rule_not_met` lists the rules only an exception sets aside (§5.17).
   */
  @Post('therapists/:therapistId/appointments')
  @IdempotencyHeader()
  @ApiCreatedResponse({ type: StaffAppointment })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async book(
    @Param() params: TherapistParams,
    @Body() body: StaffBookDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StaffAppointment> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/therapists/${params.therapistId}/appointments`, body };
    return answer(res, await this.booking.staffBook(principal, reqIdOf(res), params.therapistId, body, idem));
  }

  /** One session with its seats, for the Move and Cancel screens. */
  @Get('appointments/:appointmentId')
  @ApiOkResponse({ type: StaffAppointment })
  @ApiProblems(400, 401, 403, 404)
  appointment(
    @Param() params: AppointmentParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StaffAppointment> {
    return this.booking.staffAppointment(principal, reqIdOf(res), params.appointmentId);
  }

  /** Moves a session to a new start. Each seat's status stays as it is. */
  @Post('appointments/:appointmentId/move')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: StaffAppointment })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async move(
    @Param() params: AppointmentParams,
    @Body() body: MoveDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StaffAppointment> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/appointments/${params.appointmentId}/move`, body };
    return answer(res, await this.booking.staffMove(principal, reqIdOf(res), params.appointmentId, body.start, idem));
  }

  /** Cancels a session with a reason from the list. */
  @Post('appointments/:appointmentId/cancel')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: StaffAppointment })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async cancel(
    @Param() params: AppointmentParams,
    @Body() body: StaffCancelDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StaffAppointment> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/appointments/${params.appointmentId}/cancel`, body };
    return answer(res, await this.booking.staffCancel(principal, reqIdOf(res), params.appointmentId, body.reason, idem));
  }

  /** A new invite code for a family without a portal account (§3.20, §3.21). Coordinator or admin only. Shown once. */
  @Roles(...OFFICE_ROLES)
  @Post('guardians/:guardianId/invite')
  @ApiCreatedResponse({ type: InviteCode })
  @ApiProblems(400, 401, 403, 409)
  invite(
    @Param() params: GuardianParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<InviteCode> {
    return this.booking.invite(principal, reqIdOf(res), params.guardianId);
  }
}

@ApiTags('portal')
@ApiCookieAuth(SESSION_COOKIE)
@Roles('parent')
@Controller('portal')
export class PortalBookingController {
  constructor(private readonly booking: BookingService) {}

  /** The parent's own upcoming sessions, soonest first (PRD FR-31). */
  @Get('appointments')
  @ApiOkResponse({ type: PortalAppointments })
  @ApiProblems(401, 403)
  appointments(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<PortalAppointments> {
    return this.booking.portalAppointments(principal, reqIdOf(res));
  }

  /**
   * One of the parent's own sessions: until when it can still be moved or cancelled here, and, for the own seat,
   * where the payment stands and which emails were queued. Anything else answers 404 (§4.4).
   */
  @Get('appointments/:appointmentId')
  @ApiOkResponse({ type: PortalAppointmentDetail })
  @ApiProblems(400, 401, 403, 404)
  appointment(
    @Param() params: AppointmentParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PortalAppointmentDetail> {
    return this.booking.portalAppointment(principal, reqIdOf(res), params.appointmentId);
  }

  /** Free times to move one of the parent's own sessions to (S5): the session's own therapist, service and mode. */
  @Get('appointments/:appointmentId/free-slots')
  @ApiOkResponse({ type: Slots })
  @ApiProblems(400, 401, 403, 404)
  moveSlots(
    @Param() params: AppointmentParams,
    @Query() query: DaysQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Slots> {
    return this.booking.portalMoveSlots(principal, reqIdOf(res), params.appointmentId, query);
  }

  /**
   * "Join on Zoom": the link to open at once, for the parent's own confirmed seat in an online, confirmed session,
   * from the join window's opening until the end (§7.4). Every refusal is the same 404 with no reason, and every
   * call is in the access log (§7.5). It changes nothing, so it takes no Idempotency-Key.
   */
  @Post('appointments/:appointmentId/zoom-link/open')
  @HttpCode(200)
  @ApiOkResponse({ type: LinkToOpen })
  @ApiProblems(400, 401, 403, 404, 415)
  openZoom(
    @Param() params: AppointmentParams,
    @Body() _body: PortalOpenZoomDto, // no field is taken; the pipe refuses anything sent (§11.6)
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LinkToOpen> {
    return this.booking.openZoom(principal, reqIdOf(res), params.appointmentId);
  }

  /** What this child may be booked into now (lfh.bookable_types(), §5.13). */
  @Get('clients/:clientId/services')
  @ApiOkResponse({ type: PortalServices })
  @ApiProblems(400, 401, 403, 404)
  services(
    @Param() params: ClientParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PortalServices> {
    return this.booking.portalServices(principal, reqIdOf(res), params.clientId);
  }

  /** Free start times for a service and mode. Times only. */
  @Get('booking/slots')
  @ApiOkResponse({ type: Slots })
  @ApiProblems(400, 401, 403, 404)
  slots(
    @Query() query: PortalSlotsQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Slots> {
    return this.booking.portalSlots(principal, reqIdOf(res), query);
  }

  /** Books the parent's own child. Starts as the clinic's settings say (§5.16, §5.23). */
  @Post('appointments')
  @IdempotencyHeader()
  @ApiCreatedResponse({ type: PortalAppointmentDetail })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async book(
    @Body() body: PortalBookDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PortalAppointmentDetail> {
    const idem = { key: idempotencyKey(key), route: 'POST /portal/appointments', body };
    return answer(res, await this.booking.portalBook(principal, reqIdOf(res), body, idem));
  }

  /** Moves the parent's own single-client session to another free time (§5.15). */
  @Post('appointments/:appointmentId/move')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: PortalAppointmentDetail })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async move(
    @Param() params: AppointmentParams,
    @Body() body: MoveDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PortalAppointmentDetail> {
    const idem = { key: idempotencyKey(key), route: `POST /portal/appointments/${params.appointmentId}/move`, body };
    return answer(res, await this.booking.portalMove(principal, reqIdOf(res), params.appointmentId, body.start, idem));
  }

  /** Cancels the parent's own single-client session (§5.15). */
  @Post('appointments/:appointmentId/cancel')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: PortalAppointmentDetail })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async cancel(
    @Param() params: AppointmentParams,
    @Body() _body: PortalCancelDto, // no field is taken; the pipe refuses anything sent (§11.6)
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PortalAppointmentDetail> {
    const idem = { key: idempotencyKey(key), route: `POST /portal/appointments/${params.appointmentId}/cancel`, body: {} };
    return answer(res, await this.booking.portalCancel(principal, reqIdOf(res), params.appointmentId, idem));
  }
}
