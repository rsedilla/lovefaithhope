import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  AGES,
  type AgeRange,
  EMAIL_MAX,
  MESSAGE_MAX,
  MODES,
  type Mode,
  NAME_MAX,
  PH_MOBILE,
  SERVICES,
  type ServiceKey,
  WHO,
  type Who,
} from './options.js';

// Request body for POST /api/v1/assessment-requests. Validated with whitelist and
// forbidNonWhitelisted (SKILL.md §11.6): any other field is refused.

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const NO_CONTROL_CHARS = /^[^\p{Cc}]*$/u;
// The message may keep line breaks and tabs, but no other control characters.
const MESSAGE_CHARS = /^(?:[^\p{Cc}]|[\n\r\t])*$/u;

export class AssessmentRequestDto {
  @ApiProperty({ enum: Object.keys(WHO) })
  @IsIn(Object.keys(WHO))
  who!: Who;

  @ApiProperty({ enum: Object.keys(AGES) })
  @IsIn(Object.keys(AGES))
  age!: AgeRange;

  @ApiProperty({ enum: Object.keys(SERVICES) })
  @IsIn(Object.keys(SERVICES))
  service!: ServiceKey;

  @ApiProperty({ enum: Object.keys(MODES) })
  @IsIn(Object.keys(MODES))
  mode!: Mode;

  @ApiProperty({ minLength: 1, maxLength: NAME_MAX })
  @Transform(trim)
  @IsString()
  @Length(1, NAME_MAX)
  @Matches(NO_CONTROL_CHARS)
  name!: string;

  @ApiProperty({ description: 'Philippine mobile number; spaces and dashes are removed first.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @IsString()
  @Matches(PH_MOBILE)
  phone!: string;

  @ApiProperty({ format: 'email', maxLength: EMAIL_MAX })
  @Transform(trim)
  @IsString()
  @MaxLength(EMAIL_MAX)
  @IsEmail({ allow_display_name: false, allow_ip_domain: false, require_tld: true })
  email!: string;

  @ApiPropertyOptional({ maxLength: MESSAGE_MAX })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(MESSAGE_MAX)
  @Matches(MESSAGE_CHARS)
  message?: string;

  /** Must be exactly true (PRD FR-09: required consent checkbox). */
  @ApiProperty({ enum: [true] })
  @IsBoolean()
  @Equals(true)
  consent!: boolean;

  /** Honeypot (SKILL.md §8.18): hidden from people; a filled value means a bot. */
  @ApiPropertyOptional({ maxLength: 500, description: 'Leave empty.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  website?: string;
}

/** 202 answer: the request was received (also for a retry or a honeypot hit). */
export class AssessmentRequestReceived {
  @ApiProperty({ enum: ['received'] })
  status!: 'received';
}
