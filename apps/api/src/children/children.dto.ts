import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, Equals, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { IsId, check, trim } from '../booking/booking.dto.js';
import { SEAT_STATES, SESSION_MODES, type SeatState, type SessionMode } from '../schedule/schedule.dto.js';
import { clinicIso } from '../schedule/time.js';
import { PortalAac } from '../aac/aac.dto.js';

// Request and answer shapes for "My children" (design/my-children/spec.md §3, §6) and the clinic's child link
// requests (design/staff-dashboard/child-links-spec.md §6). Whitelisted DTOs (§11.6): a parent has no field for a
// status, the relationship of an existing request, who asked or who checked (permission case 9). No answer on the
// parent's side has a field for a match, a reason, the identity check or the date of an answer (§3.22, §3.23).

import { RELATIONSHIPS, type Relationship } from './relationships.js';
export { RELATIONSHIPS, type Relationship };

export const REFUSE_REASONS = ['entered_in_error', 'guardian_request', 'other'] as const;
export type RefuseReason = (typeof REFUSE_REASONS)[number];

// ---- field rules (My children spec §3). Each date rule passes when an earlier one fails, so one code comes back ----

const EARLIEST = '1900-01-01';
const ADULT_AGE = 18;

function realDate(value: unknown): value is string {
  const m = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (!m) {
    return false;
  }
  const t = new Date(0);
  t.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return t.toISOString().slice(0, 10) === value;
}

/** Today's date at the clinic. */
export const manilaToday = (now = new Date()): string => clinicIso(now).slice(0, 10);

const notTooEarly = (v: unknown): boolean => !realDate(v) || v >= EARLIEST;
const notAfterToday = (v: unknown): boolean => !realDate(v) || v <= manilaToday();
/** Under 18 today: the 18th birthday is still ahead. Someone born on 29 February turns 18 on 1 March. */
export function isUnder18(v: unknown, today = manilaToday()): boolean {
  return !realDate(v) || `${Number(v.slice(0, 4)) + ADULT_AGE}${v.slice(4)}` > today || !notAfterToday(v);
}

export const IsRealDate = (): PropertyDecorator => check('realDate', realDate);
export const NotTooEarly = (): PropertyDecorator => check('notTooEarly', notTooEarly);
export const NotAfterToday = (): PropertyDecorator => check('notAfterToday', notAfterToday);
const Under18 = (): PropertyDecorator => check('under18', (v) => !notTooEarly(v) || isUnder18(v));
/** Any letters, hyphens or apostrophes are fine (no pattern check); only control characters can't be stored. */
export const PlainText = (): PropertyDecorator => check('plainText', (v) => typeof v !== 'string' || !/\p{Cc}/u.test(v));

export const emptyToNull = ({ value }: { value: unknown }): unknown => {
  const v = typeof value === 'string' ? value.trim() : value;
  return v === '' ? null : v;
};

// ---- parameters ----

export class ChildParams {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  clientId!: string;
}

export class RequestParams {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  requestId!: string;
}

export class RequestRecordParams extends RequestParams {
  @ApiProperty({ format: 'uuid', description: 'A child in the clinic’s records.' })
  @IsId()
  clientId!: string;
}

export const REQUEST_LISTS = ['waiting', 'not_approved'] as const;
export type RequestList = (typeof REQUEST_LISTS)[number];

export class RequestsQuery {
  @ApiProperty({ enum: REQUEST_LISTS })
  @IsIn(REQUEST_LISTS)
  list!: RequestList;
}

export class FindRecordsQuery {
  @ApiProperty({ minLength: 2, maxLength: 80, description: 'Part of the child’s name or nickname.' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @PlainText()
  name!: string;
}

// ---- bodies ----

/** Also the body of an edit, without the relationship: to change that, withdraw and send again (MC-30). */
export class AddChildDto {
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

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 80, description: 'Left out, empty or null = none.' })
  @Transform(emptyToNull)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @PlainText()
  nickname?: string | null;

