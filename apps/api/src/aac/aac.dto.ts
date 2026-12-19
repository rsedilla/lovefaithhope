import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { IsId, IsInstant, PortalLatestProof, check } from '../booking/booking.dto.js';
import { RELATIONSHIPS, type Relationship } from '../children/relationships.js';
import { SEAT_STATES, SESSION_MODES, type SeatState, type SessionMode } from '../schedule/schedule.dto.js';

// Request and answer shapes for AAC screening requests (PRD FR-29, J9; ADR 0052; design/aac-requests/spec.md §12).
// Whitelisted DTOs (SKILL.md §11.6): a parent's body has no field for who it is for, the age group, the family, who
// sent it, a status, an appointment, a reason or who handled it (permission case 9); the database works those out
// (migration 0025). No answer on the parent's side has a field for the close reason or the date of closing (§5.31).

export const COMMUNICATION_METHODS = ['speech', 'sounds', 'gestures', 'pointing', 'pictures', 'device_or_app', 'writing', 'other'] as const;
export type CommunicationMethod = (typeof COMMUNICATION_METHODS)[number];

/** The six choices of AR-21 (clinic question 74). `und` only appears on a request whose family was erased. */
export const HOME_LANGUAGES = ['fil', 'en', 'nan', 'ceb', 'bik', 'other'] as const;
export type HomeLanguage = (typeof HOME_LANGUAGES)[number];
export const STORED_LANGUAGES = [...HOME_LANGUAGES, 'und'] as const;

export const PREFERRED_MODES = ['online', 'face_to_face', 'either'] as const;
export type PreferredMode = (typeof PREFERRED_MODES)[number];

/** ADR 0023's list (AR-126). Only the clinic sees it. */
export const CLOSE_REASONS = ['family_asked', 'not_reached', 'duplicate', 'other'] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export const AGE_GROUPS = ['child', 'teen', 'adult'] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];

