import { Controller, Get, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { type Principal, Roles } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { AppDb } from '../db/app-db.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';

class PortalMe {
  @ApiProperty({ description: 'True once an invite has linked this account to the clinic’s family record.' })
  linked!: boolean;
}

// The parent portal's first route: is this account linked to a family yet (§3.20)? Read on lfh_app as the
// signed-in parent, so row-level security applies (§4.5).
@ApiTags('portal')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('portal')
export class PortalController {
  constructor(private readonly db: AppDb) {}

  @Roles('parent')
  @Get('me')
  @ApiOkResponse({ type: PortalMe })
  @ApiProblems(401, 403)
  async me(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<PortalMe> {
    const linked = await this.db.asActor(principal, res.locals.reqId as string, async (c) => {
      const r = await c.query<{ linked: boolean }>('SELECT lfh.actor_guardian_id() IS NOT NULL AS linked', []);
      return r.rows[0]?.linked === true;
    });
    return { linked };
  }
}
