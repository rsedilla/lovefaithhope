import { Controller, Get } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Roles, STAFF_ROLES } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { SESSION_COOKIE } from '../auth/cookie.js';

class StaffToday {
  @ApiProperty({ type: [Object], description: 'Today’s appointments. Empty in Increment 1.' })
  appointments!: never[];

  @ApiProperty({ enum: ['coming_next_increment'] })
  note!: 'coming_next_increment';
}

// The staff area's first route (build plan Increment 1: "empty Today"). Its main use now is that the staff
// guard is exercised: parents and staff without the second factor are refused (permission case 10).
@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('staff')
export class StaffController {
  @Roles(...STAFF_ROLES)
  @Get('today')
  @ApiOkResponse({ type: StaffToday })
  @ApiProblems(401, 403)
  today(): StaffToday {
    return { appointments: [], note: 'coming_next_increment' };
  }
}
