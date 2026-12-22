import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { AAC_CHIPS, type AacChip } from '../aac/aac.dto.js';
import { IsId, check, trim } from '../booking/booking.dto.js';
import { RELATIONSHIPS, type Relationship } from '../children/relationships.js';
import { SEAT_STATES, SESSION_MODES, type SeatState, type SessionMode } from '../schedule/schedule.dto.js';

// Request and answer shapes for Clients and Session history (PRD FR-30b, FR-34, FR-35, FR-40; ADR 0053;
// design/clients-history/spec.md §9). Staff only. Whitelisted DTOs (SKILL.md §11.6): no body has a field for who
// recorded, when, an override or a status beyond attended / didn't attend. The search words travel in a body, never in
// an address. Phone numbers and the email of a parent with no account are only in FamilyContact, a logged read (§10.5).

export const CLIENT_LISTS = ['active', 'inactive'] as const;
export type ClientList = (typeof CLIENT_LISTS)[number];
const FAMILY_RELATIONSHIPS = [...RELATIONSHIPS, 'self'] as const;
export type FamilyRelationship = Relationship | 'self';
/** One page of cards (spec §2). */
export const CLIENTS_PER_PAGE = 8;

// ---- parameters and bodies ----

export class ClientSearchDto {
  @ApiProperty({ enum: CLIENT_LISTS })
  @IsIn(CLIENT_LISTS)
  list!: ClientList;

  @ApiPropertyOptional({ maxLength: 80, description: 'Part of the client’s or a parent’s name. Empty = everyone. In the body, so it is in no address and no log.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 10000, default: 0, description: 'How many cards are already shown.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  skip?: number;
}

export class RecordParams {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  appointmentId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsId()
  clientId!: string;
}

export class HistoryQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'One client’s sessions only.' })
  @IsOptional()
  @IsId()
  clientId?: string;

  @ApiPropertyOptional({ pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: 'A month, clinic time. Left out: the newest month with a recorded session.' })
  @IsOptional()
  @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/)
  month?: string;
}

export class RecordDto {
  @ApiProperty({ description: 'true = attended, false = didn’t attend.' })
  @IsBoolean()
  attended!: boolean;

  @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: 999, description: 'Only for a service with a program length (SKILL.md §5.28). null = none.' })
  @ValidateIf((o: RecordDto) => o.sessionNumber !== null)
  @IsInt()
  @Min(1)
  @Max(999)
  sessionNumber!: number | null;

  @ApiProperty({ description: 'The `version` of the record the person was looking at.' })
  @IsString()
  @Matches(/^\d{1,9}\.\d{1,20}$/)
  version!: string;
}

export class ChooseServicesDto {
  @ApiProperty({ type: [String], description: 'Every service open to the family after this save. One left out is ended; its history stays.' })
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @AllIds()
  bookingTypeIds!: string[];
}

export class ContactEmailDto {
  @ApiProperty({ format: 'email', maxLength: 254 })
  @Transform(({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({ allow_display_name: false, allow_ip_domain: false, require_tld: true })
  @MaxLength(254)
  email!: string;
}

// ---- answers ----

/** One client's seat in one session. Cancelled and waitlisted seats are never listed. */
export class ClientSession {
  @ApiProperty({ format: 'uuid' })
  appointmentId!: string;

  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty({ description: 'First letter of the family name.' })
  initial!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty()
  service!: string;

  @ApiProperty({ description: 'The booking type’s fixed code.' })
  serviceCode!: string;

  @ApiProperty({ enum: SESSION_MODES })
  mode!: SessionMode;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;

  @ApiPropertyOptional({ type: Number, nullable: true })
  sessionNumber!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Sessions in the program, or null for a service without one.' })
  programLength!: number | null;

  @ApiProperty({ description: 'Started, not recorded, and not waiting for a payment.' })
  canRecord!: boolean;

  @ApiProperty({ description: 'Can be moved or cancelled: no seat of the session is recorded (SKILL.md §5.33).' })
  canChange!: boolean;

  @ApiPropertyOptional({ format: 'uuid', description: 'The seat, for adding a payment screenshot. Office only, and only while it waits for payment (§4.4).' })
  seatId?: string;

  @ApiPropertyOptional({ description: 'A payment screenshot waits for review. Office only.' })
  proofWaiting?: boolean;

  @ApiPropertyOptional({
    description: 'The client’s age that day is outside the service’s ages, and no age exception was booked (ADR 0054). Office only, upcoming sessions of a client’s page.',
  })
  outsideAge?: boolean;

  @ApiPropertyOptional({ description: 'The contact the session was booked with. Office only, upcoming sessions of a client’s page.' })
  contactName?: string;

  @ApiPropertyOptional({
    description: 'That contact’s link to the client has ended (ADR 0055 Decision 6): the session stays booked, nothing more is sent to them. Office only.',
  })
  contactLinkEnded?: boolean;
}

export class ClientPerson {
  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: FAMILY_RELATIONSHIPS })
  relationship!: FamilyRelationship;
}

export class NextSession {
  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;
}

export class LastRecorded {
  @ApiProperty()
  service!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  sessionNumber!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  programLength!: number | null;
}

export class ClientCard {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  initial!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  ageYears!: number | null;