  @ApiProperty({
    format: 'date',
    description:
      'YYYY-MM-DD. The error code says what is wrong: realDate (not on the calendar), notTooEarly (before 1900), notAfterToday (after today in Manila), under18 (18 or older).',
  })
  @IsRealDate()
  @NotTooEarly()
  @NotAfterToday()
  @Under18()
  dateOfBirth!: string;

  @ApiProperty({ enum: RELATIONSHIPS, description: 'What the parent is to the child.' })
  @IsIn(RELATIONSHIPS)
  relationship!: Relationship;
}

export class EditChildDto extends OmitType(AddChildDto, ['relationship'] as const) {}

/** The body of a withdrawal: no field, written as PortalOpenZoomDto is (booking.dto.ts; SKILL.md §11.6). */
export class WithdrawDto {
  @Equals(undefined)
  readonly clientId?: undefined;
}

class AnswerDto {
  @ApiProperty({ minimum: 1, description: 'The version of the request the answer is for. An older one is refused with 409 `request_changed`.' })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ConfirmRequestDto extends AnswerDto {
  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: 20,
    description: 'The matching records the office compared and said are a different child (CL-53). Any other match answers 409 `match_found`.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @check('isIdList', (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x)))
  differentFrom?: string[];
}

export class LinkRequestDto extends AnswerDto {
  @ApiProperty({ format: 'uuid', description: 'The child in the clinic’s records to link.' })
  @IsId()
  clientId!: string;

  @ApiProperty({ description: 'The office confirms it checked who the parent is and their relationship to the child (§3.22). False answers 409 `check_required`.' })
  @IsBoolean()
  identityChecked!: boolean;
}

export class RefuseRequestDto extends AnswerDto {
  @ApiProperty({ enum: REFUSE_REASONS, description: 'Entered by mistake, the family asked us to, or other. Only the clinic sees it; no free text.' })
  @IsIn(REFUSE_REASONS)
  reason!: RefuseReason;
}

// ---- answers: parent ----

export class NextSession {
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

export class PortalChild {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty({ description: 'The name to show: the nickname, or else the given name.' })
  firstName!: string;

  @ApiProperty({ description: 'The first letter of the family name, for "Mika R.".' })
  initial!: string;

  @ApiProperty({ enum: ['confirmed', 'pending'], description: 'pending = the clinic has not confirmed the link yet; such a child can’t be booked.' })
  link!: 'confirmed' | 'pending';

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When the request was sent. Only while it waits.' })
  sentAt!: string | null;

  @ApiProperty({ type: NextSession, nullable: true, description: 'The soonest session of a linked child.' })
  nextSession!: NextSession | null;

  @ApiProperty({ type: PortalAac, nullable: true, description: 'The AAC section of the card (design/aac-requests/spec.md §4). Null = none.' })
  aac!: PortalAac | null;

  @ApiProperty({ description: 'The "Ask for an AAC screening" link shows (AR-01).' })
  mayAskAac!: boolean;
}

export class RefusedChild {
  @ApiProperty({ format: 'uuid', description: 'Only to tell rows apart; no route takes it.' })
  requestId!: string;

  @ApiProperty()
  firstName!: string;
}

export class PortalChildren {
  @ApiProperty({ description: 'False = this account has no family record yet: show the invite code step, with no "Add a child" (MC-05).' })
  accountLinked!: boolean;

  @ApiProperty({ type: [PortalChild], description: 'The signed-in parent’s own children only (§1.1): linked, then waiting, by name.' })
  children!: PortalChild[];

  @ApiProperty({ type: [RefusedChild], description: 'Requests not approved, for the time the clinic set or until that child is linked. No reason and no date.' })
  notApproved!: RefusedChild[];

  @ApiProperty({ description: 'The clinic ended a link lately. Never which child (MC-14).' })
  linkEnded!: boolean;
}

export class PortalChildDetails {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  givenName!: string;

  @ApiProperty()
  familyName!: string;

  @ApiProperty({ type: String, nullable: true })
  nickname!: string | null;

  @ApiProperty({ format: 'date' })
  dateOfBirth!: string;

  @ApiProperty({ enum: [...RELATIONSHIPS, 'self'] })
  relationship!: Relationship | 'self';

