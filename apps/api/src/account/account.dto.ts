import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { check, trim } from '../booking/booking.dto.js';
import { PlainText } from '../children/children.dto.js';
import { isPhone, storedPhone } from '../families/families.dto.js';

// Request and answer shapes for a parent's own Account page (ADR 0055; SKILL.md §3.17). Whitelisted DTOs (§11.6): no
// body names a user, a guardian or an account: the API finds the parent by the session (§3.19). The name and phone
// travel only in a body, never in an address or a log (§10.8).

export class AccountDetails {
  @ApiProperty({ description: 'The name the clinic knows the parent by: the contact record’s, else the account’s.' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'International form (E.164). Null before the account is linked to a family.' })
  phone!: string | null;

  @ApiProperty({ format: 'email', description: 'The account email, used to sign in and for the notice.' })
  email!: string;

  @ApiProperty({ description: 'An adult who is their own contact: the name is the client’s, changed only by the clinic (ADR 0055 Decision 13).' })
  ownContact!: boolean;

  @ApiProperty({ description: 'The account is linked to the clinic’s family record, so the name and phone can be changed here.' })
  linked!: boolean;
}

export class ChangeNameDto {
  @ApiProperty({ minLength: 1, maxLength: 120, description: 'The full name. One name: the account and the clinic’s contact record change together.' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @PlainText()
  fullName!: string;
}

const toStoredPhone = ({ value }: { value: unknown }): unknown => storedPhone(value);

export class ChangePhoneDto {
  @ApiProperty({
    description: 'International form, or a Philippine number with its leading 0, saved as +63. Spaces, dots, dashes and brackets are removed. Never empty: a phone is changed, not removed (ADR 0055 Decision 10).',
  })
  @Transform(toStoredPhone)
  @IsNotEmpty({ message: 'required' })
  @check('phone', isPhone)
  phone!: string;

  @ApiProperty({ format: 'password', maxLength: 1024, description: 'The current password, asked again (ADR 0055 Decision 2). A wrong one counts toward the cool-down (§3.18).' })
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  currentPassword!: string;
}
