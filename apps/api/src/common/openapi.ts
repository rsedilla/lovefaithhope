import { applyDecorators } from '@nestjs/common';
import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
  DocumentBuilder,
  type OpenAPIObject,
  SwaggerModule,
  getSchemaPath,
} from '@nestjs/swagger';
import type { INestApplication } from '@nestjs/common';

// OpenAPI contract (SKILL.md §11.7, ADR 0001 §4.5). The document is generated from the
// controllers and DTOs by scripts in package.json and committed as openapi.json; the web
// client's types come from it. No Swagger UI or JSON route is served by the API.

export class FieldErrorDto {
  @ApiProperty()
  field!: string;

  @ApiProperty()
  code!: string;
}

/** RFC 9457 Problem Details with a stable `code` (§11.2); mirrors ProblemBody in problem.ts. */
export class ProblemDto {
  @ApiProperty({ enum: ['about:blank'] })
  type!: 'about:blank';

  @ApiProperty()
  title!: string;

  @ApiProperty()
  status!: number;

  @ApiProperty()
  code!: string;

  @ApiPropertyOptional()
  detail?: string;

  @ApiPropertyOptional({ type: [FieldErrorDto] })
  errors?: FieldErrorDto[];
}

/** Documents error answers as application/problem+json. */
export function ApiProblems(...statuses: number[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(ProblemDto, FieldErrorDto),
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: 'Problem Details (RFC 9457)',
        content: { 'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } } },
      }),
    ),
  );
}

export function openApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Love Faith Hope API')
    .setVersion('1')
    .setDescription(
      'Launch 1: health check and the assessment request form. Launch 2 Increment 1: accounts, sign-in and sessions. Increment 2: availability, time off, Zoom links and the staff calendar. Increment 3: booking, moving and cancelling for staff and parents.',
    )
    .addCookieAuth('__Host-lfh_session')
    .build();
  return SwaggerModule.createDocument(app, config);
}
