import { Body, Controller, Headers, HttpCode, Param, Post, Put, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { IdempotencyHeader, answer, reqIdOf } from '../booking/booking.controller.js';
import { ClientParams, GuardianParams } from '../booking/booking.dto.js';
import { idempotencyKey } from '../booking/booking.service.js';
import {
  AddFamilyAnswer,
  AddFamilyDto,
  ClientCorrected,
  ContactCorrected,
  CorrectClientDto,
  CorrectContactDto,
  FamilyMatches,
  FamilyMatchesDto,
} from './families.dto.js';
import { FamiliesService } from './families.service.js';

// /api/v1/staff routes for "Add a family" and its corrections (ADR 0054; SKILL.md §5.34). Coordinator or admin only,
// behind the second sign-in step: a therapist and a parent get 403 (permission cases 1, 5 and 10). Nothing is cached (§9.8).

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...OFFICE_ROLES)
@Controller('staff')
export class StaffFamiliesController {
  constructor(private readonly families: FamiliesService) {}

  /** Likely matches before saving. A POST, so nothing typed is in an address or a log. Saves nothing; every match shown is logged. */
  @Post('families/matches')
  @HttpCode(200)
  @ApiOkResponse({ type: FamilyMatches })
  @ApiProblems(400, 401, 403)
  matches(
    @Body() body: FamilyMatchesDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<FamilyMatches> {
    return this.families.matches(principal, reqIdOf(res), body);
  }

  /**
   * Saves a family, whole or not at all: 201 with `saved`. 200 with `matches`: nothing was saved, because a match was not
   * in `differentFrom`. 409 `check_required`, `request_needed`, `already_linked`. No email and no invite.
   */
  @Post('families')
  @IdempotencyHeader()
  @ApiCreatedResponse({ type: AddFamilyAnswer })
  @ApiOkResponse({ type: AddFamilyAnswer, description: 'Stopped by a match; nothing saved.' })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async add(
    @Body() body: AddFamilyDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AddFamilyAnswer> {
    const idem = { key: idempotencyKey(key), route: 'POST /staff/families', body };
    const out = answer(res, await this.families.add(principal, reqIdOf(res), idem, body));
    res.status(out.saved ? 201 : 200);
    return out;
  }

  /** Corrects a client's name and birth date. 409 `details_changed`, `nothing_changed`. Lists coming sessions outside the age rule. */
  @Put('clients/:clientId/details')
  @IdempotencyHeader()
  @ApiOkResponse({ type: ClientCorrected })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async client(
    @Param() params: ClientParams,
    @Body() body: CorrectClientDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ClientCorrected> {
    const idem = { key: idempotencyKey(key), route: `PUT /staff/clients/${params.clientId.toLowerCase()}/details`, body };
    return answer(res, await this.families.correctClient(principal, reqIdOf(res), idem, params.clientId, body));
  }

  /**
   * Corrects the name and phone of a contact without an account. 409 `has_account`, `details_changed`, `nothing_changed`,
   * `own_contact` (a name change for a client's own contact: the client's correction changes both, ADR 0055 Decision 13).
   */
  @Put('guardians/:guardianId/contact')
  @IdempotencyHeader()
  @ApiOkResponse({ type: ContactCorrected })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async contact(
    @Param() params: GuardianParams,
    @Body() body: CorrectContactDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ContactCorrected> {
    const idem = { key: idempotencyKey(key), route: `PUT /staff/guardians/${params.guardianId.toLowerCase()}/contact`, body };
    return answer(res, await this.families.correctContact(principal, reqIdOf(res), idem, params.guardianId, body));
  }
}
