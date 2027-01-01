import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

// Request and answer bodies for /api/v1/auth (SKILL.md §11.6: whitelist + forbidNonWhitelisted, so a body
// with role, status, user_id or any other field is refused, permission case 8). Field errors carry a code,
// never the value sent.

const EMAIL_MAX = 254;
/** Long enough for any real password (the policy maximum is checked in the service, §3.3). */
const PASSWORD_FIELD_MAX = 1024;

const email = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);
const NO_CONTROL_CHARS = /^[^\p{Cc}]*$/u;

function EmailField(): PropertyDecorator {
  return (target, key) => {
    ApiProperty({ format: 'email', maxLength: EMAIL_MAX })(target, key);
    Transform(email)(target, key);
    IsString()(target, key);
    MaxLength(EMAIL_MAX)(target, key);
    IsEmail({ allow_display_name: false, allow_ip_domain: false, require_tld: true })(target, key);
  };
}

function PasswordField(description: string): PropertyDecorator {
  return (target, key) => {
    ApiProperty({ minLength: 1, maxLength: PASSWORD_FIELD_MAX, description })(target, key);
    IsString()(target, key);
    Length(1, PASSWORD_FIELD_MAX)(target, key);
  };
}

export class SignInDto {
  @EmailField()
  email!: string;

  @PasswordField('The password as typed. Paste and password managers are welcome (SKILL.md §3.3).')
  password!: string;
}

export class SecondFactorDto {
  @ApiPropertyOptional({ description: 'The 6-digit code from the authenticator app.', pattern: '^\\d{6}$' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') : value))
  @IsString()
  @Matches(/^\d{6}$/)
  code?: string;

  @ApiPropertyOptional({ description: 'One unused recovery code, instead of `code`.', maxLength: 24 })
  @IsOptional()
  @IsString()
  @Length(1, 24)
  recoveryCode?: string;
}

export class SignUpDto {
  @ApiProperty({ description: 'The invite code the clinic gave (10 characters).', maxLength: 24 })
  @Transform(trim)
  @IsString()
  @Length(1, 24)
  inviteCode!: string;

  @EmailField()
  email!: string;
}

/** The emailed code, the name and the password come together; there is no request with the code alone (ADR 0072). */
export class VerifyEmailDto {
  @EmailField()
  email!: string;

  @ApiProperty({ pattern: '^\\d{6}$', description: 'The 6-digit code from the email.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') : value))
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @ApiProperty({ minLength: 1, maxLength: 120, description: 'Your name as the clinic should see it.' })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  @Matches(NO_CONTROL_CHARS)
  displayName!: string;

  @PasswordField('The password of the new account: at least 15 characters (SKILL.md §3.3).')
  password!: string;
}

export class EmailOnlyDto {
  @EmailField()
  email!: string;
}

export class ResetPasswordDto {
  @EmailField()
  email!: string;

  @ApiProperty({ pattern: '^\\d{6}$', description: 'The 6-digit code from the email.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') : value))
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @PasswordField('The new password: at least 15 characters (SKILL.md §3.3).')
  newPassword!: string;

  @ApiPropertyOptional({ description: 'Staff only: the authenticator code (SKILL.md §3.16).', pattern: '^\\d{6}$' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') : value))
  @IsString()
  @Matches(/^\d{6}$/)
  totpCode?: string;

  @ApiPropertyOptional({ description: 'Staff only: one unused recovery code, instead of totpCode.', maxLength: 24 })
  @IsOptional()
  @IsString()
  @Length(1, 24)
  recoveryCode?: string;
}

export class ChangeEmailDto {
  @PasswordField('The current password (SKILL.md §3.17).')
  currentPassword!: string;

  @EmailField()
  newEmail!: string;
}

export class ConfirmEmailDto {
  @ApiProperty({ pattern: '^\\d{6}$' })
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') : value))
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class InviteDto {
  @ApiProperty({ description: 'The invite code the clinic gave (10 characters).', maxLength: 24 })
  @Transform(trim)
  @IsString()
  @Length(1, 24)
  inviteCode!: string;
}

export class AuthenticatorFinishDto {
  @ApiProperty({ pattern: '^\\d{6}$', description: 'The 6-digit code the authenticator app shows for the new key.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') : value))
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @ApiProperty({ maxLength: 200, description: 'The sealedKey from POST /auth/authenticator/start, as received.' })
  @IsString()
  @Length(1, 200)
  sealedKey!: string;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: PASSWORD_FIELD_MAX,
    description: 'Only when the answer was 400 password_required: the session is 5 minutes old or more (ADR 0044).',
  })
  @IsOptional()
  @IsString()
  @Length(1, PASSWORD_FIELD_MAX)
  currentPassword?: string;
}

export class NewRecoveryCodesDto {
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: PASSWORD_FIELD_MAX,
    description: 'The current password; always needed (ADR 0044 Decision 3). Missing: 400 password_required.',
  })
  @IsOptional()
  @IsString()
  @Length(1, PASSWORD_FIELD_MAX)
  currentPassword?: string;
}

// ---- answers --------------------------------------------------------------------------------------------
const STAGES = ['ready', 'second_factor', 'enrol'] as const;
const AREAS = ['portal', 'staff'] as const;

export class SignInResult {
  @ApiProperty({
    enum: STAGES,
    description: 'ready: signed in. second_factor: staff, type the authenticator code next. enrol: staff with no authenticator set up yet.',
  })
  stage!: (typeof STAGES)[number];

  @ApiProperty({ enum: AREAS, description: 'Where the person goes once the stage is ready.' })
  area!: (typeof AREAS)[number];
}

export class SessionInfo extends SignInResult {
  @ApiProperty()
  displayName!: string;

  @ApiProperty({ format: 'email' })
  email!: string;

  @ApiProperty({ enum: ['parent', 'therapist', 'coordinator', 'admin'] })
  role!: 'parent' | 'therapist' | 'coordinator' | 'admin';
}

export class Accepted {
  @ApiProperty({ enum: ['accepted'], description: 'The same answer whether or not an account exists (SKILL.md §3.15).' })
  status!: 'accepted';
}

export class InviteResult {
  @ApiProperty({ enum: ['linked'] })
  @IsIn(['linked'])
  result!: 'linked';
}

export class AuthenticatorStartResult {
  @ApiProperty({ description: 'The setup key to type into an authenticator app (base32, 32 characters).', example: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' })
  setupKey!: string;

  @ApiProperty({ description: 'The otpauth:// address the QR code shows. Account label: the clinic name only.' })
  otpauthUri!: string;

  @ApiProperty({ description: 'Send back with the first code. Kept in page memory only; good for 10 minutes, for this session only.' })
  sealedKey!: string;
}

export class RecoveryCodesResult {
  @ApiProperty({
    type: [String],
    minItems: 10,
    maxItems: 10,
    description: 'The 10 recovery codes, shown once (XXXXX-XXXXX). The server keeps only their hashes.',
  })
  codes!: string[];
}

export class RecoveryCodeCount {
  @ApiProperty({ minimum: 0, description: 'Codes not used yet.' })
  unused!: number;

  @ApiProperty({ minimum: 0, description: 'Codes in the current set (10).' })
  setSize!: number;
}
