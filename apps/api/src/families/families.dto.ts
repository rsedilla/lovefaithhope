import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { IsId, check, trim } from '../booking/booking.dto.js';
import { IsRealDate, NotAfterToday, NotTooEarly, PlainText } from '../children/children.dto.js';
import { RELATIONSHIPS } from '../children/relationships.js';
import { CLIENT_LISTS, type ClientList, ClientPerson, type FamilyRelationship } from '../clients/clients.dto.js';
import { SEAT_STATES, SESSION_MODES, type SeatState, type SessionMode } from '../schedule/schedule.dto.js';

// Request and answer shapes for "Add a family" and its corrections (ADR 0054; SKILL.md §5.34). Office only. Whitelisted
// DTOs (§11.6): no body has a field for an account, who saved, a status, a nickname, an address or a note (§1.2, §10.10).
// Names, emails and phones travel only in a body. The bodies are flat, so every refused field is named in `errors`.

const FAMILY_RELATIONSHIPS = [...RELATIONSHIPS, 'self'] as const;

/**
 * A typed phone number as it is stored (E.164): spaces, dots, dashes and brackets go, and a Philippine number written
 * with its leading 0 gets +63. Anything else is left for the check below to refuse.
 */
export function storedPhone(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const v = value.replace(/[\s().-]/g, '');
  if (v === '') {
    return null;
  }
  return /^0[1-9]/.test(v) ? `+63${v.slice(1)}` : /^63\d{8,10}$/.test(v) ? `+${v}` : v;
}

/** E.164; for +63, a mobile number (9 and nine digits) or a landline with its area code. */
export function isPhone(v: unknown): boolean {
  return typeof v === 'string' && (v.startsWith('+63') ? /^\+63(9\d{9}|[2-8]\d{7,9})$/.test(v) : /^\+[1-9]\d{7,14}$/.test(v));
}

const toStoredPhone = ({ value }: { value: unknown }): unknown => storedPhone(value);
const lowerEmail = ({ value }: { value: unknown }): unknown => {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : value;
  return v === '' ? null : v;
};
const idList = (v: unknown): boolean =>
  Array.isArray(v) && v.every((x) => typeof x === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x));

// ---- bodies ----

/**
 * Looks for likely matches. Send what is typed so far; a part left out is not compared. `guardianId` and `clientId` are
 * not compared either: they only say which matches are already linked.
 */