  @ApiProperty({ type: [ClientPerson], description: 'People with a confirmed link.' })
  people!: ClientPerson[];

  @ApiPropertyOptional({ type: LastRecorded, nullable: true, description: 'The newest recorded session with a number, else the newest recorded one.' })
  last!: LastRecorded | null;

  @ApiPropertyOptional({ type: NextSession, nullable: true })
  next!: NextSession | null;
}

export class ClientCards {
  @ApiProperty({ description: 'How many clients match.' })
  total!: number;

  @ApiProperty({ type: [ClientCard] })
  clients!: ClientCard[];
}

export class FamilyMember extends ClientPerson {
  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiProperty()
  hasAccount!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The portal account’s email. Office only; null without an account.' })
  accountEmail!: string | null;

  @ApiProperty({ description: 'A booking email can reach this contact: an account’s, or the one on file (ADR 0054). Never the address.' })
  hasEmail!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'For a correction of the name or phone. Office only.' })
  version!: string | null;

  @ApiPropertyOptional({ format: 'uuid', description: 'The link, for its own page (ADR 0055). Office only.' })
  linkId?: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time', description: 'When the link was confirmed. Office only.' })
  linkedAt?: string | null;
}

/** A link that ended (ADR 0055 Decision 11): kept, marked Ended, with who, when and why. Office only. */
export class EndedLink {
  @ApiProperty({ format: 'uuid' })
  linkId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: FAMILY_RELATIONSHIPS })
  relationship!: FamilyRelationship;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  linkedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  linkedBy!: string | null;

  @ApiProperty({ format: 'date-time' })
  endedAt!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  endedBy!: string | null;

  @ApiProperty({ enum: ['entered_in_error', 'guardian_request', 'custody_change', 'other'] })
  reason!: 'entered_in_error' | 'guardian_request' | 'custody_change' | 'other';
}

export class ServiceChoice {
  @ApiProperty({ format: 'uuid' })
  bookingTypeId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'The family may book it (an eligibility record in force).' })
  open!: boolean;

  @ApiProperty({ description: 'The service that must be done first is done.' })
  stepDone!: boolean;
}

export class ClientAac {
  @ApiProperty()
  screeningDone!: boolean;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'The newest request, for the link. Office only.' })
  requestId!: string | null;

  @ApiPropertyOptional({ enum: AAC_CHIPS, nullable: true })
  chip!: AacChip | null;
}

/** What a correction starts from (ADR 0054 Decision 5). */
export class ClientOnFile {
  @ApiProperty()
  givenName!: string;

  @ApiProperty()
  familyName!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Shown instead of the first name when there is one. Not corrected here.' })
  nickname!: string | null;

  @ApiProperty({ description: 'Send it back with a correction.' })
  version!: string;
}

export class ClientProfile {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  initial!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  ageYears!: number | null;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  dateOfBirth!: string | null;

  @ApiProperty({ enum: CLIENT_LISTS })
  status!: ClientList;

  @ApiPropertyOptional({ type: ClientOnFile, nullable: true, description: 'The full name on file. Office only; null for a therapist.' })
  onFile!: ClientOnFile | null;

  @ApiProperty({ type: [FamilyMember], description: 'No phone, and no email of a parent without an account: see the contact read.' })
  family!: FamilyMember[];

  @ApiPropertyOptional({ type: [EndedLink], nullable: true, description: 'Links that ended, newest first (ADR 0055). Office only; null for a therapist.' })
  endedLinks!: EndedLink[] | null;

  @ApiProperty({ type: [ClientSession], description: 'Not over and not recorded, soonest first.' })
  upcoming!: ClientSession[];

  @ApiProperty({ type: [ClientSession], description: 'Over but not recorded first, then the 3 newest recorded.' })
  past!: ClientSession[];

  @ApiProperty()
  pastTotal!: number;

