import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OFFICE_ROLES, type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import { IdempotencyHeader, answer, reqIdOf } from '../booking/booking.controller.js';
import { idempotencyKey } from '../booking/booking.service.js';
import { CorrectRelationshipDto, EndLinkDto, LinkPage, LinkParams } from './links.dto.js';
import { LinksService } from './links.service.js';

// /api/v1/staff/links: a contact link's own page, its relationship correction and its end (ADR 0055; SKILL.md §3.24).
// Coordinator or admin only, behind the second sign-in step: a therapist and a parent get 403 (cases 9 and 10). An
// unknown, waiting or closed link answers 404. Nothing is cached (§9.8).

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...OFFICE_ROLES)
@Controller('staff/links')
export class StaffLinksController {
  constructor(private readonly links: LinksService) {}

  /** Who the contact is to the client, what they see, sessions booked with them. Logged (§10.5). */
  @Get(':linkId')
  @ApiOkResponse({ type: LinkPage })
  @ApiProblems(400, 401, 403, 404)
  page(@Param() params: LinkParams, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<LinkPage> {
    return this.links.page(principal, reqIdOf(res), params.linkId);
  }

  /** Corrects the relationship of a confirmed link (never to or from `self`). The change log keeps the old one. */
  @Put(':linkId/relationship')
  @IdempotencyHeader()
  @ApiOkResponse({ type: LinkPage })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async relationship(
    @Param() params: LinkParams,
    @Body() body: CorrectRelationshipDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LinkPage> {
    const idem = { key: idempotencyKey(key), route: `PUT /staff/links/${params.linkId.toLowerCase()}/relationship`, body };
    return answer(
      res,
      await this.links.correctRelationship(principal, reqIdOf(res), idem, params.linkId, body.relationship, body.identityChecked === true),
    );
  }

  /**
   * Ends a confirmed link: the person no longer sees the client and is sent nothing more about them (§8.25). Sessions
   * booked with them stay booked. Can't be undone. 409 `already_ended`.
   */
  @Post(':linkId/end')
  @HttpCode(200)
  @IdempotencyHeader()
  @ApiOkResponse({ type: LinkPage })
  @ApiProblems(400, 401, 403, 404, 409, 422, 503)
  async end(
    @Param() params: LinkParams,
    @Body() body: EndLinkDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LinkPage> {
    const idem = { key: idempotencyKey(key), route: `POST /staff/links/${params.linkId.toLowerCase()}/end`, body };
    return answer(res, await this.links.end(principal, reqIdOf(res), idem, params.linkId, body.reason));
  }
}