const THERAPIST = /^(me|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
/** Only control characters can't be stored; line breaks are fine in the note. */
const PlainText = (lines: boolean): PropertyDecorator =>
  check('plainText', (v) => typeof v !== 'string' || !/\p{Cc}/u.test(lines ? v.replace(/[\n\r\t]/g, '') : v));
const emptyToNull = ({ value }: { value: unknown }): unknown => {
  const v = typeof value === 'string' ? value.trim() : value;
  return v === '' ? null : v;
};

// ---- parameters ----

export class AacRequestParams {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  requestId!: string;
}

export const AAC_LISTS = ['waiting', 'booked', 'past'] as const;
export type AacList = (typeof AAC_LISTS)[number];

export class AacListQuery {
  @ApiProperty({ enum: AAC_LISTS })
  @IsIn(AAC_LISTS)
  list!: AacList;
}

// ---- bodies: parent ----

export class AacRequestDto {
  @ApiProperty({ format: 'uuid', description: 'A child the parent sees on My children, linked or waiting.' })
  @IsId()
  clientId!: string;

  @ApiProperty({ enum: COMMUNICATION_METHODS, isArray: true, minItems: 1, maxItems: 8 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(COMMUNICATION_METHODS.length)
  @ArrayUnique()
  @IsIn(COMMUNICATION_METHODS, { each: true })
  communicationMethods!: CommunicationMethod[];

  @ApiProperty()
  @IsBoolean()
  usesAacTool!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 100, description: 'Only with usesAacTool = true. Empty or null = none.' })
  @Transform(emptyToNull)
  @IsOptional()
  @ValidateIf((o: AacRequestDto) => o.aacToolName !== null)
  @IsString()
  @MaxLength(100)
  @PlainText(false)
  aacToolName?: string | null;

  @ApiProperty({ enum: PREFERRED_MODES })
  @IsIn(PREFERRED_MODES)
  preferredMode!: PreferredMode;

  @ApiProperty({ enum: HOME_LANGUAGES, isArray: true, minItems: 1, maxItems: 6 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(HOME_LANGUAGES.length)
  @ArrayUnique()
  @IsIn(HOME_LANGUAGES, { each: true })
  homeLanguages!: HomeLanguage[];

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500, description: 'Empty or null = none.' })
  @Transform(emptyToNull)
  @IsOptional()
  @ValidateIf((o: AacRequestDto) => o.note !== null)
  @IsString()
  @MaxLength(500)
  @PlainText(true)
  note?: string | null;
}

/** The body of a withdrawal: no field (SKILL.md §11.6). */
export class AacWithdrawDto {
  @Equals(undefined)
  readonly requestId?: undefined;
}

// ---- bodies: clinic ----

class VersionDto {
  @ApiProperty({ minimum: 1, description: 'The version the page was opened on. An older one answers 409 `request_answered`.' })
  @IsInt()
  @Min(1)
  version!: number;
}

export class AacContactedDto extends VersionDto {}

export class AacCloseDto extends VersionDto {
  @ApiProperty({ enum: CLOSE_REASONS, description: 'ADR 0023. No free text. The family never sees it (§5.31).' })
  @IsIn(CLOSE_REASONS)
  reason!: CloseReason;
}

export class AacBookDto extends VersionDto {
  @ApiPropertyOptional({ description: '`me` (default) for the signed-in account’s own calendar, or a therapist ID.' })
  @IsOptional()
  @IsString()
  @Matches(THERAPIST)
  therapistId?: string;

  @ApiProperty({ enum: SESSION_MODES })
  @IsIn(SESSION_MODES)
  mode!: SessionMode;

  @ApiProperty({ format: 'date-time', description: 'ISO 8601 with offset (§11.1). The length is the AAC Screening’s.' })
  @IsInstant()
  start!: string;

  @ApiPropertyOptional({ description: 'True = the staff member read the online-session consent to the parent, who agreed (§5.19).' })
  @IsOptional()
  @IsBoolean()
  consentRecorded?: boolean;
}

// ---- answers: parent ----

export class AacFormChild {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty({ description: 'The nickname, or else the given name.' })
  firstName!: string;

  @ApiProperty()
  initial!: string;

  @ApiProperty({ enum: ['confirmed', 'pending'] })
  link!: 'confirmed' | 'pending';

  @ApiProperty({ description: 'False = 18 or over (see `adult`), an open request, a done screening or a "Closed" still showing (AR-13).' })
  mayAsk!: boolean;

  @ApiProperty({ description: '18 or over today in Manila: no request in the portal, show the adult line (AR-14; SKILL.md §5.32). No birth date on file = false.' })
  adult!: boolean;
}

export class AacContact {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty()
  email!: string;
}

export class AacForm {
  @ApiProperty({ type: [AacFormChild], description: 'The children on My children, linked first, then by name. A relationship of "self" is never listed (O3).' })
  children!: AacFormChild[];

  @ApiProperty({ type: AacContact })
  contact!: AacContact;
}

export class AacSent {
  @ApiProperty({ format: 'uuid' })
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  clientId!: string;
}

export class AacAnswers {
  @ApiProperty({ enum: COMMUNICATION_METHODS, isArray: true })
  communicationMethods!: CommunicationMethod[];

  @ApiProperty()
  usesAacTool!: boolean;

  @ApiProperty({ type: String, nullable: true })
  aacToolName!: string | null;

  @ApiProperty({ enum: PREFERRED_MODES })
  preferredMode!: PreferredMode;

  @ApiProperty({ enum: STORED_LANGUAGES, isArray: true })
  homeLanguages!: string[];

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}

export class PortalAacRequest extends AacAnswers {
  @ApiProperty({ format: 'uuid' })
  requestId!: string;

  @ApiProperty({ format: 'date-time' })
  sentAt!: string;
}

export class AacScreening {
  @ApiProperty({ format: 'uuid' })
  appointmentId!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty({ enum: SESSION_MODES })
  mode!: SessionMode;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;
}

/**
 * Where the payment of the family's own seat stands (AR-55 to AR-55e). Never the image, its file name, the method,
 * the reference number, who added it by name, or a reason other than the yes/no below (§5.26, §5.27).
 */
export class AacPayment {
  @ApiProperty({ description: 'The seat waits for an approved payment proof before it is confirmed (§5.23).' })
  needed!: boolean;

  @ApiProperty({ description: 'Screenshots on this seat, clinic-added ones included (ADR 0047 Decision 6).' })
  proofs!: number;

  @ApiProperty({ description: 'How many more the seat can take (§5.24).' })
  moreAllowed!: number;

  @ApiProperty({ type: PortalLatestProof, nullable: true, description: 'The newest screenshot: who added it and where it stands.' })
  latest!: PortalLatestProof | null;

  @ApiProperty({ description: 'The newest is the family’s own and was not accepted because the amount didn’t match (AR-55d).' })
  amountMismatch!: boolean;
}

export class PortalAacScreening extends AacScreening {
  @ApiProperty({ type: AacPayment, nullable: true, description: 'Null when the seat needs no payment and has none, or is another guardian’s.' })
  payment!: AacPayment | null;
}

export const AAC_CARD_STATES = ['waiting', 'booked', 'done', 'closed'] as const;
export type AacCardState = (typeof AAC_CARD_STATES)[number];

/** The AAC section of a child's card (spec §4). Never a reason or a date of closing (§5.31). */
export class PortalAac {
  @ApiProperty({ enum: AAC_CARD_STATES })
  state!: AacCardState;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Waiting or booked. For "See what you sent" and Withdraw.' })
  requestId!: string | null;

  @ApiProperty({ description: 'This account sent it: only then "See what you sent" and "Withdraw request" show.' })
  mine!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Waiting or booked: when it was sent (AR-51).' })
  sentAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Waiting again: the start of the screening that didn’t go ahead (AR-52).' })
  didNotGoAhead!: string | null;

  @ApiProperty({ type: PortalAacScreening, nullable: true, description: 'Booked: the screening (AR-53 to AR-55e).' })
  screening!: PortalAacScreening | null;

  @ApiProperty({ description: 'The person is 18 or over today in Manila: another request can’t be sent here (AR-63, AR-70). No birth date on file = false.' })
  adult!: boolean;
}

// ---- answers: clinic ----

export const AAC_CHIPS = ['new', 'contacted', 'again', 'booked', 'waiting_for_payment', 'done', 'closed'] as const;
export type AacChip = (typeof AAC_CHIPS)[number];

export class StaffAacRow {
  @ApiProperty({ format: 'uuid' })
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty({ description: 'The nickname, or else the given name.' })
  childName!: string;

  @ApiProperty()
  childInitial!: string;

  @ApiProperty({ type: Number, nullable: true, description: 'Whole years today (Manila); null = no birth date.' })
  ageYears!: number | null;

  @ApiProperty({ enum: AGE_GROUPS, description: 'Worked out on the day it was sent.' })
  ageGroup!: AgeGroup;

  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiProperty()
  parentName!: string;

  @ApiProperty({ enum: [...RELATIONSHIPS, 'self'], nullable: true, description: 'Of the parent’s link to the child, whatever its state.' })
  relationship!: Relationship | 'self' | null;

  @ApiProperty({ format: 'date-time' })
  sentAt!: string;

  @ApiProperty({ enum: PREFERRED_MODES })
  preferredMode!: PreferredMode;

  @ApiProperty({ enum: AAC_CHIPS })
  chip!: AacChip;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Waiting again: the screening that didn’t go ahead.' })
  previousScreening!: string | null;

  @ApiProperty({ description: 'The parent’s link to the child is confirmed: only then can the screening be booked (Decision 14).' })
  childLinked!: boolean;

  @ApiProperty({ description: 'False = the parent can’t see this request any more (AR-107).' })
  parentSees!: boolean;

  @ApiProperty({ type: AacScreening, nullable: true, description: 'Booked or done.' })
  screening!: AacScreening | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  closedAt!: string | null;

  @ApiProperty({ enum: CLOSE_REASONS, nullable: true })
  closeReason!: CloseReason | null;
}

export class StaffAacList {
  @ApiProperty({ description: 'Waiting requests, whichever list was asked for.' })
  waiting!: number;

  @ApiProperty({ type: [StaffAacRow], description: 'Waiting: oldest first. Booked: soonest screening first. Past: newest first. At most 200.' })
  requests!: StaffAacRow[];
}

export class AacWaitingCount {
  @ApiProperty()
  waiting!: number;
}

export class AacConsentText {
  @ApiProperty()
  version!: string;

  @ApiProperty()
  text!: string;
}

/** What the booking step needs (AR-141 to AR-144, AR-153). */
export class AacBooking {
  @ApiProperty({ format: 'uuid', description: 'The AAC Screening service, for the free times.' })
  bookingTypeId!: string;

  @ApiProperty()
  online!: boolean;

  @ApiProperty()
  faceToFace!: boolean;

  @ApiProperty({ description: 'In minutes, face-to-face; null = not offered that way.', type: Number, nullable: true })
  minutesFaceToFace!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  minutesOnline!: number | null;

  @ApiProperty()
  needsPayment!: boolean;

  @ApiProperty({ description: 'An online consent in force at the current wording.' })
  consentOnFile!: boolean;

  @ApiProperty({ type: AacConsentText, nullable: true, description: 'Null = online booking is closed (§5.20).' })
  consent!: AacConsentText | null;
}

export class StaffAacRequest extends StaffAacRow {
  @ApiProperty({ minimum: 1, description: 'Send it back with every action.' })
  version!: number;

  @ApiProperty({ type: AacAnswers })
  answers!: AacAnswers;

  @ApiProperty({ description: 'The account’s email. The phone is a separate, logged read.' })
  email!: string;

  @ApiProperty({ enum: ['submitted', 'under_review', 'scheduled', 'completed', 'declined'] })
  status!: 'submitted' | 'under_review' | 'scheduled' | 'completed' | 'declined';

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Child not linked yet: the child link request to open (AR-125).' })
  linkRequestId!: string | null;

  @ApiProperty({ type: AacBooking, nullable: true, description: 'Waiting and linked only. Null for a waiting, linked request = the AAC Screening service is switched off (AR-155).' })
  booking!: AacBooking | null;
}

export class AacDone {
  @ApiProperty({ format: 'uuid' })
  requestId!: string;
}

export class AacBooked extends AacDone {
  @ApiProperty({ type: AacScreening })
  screening!: AacScreening;
}

/** AR-170: the answers a therapist reads on their own screening. No contact details. */
export class AppointmentAacRequest {
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'For the link to the request. Office only (SKILL.md §4.2).' })
  requestId!: string | null;

  @ApiProperty({ enum: COMMUNICATION_METHODS, isArray: true })
  communicationMethods!: CommunicationMethod[];

  @ApiProperty()
  usesAacTool!: boolean;

  @ApiProperty({ type: String, nullable: true })
  aacToolName!: string | null;

  @ApiProperty({ enum: STORED_LANGUAGES, isArray: true })
  homeLanguages!: string[];

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}