export class FamilyMatchesDto {
  @ApiPropertyOptional({ type: String, nullable: true, format: 'email', maxLength: 254 })
  @Transform(lowerEmail)
  @IsOptional()
  @IsEmail({ allow_display_name: false, allow_ip_domain: false, require_tld: true })
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'International form, or a Philippine number with its leading 0, which is saved as +63. Spaces, dots, dashes and brackets are removed.',
  })
  @Transform(toStoredPhone)
  @IsOptional()
  @check('phone', isPhone)
  phone?: string | null;

  @ApiPropertyOptional({ minLength: 1, maxLength: 80, description: 'The client’s first name.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @PlainText()
  givenName?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 80 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @PlainText()
  familyName?: string;

  @ApiPropertyOptional({
    format: 'date',
    description: 'YYYY-MM-DD. Codes: realDate (not on the calendar), notTooEarly (before 1900), notAfterToday (after today in Manila).',
  })
  @IsOptional()
  @IsRealDate()
  @NotTooEarly()
  @NotAfterToday()
  dateOfBirth?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A contact on record: “Add another child”.' })
  @IsOptional()
  @IsId()
  guardianId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A client on record: “Add another parent or guardian”.' })
  @IsOptional()
  @IsId()
  clientId?: string;
}

/**
 * A contact: `guardianId` of one on record, or a new one's name with an email or a phone. A client: `clientId` of one on
 * record, or a new one's names and birth date. Never both forms of one person.
 */
export class AddFamilyDto extends FamilyMatchesDto {
  @ApiProperty({ enum: FAMILY_RELATIONSHIPS, description: 'What the contact is to the client. `self`: an adult client who is their own contact.' })
  @IsIn(FAMILY_RELATIONSHIPS)
  relationship!: FamilyRelationship;

  @ApiPropertyOptional({ minLength: 1, maxLength: 160, description: 'A new contact’s full name. Leave it out for `self`: it is the client’s name.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  @PlainText()
  contactName?: string;

  @ApiPropertyOptional({
    description:
      'The office confirms it checked who the parent is and their relationship to the child (SKILL.md §3.22). Needed, and recorded, only when the contact has a portal account; without it 409 `check_required`.',
  })
  @IsOptional()
  @IsBoolean()
  identityChecked?: boolean;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: 60,
    description: 'The `id` of every match the person was shown and said is someone else. Any other match stops the save.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @check('isIdList', idList)
  differentFrom?: string[];
}

const VERSION = /^\d{1,18}$/;

export class CorrectClientDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @PlainText()
  givenName!: string;

  @ApiProperty({ minLength: 1, maxLength: 80 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @PlainText()
  familyName!: string;

  @ApiProperty({ format: 'date', description: 'YYYY-MM-DD; the codes are those of a new client.' })
  @IsRealDate()
  @NotTooEarly()
  @NotAfterToday()
  dateOfBirth!: string;

  @ApiProperty({ description: '`onFile.version` of the client the person was looking at.' })
  @IsString()
  @Matches(VERSION)
  version!: string;
}

export class CorrectContactDto {
  @ApiProperty({ minLength: 1, maxLength: 160 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  @PlainText()
  name!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'As for a new contact. Left out, empty or null = no phone; only when an email is on file.',
  })
  @Transform(toStoredPhone)
  @IsOptional()
  @check('phone', isPhone)
  phone?: string | null;

  @ApiProperty({ description: 'The `version` of the contact the person was looking at.' })
  @IsString()
  @Matches(VERSION)
  version!: string;
}

// ---- answers ----

export class MatchedPerson extends ClientPerson {
  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiProperty({ description: 'This contact has a portal account.' })
  hasAccount!: boolean;
}

export class MatchedClient {
  @ApiProperty({ format: 'uuid', description: 'The client. Send it in `differentFrom` when it is someone else.' })
  id!: string;

  @ApiProperty()
  givenName!: string;

  @ApiProperty()
  familyName!: string;

  @ApiProperty({ format: 'date' })
  dateOfBirth!: string;

  @ApiProperty({ enum: CLIENT_LISTS })
  status!: ClientList;

  @ApiProperty({ description: 'Already linked to the contact sent, or to a contact in this answer.' })
  alreadyLinked!: boolean;

  @ApiProperty({ type: [MatchedPerson], description: 'People with a confirmed link.' })
  people!: MatchedPerson[];
}

export class MatchedContactClient {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty({ description: 'First letter of the family name.' })
  initial!: string;

  @ApiProperty({ enum: FAMILY_RELATIONSHIPS })
  relationship!: FamilyRelationship;
}

export class MatchedContact {
  @ApiProperty({ format: 'uuid', description: 'The guardian. Send it in `differentFrom` when it is someone else.' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  hasAccount!: boolean;

  @ApiProperty()
  sameEmail!: boolean;

  @ApiProperty()
  samePhone!: boolean;

  @ApiProperty({ description: 'Already linked to the client sent, or to a client in this answer.' })
  alreadyLinked!: boolean;

  @ApiProperty({ type: [MatchedContactClient], description: 'Clients with a confirmed link to this contact.' })
  clients!: MatchedContactClient[];
}

/** A child a parent asked to add; it waits in Child links. */
export class MatchedRequest {
  @ApiProperty({ format: 'uuid', description: 'The request. Send it in `differentFrom` when it is another child.' })
  id!: string;

  @ApiProperty()
  givenName!: string;

  @ApiProperty()
  familyName!: string;

  @ApiProperty({ format: 'date' })
  dateOfBirth!: string;

  @ApiProperty()
  parentName!: string;

  @ApiProperty({ enum: FAMILY_RELATIONSHIPS })
  relationship!: FamilyRelationship;

  @ApiProperty({ description: 'Always true: only an account sends a request.' })
  hasAccount!: boolean;

  @ApiProperty({ format: 'date-time' })
  sentAt!: string;
}

/** No email or phone is in a match, only whether it is the same. */
export class FamilyMatches {
  @ApiProperty({ type: [MatchedClient], description: 'Same full name and birth date.' })
  clients!: MatchedClient[];

  @ApiProperty({ type: [MatchedContact], description: 'Same email or phone.' })
  contacts!: MatchedContact[];

  @ApiProperty({ type: [MatchedRequest], description: 'A waiting child request with the same full name and birth date.' })
  requests!: MatchedRequest[];
}

export class SavedFamily {
  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiProperty({ format: 'uuid' })
  clientId!: string;
}

/** Exactly one of the two: saved, or stopped by matches with nothing saved. */
export class AddFamilyAnswer {
  @ApiPropertyOptional({ type: SavedFamily, nullable: true, description: 'null: nothing was saved.' })
  saved!: SavedFamily | null;

  @ApiPropertyOptional({ type: FamilyMatches, nullable: true, description: 'Every match, the ones already judged different too. null when saved.' })
  matches!: FamilyMatches | null;
}

export class SessionOutsideAge {
  @ApiProperty({ format: 'uuid' })
  appointmentId!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty()
  service!: string;

  @ApiProperty({ enum: SESSION_MODES })
  mode!: SessionMode;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;
}

export class ClientCorrected {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty({
    type: [SessionOutsideAge],
    description: 'Coming sessions the age rule doesn’t allow at the birth date now on file, soonest first. They stay booked (ADR 0054 Decision 10).',
  })
  outsideAge!: SessionOutsideAge[];
}

export class ContactCorrected extends PickType(SavedFamily, ['guardianId'] as const) {}
