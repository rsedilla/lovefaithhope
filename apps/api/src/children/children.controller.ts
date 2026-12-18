import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { IdempotencyHeader, answer, reqIdOf } from '../booking/booking.controller.js';
import { GuardianParams } from '../booking/booking.dto.js';
import { idempotencyKey } from '../booking/booking.service.js';
import {
  AddChildDto,
  ChildLinkRequestDetail,
  ChildLinkRequests,
  ChildParams,
  ChildRecord,
  ChildSaved,
  ConfirmRequestDto,
  EditChildDto,
  FindRecordsQuery,
  FoundRecords,
  GuardianPhone,
  LinkRequestDto,
  PortalChildDetails,
  PortalChildren,
  RefuseRequestDto,
  RequestAnswered,
  RequestParams,
  RequestRecordParams,
  RequestsQuery,
  WaitingCount,
  WithdrawDto,
} from './children.dto.js';
import { ChildrenService } from './children.service.js';

// /api/v1 routes for "My children" (parents) and child link requests (the clinic). PRD FR-21, FR-35; ADR 0051.
// - /portal/children...: parents only, own children (§4.1, §4.4). No route here says whether the clinic holds a
//   matching record, why a request wasn't approved, or what was checked (§3.22, §3.23).
// - /staff/child-links..., /staff/guardians/:id/phone: office roles only (§4.23); a therapist gets 403.
// Every write needs an `Idempotency-Key` (§11.5). Nothing is cached (§9.8).

@ApiTags('portal')
@ApiCookieAuth(SESSION_COOKIE)
@Roles('parent')
@Controller('portal/children')
export class PortalChildrenController {
  constructor(private readonly children: ChildrenService) {}

