import {
  Body,
  type CanActivate,
  Controller,
  type ExecutionContext,
  Headers,
  HttpCode,
  Injectable,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiAcceptedResponse, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { ProblemException } from '../common/problem.js';
import { AssessmentRequestDto, AssessmentRequestReceived } from './assessment-request.dto.js';
import { AssessmentRequestsService } from './assessment-requests.service.js';
import { IDEMPOTENCY_KEY } from './idempotency.js';

/** Runs before body validation so every submission counts toward the limit (§8.18). */
@Injectable()
export class SubmissionRateLimitGuard implements CanActivate {
  constructor(private readonly service: AssessmentRequestsService) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    // req.ip honours "trust proxy" (main.ts): the client address Caddy passed on.
    this.service.checkRateLimit(req.ip ?? 'unknown', res.locals.reqId as string);
    return true;
  }
}

@ApiTags('assessment-requests')
@Controller('assessment-requests')
export class AssessmentRequestsController {
  constructor(private readonly service: AssessmentRequestsService) {}

  /**
   * POST /api/v1/assessment-requests. 202 means the request was received. The answer is the
   * same for a first send, a retry with the same Idempotency-Key, and a honeypot hit.
   */
  @Public()
  @Post()
  @HttpCode(202)
  @UseGuards(SubmissionRateLimitGuard)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A new UUID per request; retries reuse it.',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiAcceptedResponse({ type: AssessmentRequestReceived, description: 'Received.' })
  @ApiProblems(400, 403, 409, 413, 415, 422, 429, 503)
  async create(
    @Body() body: AssessmentRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ status: 'received' }> {
    if (!idempotencyKey || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw new ProblemException(
        400,
        'idempotency_key_required',
        'Send an Idempotency-Key header with a UUID.',
      );
    }
    await this.service.submit(body, idempotencyKey.toLowerCase(), res.locals.reqId as string);
    return { status: 'received' };
  }
}
