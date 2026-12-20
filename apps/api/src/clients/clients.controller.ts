import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles, STAFF_ROLES } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { IdempotencyHeader, answer, reqIdOf } from '../booking/booking.controller.js';
import { ClientParams, GuardianParams } from '../booking/booking.dto.js';
import { idempotencyKey } from '../booking/booking.service.js';
import {
  ChooseServicesDto,
  ClientCards,
  ClientProfile,
  ClientSearchDto,
  ContactEmailDto,
  ContactEmailSaved,
  FamilyContact,
  HistoryQuery,
  RecordDto,
  RecordParams,
  SessionHistory,
  SessionRecord,
} from './clients.dto.js';
import { ClientsService } from './clients.service.js';

// /api/v1/staff routes for Clients and Session history (PRD FR-30b, FR-34, FR-35, FR-40; ADR 0053). Staff only, behind
// the second sign-in step. Another therapist's client, session or record answers 404 (§4.4, cases 1 and 5). Contact
// details and "what the family can book" are office only (403 for a therapist). Nothing is cached (§9.8).

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...STAFF_ROLES)
@Controller('staff')
export class StaffClientsController {
  constructor(private readonly clients: ClientsService) {}

  /** A page of clients, in name order. A POST, so the search words are in no address and no log. Changes nothing. */
  @Post('clients/search')
  @HttpCode(200)
  @ApiOkResponse({ type: ClientCards })
  @ApiProblems(400, 401, 403)
  search(
    @Body() body: ClientSearchDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ClientCards> {
    return this.clients.search(principal, reqIdOf(res), body);
  }

  /** One client: family (no phone, no email of a parent without an account), sessions, what the family can book. Logged. */
  @Get('clients/:clientId')
  @ApiOkResponse({ type: ClientProfile })
  @ApiProblems(400, 401, 403, 404)
  client(
    @Param() params: ClientParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ClientProfile> {
    return this.clients.client(principal, reqIdOf(res), params.clientId);
  }

  /** Sets which services the family can book. Office only. 409 `step_not_done`: the service before it isn't done. */
  @Put('clients/:clientId/services')
  @Roles(...OFFICE_ROLES)
  @IdempotencyHeader()
  @ApiOkResponse({ type: ClientProfile })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async services(
    @Param() params: ClientParams,
    @Body() body: ChooseServicesDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ClientProfile> {
    const idem = { key: idempotencyKey(key), route: `PUT /staff/clients/${params.clientId.toLowerCase()}/services`, body };
    return answer(res, await this.clients.chooseServices(principal, reqIdOf(res), idem, params.clientId, body.bookingTypeIds));
  }

  /** A guardian's phone, and the email on file of one without an account. Office only. Every look is recorded. */
  @Get('guardians/:guardianId/contact')
  @Roles(...OFFICE_ROLES)
  @ApiOkResponse({ type: FamilyContact })
  @ApiProblems(400, 401, 403, 404)
  contact(
    @Param() params: GuardianParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<FamilyContact> {
    return this.clients.contact(principal, reqIdOf(res), params.guardianId);
  }

  /** Changes the email on file of a parent without an account (ADR 0025). Office only. 409 `has_account`. */
  @Put('guardians/:guardianId/email')
  @Roles(...OFFICE_ROLES)
  @IdempotencyHeader()
  @ApiOkResponse({ type: ContactEmailSaved })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async email(
    @Param() params: GuardianParams,
    @Body() body: ContactEmailDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ContactEmailSaved> {
    const idem = { key: idempotencyKey(key), route: `PUT /staff/guardians/${params.guardianId.toLowerCase()}/email`, body };
    return answer(res, await this.clients.setEmail(principal, reqIdOf(res), idem, params.guardianId, body.email));
  }

  /** Sessions to record, and one month of recorded ones; for everyone or for one client. */
  @Get('session-history')
  @ApiOkResponse({ type: SessionHistory })
  @ApiProblems(400, 401, 403, 404)
  history(
    @Query() query: HistoryQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionHistory> {
    return this.clients.history(principal, reqIdOf(res), query.clientId ?? null, query.month ?? null);
  }

  /** One client's record of one session: its version, the suggested number, what saving would change. 409 `session_changed`: cancelled. */
  @Get('appointments/:appointmentId/clients/:clientId/record')
  @ApiOkResponse({ type: SessionRecord })
  @ApiProblems(400, 401, 403, 404, 409)
  record(
    @Param() params: RecordParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionRecord> {
    return this.clients.record(principal, reqIdOf(res), params.appointmentId, params.clientId);
  }

  /**
   * Records attendance and number, or corrects them. 409 `session_not_started`, `payment_needed`, `session_changed`,
   * `already_recorded`, `nothing_changed`.
   */
  @Put('appointments/:appointmentId/clients/:clientId/record')
  @IdempotencyHeader()
  @ApiOkResponse({ type: SessionRecord })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async save(
    @Param() params: RecordParams,
    @Body() body: RecordDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionRecord> {
    const idem = {
      key: idempotencyKey(key),
      route: `PUT /staff/appointments/${params.appointmentId.toLowerCase()}/clients/${params.clientId.toLowerCase()}/record`,
      body,
    };
    return answer(res, await this.clients.save(principal, reqIdOf(res), idem, params.appointmentId, params.clientId, body));
  }
}