  /** The parent's own children: linked ones with their next session, waiting ones, and requests not approved. */
  @Get()
  @ApiOkResponse({ type: PortalChildren })
  @ApiProblems(401, 403)
  list(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<PortalChildren> {
    return this.children.list(principal, reqIdOf(res));
  }

  /** The details of one linked or waiting child. Anything else answers the same 404 (§4.4). */
  @Get(':clientId')
  @ApiOkResponse({ type: PortalChildDetails })
  @ApiProblems(400, 401, 403, 404)
  details(
    @Param() params: ChildParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PortalChildDetails> {
    return this.children.details(principal, reqIdOf(res), params.clientId);
  }

  /**
   * Asks the clinic to add a child. 409 `account_not_linked`: no invite code used yet. 409 `already_on_list`: on this
   * parent's own list. 429 `too_many_requests` with `Retry-After`. The answer is the same for every child (§3.22).
   */
  @Post()
  @IdempotencyHeader()
  @ApiCreatedResponse({ type: ChildSaved })
  @ApiProblems(400, 401, 403, 409, 422, 429, 503)
  async add(
    @Body() body: AddChildDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ChildSaved> {
    const idem = { key: idempotencyKey(key), route: 'POST /portal/children', body };
    return answer(res, await this.children.add(principal, reqIdOf(res), idem, body));
  }

  /** Replaces the details of a waiting request. 409 `already_answered` once the clinic has answered (§3.23). */
  @Put(':clientId')
  @IdempotencyHeader()
  @ApiOkResponse({ type: ChildSaved })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async edit(
    @Param() params: ChildParams,
    @Body() body: EditChildDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ChildSaved> {
    const idem = { key: idempotencyKey(key), route: `PUT /portal/children/${params.clientId.toLowerCase()}`, body };
    return answer(res, await this.children.edit(principal, reqIdOf(res), idem, params.clientId, body));
  }

  /** Withdraws a waiting request. 409 `already_answered` once the clinic has answered (§3.23). */
  @Post(':clientId/withdraw')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: ChildSaved })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async withdraw(
    @Param() params: ChildParams,
    @Body() body: WithdrawDto, // no field is taken; the pipe refuses anything sent (§11.6)
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ChildSaved> {
    const idem = { key: idempotencyKey(key), route: `POST /portal/children/${params.clientId.toLowerCase()}/withdraw`, body };
    return answer(res, await this.children.withdraw(principal, reqIdOf(res), idem, params.clientId));
  }
}

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...OFFICE_ROLES)
@Controller('staff')
export class StaffChildLinksController {
  constructor(private readonly children: ChildrenService) {}

  /** Requests waiting for an answer, oldest first, or the ones not approved, newest first. */
  @Get('child-links')
  @ApiOkResponse({ type: ChildLinkRequests })
  @ApiProblems(400, 401, 403)
  requests(
    @Query() query: RequestsQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ChildLinkRequests> {
    return this.children.requests(principal, reqIdOf(res), query.list);
  }

  /** How many requests wait, for the menu. Names nobody, so it isn't a look at a record (§10.5). */
  @Get('child-links/count')
  @ApiOkResponse({ type: WaitingCount })
  @ApiProblems(401, 403)
  count(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<WaitingCount> {
    return this.children.waitingCount(principal, reqIdOf(res));
  }

  /**
   * One waiting request with its version and the possible matches. 409 `request_withdrawn` or `request_answered` when
   * it doesn't wait any more.
   */
  @Get('child-links/:requestId')
  @ApiOkResponse({ type: ChildLinkRequestDetail })
  @ApiProblems(400, 401, 403, 404, 409)
  request(
    @Param() params: RequestParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ChildLinkRequestDetail> {
    return this.children.request(principal, reqIdOf(res), params.requestId);
  }

  /** "Find the record": children in the clinic's records, by part of their name. */
  @Get('child-links/:requestId/records')
  @ApiOkResponse({ type: FoundRecords })
  @ApiProblems(400, 401, 403, 404, 409)
  findRecords(
    @Param() params: RequestParams,
    @Query() query: FindRecordsQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<FoundRecords> {
    return this.children.findRecords(principal, reqIdOf(res), params.requestId, query.name);
  }

  /** One record to compare with the request, in the same shape as a possible match. 404 `record_not_found`. */
  @Get('child-links/:requestId/records/:clientId')
  @ApiOkResponse({ type: ChildRecord })
  @ApiProblems(400, 401, 403, 404, 409)
  compareRecord(
    @Param() params: RequestRecordParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ChildRecord> {
    return this.children.compareRecord(principal, reqIdOf(res), params.requestId, params.clientId);
  }

  /** Confirms a new child. 409 `match_found` when a record matches that isn't in `differentFrom` (CL-69). */
  @Post('child-links/:requestId/confirm')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: RequestAnswered })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async confirm(
    @Param() params: RequestParams,
    @Body() body: ConfirmRequestDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RequestAnswered> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/child-links/${params.requestId.toLowerCase()}/confirm`, body };
    return answer(res, await this.children.confirm(principal, reqIdOf(res), idem, params.requestId, body));
  }

  /**
   * Links a child the clinic already holds to the parent's account and closes the request, together (ADR 0051
   * Decisions 6 and 7). Needs the confirmed identity check: 409 `check_required` without it.
   */
  @Post('child-links/:requestId/link')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: RequestAnswered })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async link(
    @Param() params: RequestParams,
    @Body() body: LinkRequestDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RequestAnswered> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/child-links/${params.requestId.toLowerCase()}/link`, body };
    return answer(res, await this.children.link(principal, reqIdOf(res), idem, params.requestId, body));
  }

  /** Doesn't approve a request, with a reason from the list. The parent never sees the reason (§3.23). */
  @Post('child-links/:requestId/refuse')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: RequestAnswered })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async refuse(
    @Param() params: RequestParams,
    @Body() body: RefuseRequestDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RequestAnswered> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/child-links/${params.requestId.toLowerCase()}/refuse`, body };
    return answer(res, await this.children.refuse(principal, reqIdOf(res), idem, params.requestId, body));
  }

  /** The number on a guardian's record, to call before linking (CL-46). Every look is recorded. */
  @Get('guardians/:guardianId/phone')
  @ApiOkResponse({ type: GuardianPhone })
  @ApiProblems(400, 401, 403, 404)
  guardianPhone(
    @Param() params: GuardianParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<GuardianPhone> {
    return this.children.guardianPhone(principal, reqIdOf(res), params.guardianId);
  }
}
