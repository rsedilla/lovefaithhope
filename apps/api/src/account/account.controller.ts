import { Body, Controller, Get, Headers, Put, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { IdempotencyHeader, answer, reqIdOf } from '../booking/booking.controller.js';
import { idempotencyKey } from '../booking/booking.service.js';
import { AccountDetails, ChangeNameDto, ChangePhoneDto } from './account.dto.js';
import { AccountService } from './account.service.js';

// /api/v1/portal/account: a parent's own name, phone and email (ADR 0055; SKILL.md §3.17). Parent only: staff get 403
// (case 10). The parent is found by the session; no route takes a user or guardian ID (§3.19, case 9). The email is
// changed through POST /auth/email and /auth/email/confirm (Decision 15). Nothing is cached (§9.8).

@ApiTags('portal')
@ApiCookieAuth(SESSION_COOKIE)
@Roles('parent')
@Controller('portal/account')
export class PortalAccountController {
  constructor(private readonly account: AccountService) {}

  /** The name, phone and email on the account. The look at the phone is logged (§10.5). */
  @Get()
  @ApiOkResponse({ type: AccountDetails })
  @ApiProblems(401, 403)
  details(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<AccountDetails> {
    return this.account.details(principal, reqIdOf(res));
  }

  /** Changes the parent's own name: the account and the contact record together. One notice email, with no value. 409 `own_contact`. */
  @Put('name')
  @IdempotencyHeader()
  @ApiOkResponse({ type: AccountDetails })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async name(
    @Body() body: ChangeNameDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccountDetails> {
    const idem = { key: idempotencyKey(key), route: 'PUT /portal/account/name', body };
    return answer(res, await this.account.changeName(principal, reqIdOf(res), idem, body.fullName));
  }

  /**
   * Changes the parent's own phone, after the current password. 400 `password_wrong`, 429 `too_many_attempts`. One notice
   * email, with no value; the clinic sees the date. The password is not part of the key's request hash.
   */
  @Put('phone')
  @IdempotencyHeader()
  @ApiOkResponse({ type: AccountDetails })
  @ApiProblems(400, 401, 403, 404, 409, 422, 429, 503)
  async phone(
    @Body() body: ChangePhoneDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccountDetails> {
    const idem = { key: idempotencyKey(key), route: 'PUT /portal/account/phone', body: { phone: body.phone } };
    return answer(res, await this.account.changePhone(principal, reqIdOf(res), idem, body.phone, body.currentPassword));
  }
}
