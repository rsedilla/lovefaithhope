import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/access.js';

class HealthStatus {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

// GET /api/v1/health for the uptime monitor (SKILL.md §2.20). Holds no data.
// SKILL.md §11.8 says it is OK when the API can reach the database. Launch 1 has no
// database (§8.16), so it reports the API process only; the database check is added with
// the first Launch 2 migration that the API uses.
@ApiTags('health')
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  @ApiOkResponse({ type: HealthStatus })
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