  @ApiProperty({ enum: ['confirmed', 'pending'], description: 'Only a pending one can be edited or withdrawn.' })
  link!: 'confirmed' | 'pending';
}

/** The whole answer to an add, an edit or a withdrawal: the same for every child (§3.22). */
export class ChildSaved {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;
}

// ---- answers: clinic ----

export class ChildLinkRequest {
  @ApiProperty({ format: 'uuid' })
  requestId!: string;

  @ApiProperty()
  parentName!: string;

  @ApiProperty({ enum: [...RELATIONSHIPS, 'self'] })
  relationship!: Relationship | 'self';

  @ApiProperty()
  givenName!: string;

  @ApiProperty()
  familyName!: string;

  @ApiProperty({ type: String, nullable: true })
  nickname!: string | null;

  @ApiProperty({ format: 'date' })
  dateOfBirth!: string;

  @ApiProperty({ format: 'date-time' })
  sentAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'A waiting request is deleted after this moment (§16.27).' })
  answerBy!: string | null;

  @ApiProperty({ description: 'Waiting only: a child the clinic holds has this full name and birth date.' })
  possibleMatch!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Not approved only.' })
  answeredAt!: string | null;

  @ApiProperty({ enum: REFUSE_REASONS, nullable: true, description: 'Not approved only.' })
  reason!: RefuseReason | null;
}

export class ChildLinkRequests {
  @ApiProperty({ description: 'Requests waiting for an answer, whichever list was asked for.' })
  waiting!: number;

  @ApiProperty({ minimum: 1, description: 'For how many days a parent sees "Not approved": the clinic’s setting (CL-08).' })
  refusedShownDays!: number;

  @ApiProperty({ type: [ChildLinkRequest], description: 'Waiting: oldest first. Not approved: newest answer first. At most 200.' })
  requests!: ChildLinkRequest[];
}

export class WaitingCount {
  @ApiProperty({ description: 'For the menu.' })
  waiting!: number;
}

export class FoundRecord {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  givenName!: string;

  @ApiProperty()
  familyName!: string;

  @ApiProperty({ type: String, nullable: true })
  nickname!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  dateOfBirth!: string | null;
}

export class FoundRecords {
  @ApiProperty({ type: [FoundRecord], description: 'At most 20, by family name.' })
  records!: FoundRecord[];
}

export class RecordParent {
  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: [...RELATIONSHIPS, 'self'] })
  relationship!: Relationship | 'self';
}

export const END_REASONS = ['custody_change', ...REFUSE_REASONS] as const;

export class EarlierLink {
  @ApiProperty({ format: 'date-time' })
  endedAt!: string;

  @ApiProperty({ enum: END_REASONS })
  reason!: (typeof END_REASONS)[number];
}

export class ChildRecord extends FoundRecord {
  @ApiProperty({ type: [RecordParent], description: 'Guardians with a confirmed link.' })
  parents!: RecordParent[];

  @ApiProperty()
  sessionsDone!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  nextSession!: string | null;

  @ApiProperty({ type: [EarlierLink], description: 'Links of the asking parent to this child that were ended, newest first.' })
  earlierLinks!: EarlierLink[];

  @ApiProperty({ description: 'The asking parent is linked to this child now.' })
  alreadyLinked!: boolean;
}

export class ChildLinkRequestDetail extends ChildLinkRequest {
  @ApiProperty({ minimum: 1, description: 'Send it back with the answer.' })
  version!: number;

  @ApiProperty({ description: 'The email of the parent’s account.' })
  accountEmail!: string;

  @ApiProperty({ description: 'The parent proved the address with a code.' })
  emailChecked!: boolean;

  @ApiProperty({ type: [ChildRecord], description: 'Children the clinic holds with the same full name and birth date.' })
  matches!: ChildRecord[];
}

export class RequestAnswered {
  @ApiProperty({ format: 'uuid' })
  requestId!: string;
}

export class GuardianPhone {
  @ApiProperty({ type: String, nullable: true, description: 'Null = no number on the record.' })
  phone!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time', description: 'When the parent last changed this number themself in the portal (ADR 0055 Decision 5): check it another way first (§16.84, §16.90 K3).' })
  phoneChangedAt!: string | null;
}