  @ApiPropertyOptional({ type: LastRecorded, nullable: true })
  last!: LastRecorded | null;

  @ApiPropertyOptional({ type: [ServiceChoice], nullable: true, description: 'Services the clinic opens for the family. null: a client on the AAC path only.' })
  services!: ServiceChoice[] | null;

  @ApiPropertyOptional({ type: ClientAac, nullable: true })
  aac!: ClientAac | null;

  @ApiProperty({ description: 'This account may open and end services, and see contact details: office only.' })
  office!: boolean;
}

export class ClientName {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  initial!: string;
}

export class SessionHistory {
  @ApiPropertyOptional({ type: ClientName, nullable: true })
  client!: ClientName | null;

  @ApiProperty({ description: 'Sessions that are over or recorded; cancelled ones are not counted.' })
  pastTotal!: number;

  @ApiProperty({ type: [ClientSession], description: 'Over and not recorded, newest first. Empty when a month is asked for.' })
  toRecord!: ClientSession[];

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The month of `sessions`, like 2027-01. null: nothing recorded yet.' })
  month!: string | null;

  @ApiProperty({ type: [ClientSession], description: 'Recorded sessions of that month, newest first.' })
  sessions!: ClientSession[];

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The next older month with a recorded session.' })
  olderMonth!: string | null;
}

export class UsedNumber {
  @ApiProperty()
  number!: number;

  @ApiProperty({ format: 'date-time' })
  start!: string;
}

export class RecordProgram {
  @ApiProperty()
  length!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'The number on the newest recorded session of this client and service.' })
  lastRecorded!: number | null;

  @ApiProperty({ description: 'One more than the last recorded; 1 when there is none. NEEDS SLP APPROVAL (SKILL.md §16.46).' })
  suggested!: number;

  @ApiProperty({ type: [UsedNumber], description: 'Numbers already on this client’s other sessions of this service.' })
  used!: UsedNumber[];
}

export class BookedLater {
  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty()
  service!: string;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;
}

export const REQUEST_MOVES = ['waiting', 'booked', 'done', 'ended'] as const;
export type RequestMove = (typeof REQUEST_MOVES)[number];

/** What saving would change besides this record (spec §6, §9 item 6). Worked out by the database. */
export class RecordEffects {
  @ApiProperty({ description: 'This service counts as done for the client now.' })
  stepDone!: boolean;

  @ApiProperty({ description: 'It would still count as done if this session weren’t attended.' })
  stepStays!: boolean;

  @ApiProperty({ type: [String], description: 'Services that need this one first.' })
  services!: string[];

  @ApiProperty({ type: [BookedLater], description: 'The client’s coming sessions of those services. They stay booked.' })
  booked!: BookedLater[];

  @ApiPropertyOptional({ enum: REQUEST_MOVES, nullable: true, description: 'For correcting an ATTENDED record: where its AAC request goes with “didn’t attend”. null: it doesn’t move. On a first record it is always null, also when saving “didn’t attend” sends a booked request back to waiting.' })
  requestIfMissed!: RequestMove | null;

  @ApiProperty({ description: 'The AAC request goes to done with “attended”.' })
  requestIfAttended!: boolean;

  @ApiProperty({ description: 'A newer AAC screening is booked for that request. It stays booked.' })
  newScreeningBooked!: boolean;
}

export class SessionRecord extends ClientSession {
  @ApiProperty({ description: 'Send it back with the save.' })
  version!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Who recorded it. Staff only; a parent is never told (§4.22).' })
  recordedBy!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  recordedAt!: string | null;

  @ApiPropertyOptional({ type: RecordProgram, nullable: true, description: 'null: a service without a program length has no session number.' })
  program!: RecordProgram | null;

  @ApiProperty({ type: RecordEffects })
  effects!: RecordEffects;
}

export class FamilyContact {
  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Send it back with a correction of the name or phone.' })
  version!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  phone!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The email on file of a parent without an account; null with one.' })
  email!: string | null;

  @ApiProperty()
  hasAccount!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time', description: 'When the parent last changed their own phone in the portal (ADR 0055 Decision 5).' })
  phoneChangedAt!: string | null;

  @ApiProperty({
    description:
      'A client’s own contact (a confirmed self link): the name changes only with the client’s name (ADR 0055 Decision 13); a name change here is 409 own_contact.',
  })
  ownContact!: boolean;
}

export class ContactEmailSaved {
  @ApiProperty({ format: 'uuid' })
  guardianId!: string;
}

function AllIds(): PropertyDecorator {
  return check('isId', (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)));
}
