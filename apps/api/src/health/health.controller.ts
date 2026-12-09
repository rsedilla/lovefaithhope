import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { ProblemException } from '../common/problem.js';
import { AppDb } from '../db/app-db.js';

class HealthStatus {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

// GET /api/v1/health for the uptime monitor (SKILL.md §2.20). Holds no data. OK when the API can reach the
// database (§11.8); 503 when it can't.
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: AppDb) {}

  @Public()
  @Get()
  @ApiOkResponse({ type: HealthStatus })
  @ApiProblems(503)
  async check(): Promise<{ status: 'ok' }> {
    if (!(await this.db.ping())) {
      throw new ProblemException(503, 'database_unreachable');
    }
    return { status: 'ok' };
  }
}
