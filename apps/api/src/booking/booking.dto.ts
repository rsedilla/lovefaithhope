import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
  type ValidationOptions,
  registerDecorator,
} from 'class-validator';
import { PROOF_SOURCES, PROOF_STATUSES, type ProofSource, type ProofStatus, REJECT_REASONS, type RejectReason } from '../payments/payments.dto.js';
import { SEAT_STATES, SESSION_MODES, type SeatState, type SessionMode } from '../schedule/schedule.dto.js';
import { isCalendarDate, isInstant } from '../schedule/time.js';

// Request and answer shapes for the booking routes (SKILL.md §11.6: every body, query and path parameter is a
// whitelisted DTO). A body has no field for the therapist of a parent's booking, a room, a status, who booked,
// `override_rules` or a length: an unknown field is refused with 400 (permission case 9). No answer shape here
// has a field for a meeting link (§7.4, §7.8).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function check(name: string, test: (value: unknown) => boolean, options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) => {
    registerDecorator({
      name,
      target: target.constructor,
      propertyName: String(propertyName),
      options,
      validator: { validate: (value: unknown) => test(value) },
    });
  };
}

const IsCalendarDate = (): PropertyDecorator => check('isCalendarDate', isCalendarDate);
export const IsInstant = (): PropertyDecorator => check('isInstant', isInstant);
export const IsId = (): PropertyDecorator => check('isId', (v) => typeof v === 'string' && UUID.test(v));

export const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

// ---- parameters ----

export class ClientParams {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  clientId!: string;
}

export class TherapistClientParams {
  @ApiProperty({ description: '`me` for the signed-in therapist, or a therapist ID.' })
  @IsString()
  @Matches(/^(me|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i)
  therapistId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsId()
  clientId!: string;
}

export class GuardianParams {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  guardianId!: string;
}

/** In a body, so the typed words are in no address and no log (SKILL.md §10.8; ADR 0054). */
export class FamiliesSearchDto {
  @ApiPropertyOptional({ maxLength: 80, description: 'Part of a parent’s or a client’s name. Empty = the first families by name.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only this client’s families, the one with a portal account first.' })
  @IsOptional()
  @IsId()
  clientId?: string;
}

export class ServicesQuery {
  @ApiProperty({ format: 'uuid', description: 'The parent or guardian the booking is for; must have a confirmed link to the client.' })
  @IsId()
  guardianId!: string;
}

export class SlotsQuery {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  bookingTypeId!: string;

  @ApiProperty({ enum: SESSION_MODES })
  @IsIn(SESSION_MODES)
  mode!: SessionMode;

  @ApiProperty({ format: 'date', description: 'First day, clinic time.' })
  @IsCalendarDate()
  from!: string;

  @ApiProperty({ format: 'date', description: 'Last day, clinic time; at most 31 days after `from` (SKILL.md §6.14).' })
  @IsCalendarDate()
  to!: string;
}

export class DaysQuery {
  @ApiProperty({ format: 'date', description: 'First day, clinic time.' })
  @IsCalendarDate()
  from!: string;

  @ApiProperty({ format: 'date', description: 'Last day, clinic time; at most 31 days after `from` (SKILL.md §6.14).' })
  @IsCalendarDate()
  to!: string;
}

export class PortalSlotsQuery extends SlotsQuery {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  clientId!: string;
}

// ---- bodies ----

export const EXCEPTION_REASONS = ['existing_arrangement', 'clinical_exception', 'clinic_decision'] as const;
export type ExceptionReason = (typeof EXCEPTION_REASONS)[number];

export class ExceptionDto {
  @ApiProperty({ enum: EXCEPTION_REASONS, description: 'Why a rule is set aside (SKILL.md §5.17). A reason from the list; no free text.' })
  @IsIn(EXCEPTION_REASONS)
  reason!: ExceptionReason;
}

export class StaffBookDto {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  clientId!: string;

  @ApiProperty({ format: 'uuid', description: 'The parent or guardian the booking is for.' })
  @IsId()
  guardianId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsId()
  bookingTypeId!: string;

  @ApiProperty({ enum: SESSION_MODES })
  @IsIn(SESSION_MODES)
  mode!: SessionMode;

  @ApiProperty({ format: 'date-time', description: 'ISO 8601 with offset (§11.1). The length is the service’s.' })
  @IsInstant()
  start!: string;

  @ApiPropertyOptional({
    description:
      'True = the staff member read the online-session consent to the parent, who agreed (§5.19). Needed for an online booking with no consent on file at the current wording.',
  })
  @IsOptional()
  @IsBoolean()
  consentRecorded?: boolean;

  @ApiPropertyOptional({ type: ExceptionDto, description: 'Coordinator or admin only (§5.17). Never sets aside what §5.18 lists.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ExceptionDto)
  exception?: ExceptionDto;
}

export class MoveDto {
  @ApiProperty({ format: 'date-time', description: 'The new start, ISO 8601 with offset. The length stays.' })
  @IsInstant()
  start!: string;
}

export const STAFF_CANCEL_REASONS = ['parent_request', 'therapist_unavailable', 'other'] as const;
export type StaffCancelReason = (typeof STAFF_CANCEL_REASONS)[number];

export class StaffCancelDto {
  @ApiProperty({ enum: STAFF_CANCEL_REASONS })
  @IsIn(STAFF_CANCEL_REASONS)
  reason!: StaffCancelReason;
}

/**
 * The body of a parent's cancel: no field. The reason is always the parent's own request (SKILL.md §5.15), so
 * the global pipe refuses anything sent (§11.6; permission case 9).
 */
export class PortalCancelDto {
  // Not a field of the API (so not in OpenAPI): class-validator knows a class only by a rule on it, and the
  // pipe refuses a class it doesn't know (forbidUnknownValues). JSON can't send `undefined`, so a `reason` in
  // the body is refused like any other field.
  @Equals(undefined)
  readonly reason?: undefined;
}

/** The body of "Join on Zoom": no field, as for a cancel above (SKILL.md §11.6). */
export class PortalOpenZoomDto {
  @Equals(undefined)
  readonly appointmentId?: undefined;
}

export class PortalBookDto {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  clientId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsId()
  bookingTypeId!: string;

  @ApiProperty({ enum: SESSION_MODES })
  @IsIn(SESSION_MODES)
  mode!: SessionMode;

  @ApiProperty({ format: 'date-time', description: 'A start that `GET /portal/booking/slots` offered, ISO 8601 with offset.' })
  @IsInstant()
  start!: string;

  @ApiPropertyOptional({
    maxLength: 40,
    description: 'The consent wording version the parent agreed to on the screen (PRD FR-26). Needed for an online booking with no consent on file.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9A-Za-z._-]{1,40}$/)
  consentVersion?: string;
}

// ---- answers ----

export class ClientChoice {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  familyName!: string;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Age in whole months today; null when no birth date is on file.' })
  ageMonths!: number | null;
}

export class FamilyChoice {
  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'True when the parent has a portal account.' })
  hasAccount!: boolean;

  @ApiProperty({ description: 'A booking email can reach this contact: an account’s, or the one on file (ADR 0054). Never the address.' })
  hasEmail!: boolean;

  @ApiProperty({ type: [ClientChoice], description: 'Clients with a confirmed link to this parent.' })
  clients!: ClientChoice[];
}

export class FamilyChoices {
  @ApiProperty({ type: [FamilyChoice], description: 'At most 20, by name.' })
  families!: FamilyChoice[];
}

export class ConsentText {
  @ApiProperty({ description: 'The wording version in force.' })
  version!: string;

  @ApiProperty()
  text!: string;
}

export class StaffService {
  @ApiProperty({ format: 'uuid' })
  bookingTypeId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  online!: boolean;

  @ApiProperty()
  faceToFace!: boolean;

  @ApiProperty({ description: 'The seat waits for an approved payment proof (§5.23).' })
  needsPayment!: boolean;

  @ApiProperty({ description: 'False = the client doesn’t meet a rule for this service today; only an exception books it (§5.17).' })
  meetsRules!: boolean;

  @ApiProperty({ description: 'False while the clinic has not approved this service’s rule values (§5.12).' })
  rulesApproved!: boolean;

  @ApiProperty({ description: 'An online-session consent at the current wording is on file for this client and service.' })
  consentOnFile!: boolean;
}

export class StaffServices {
  @ApiProperty({ type: ClientChoice })
  client!: ClientChoice;

  @ApiProperty({ type: FamilyChoice })
  family!: FamilyChoice;

  @ApiProperty({ type: [StaffService] })
  services!: StaffService[];

  @ApiPropertyOptional({ type: ConsentText, nullable: true, description: 'Null = no approved wording is in force: online booking is closed (§5.20).' })
  consent!: ConsentText | null;

  @ApiProperty({ description: 'True for a coordinator or admin: may book an exception and record a consent.' })
  office!: boolean;
}

export class Slot {
  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;
}

export class Slots {
  @ApiProperty({ format: 'date' })
  today!: string;

  @ApiProperty({ type: [Slot], description: 'Free start times, soonest first (§5.13). Times only.' })
  slots!: Slot[];

  @ApiProperty({ description: 'False while the clinic has not approved this service’s rule values: the screen flags the times as samples.' })
  rulesApproved!: boolean;
}

export class StaffSeat {
  @ApiProperty({ format: 'uuid', description: 'The seat, as the payment proof routes name it.' })
  seatId!: string;

  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  firstName!: string | null;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;

  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  guardianName!: string | null;

  @ApiProperty()
  guardianHasAccount!: boolean;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'Whether this session’s emails reach the contact: false with no address, and false when the contact’s link to this client has ended (§8.25). Null for a therapist who no longer sees the contact or this seat’s client.',
  })
  guardianHasEmail!: boolean | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'The contact’s link to this seat’s client has ended, with or without an address on file; never why. Null for a therapist who no longer sees the contact or this seat’s client.',
  })
  guardianLinkEnded!: boolean | null;
}

export const APPOINTMENT_STATUSES = ['pending', 'tentative', 'confirmed', 'cancelled', 'completed'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const EXCEPTION_RULES = ['age', 'prerequisite', 'eligibility'] as const;
export type ExceptionRule = (typeof EXCEPTION_RULES)[number];

export class StaffAppointment {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty()
  service!: string;

  @ApiProperty({ enum: SESSION_MODES })
  mode!: SessionMode;

  @ApiPropertyOptional({ type: String, nullable: true })
  room!: string | null;

  @ApiProperty({ enum: APPOINTMENT_STATUSES })
  status!: AppointmentStatus;

  @ApiProperty({ format: 'uuid' })
  bookingTypeId!: string;

  @ApiProperty({ format: 'uuid', description: 'Whose calendar the session is in: the free times to move it to are this therapist’s.' })
  therapistId!: string;

  @ApiProperty({ description: 'False once the session is cancelled or completed.' })
  canChange!: boolean;

  @ApiProperty()
  rulesApproved!: boolean;

  @ApiProperty({ type: [StaffSeat] })
  seats!: StaffSeat[];

  @ApiProperty({
    enum: EXCEPTION_RULES,
    isArray: true,
    description: 'Rules this request set aside as an exception (§5.17); empty on a read or a replayed request.',
  })
  exceptions!: ExceptionRule[];
}

export class InviteCode {
  @ApiProperty({ description: 'Shown once; only its HMAC is stored (§3.19, §3.21).' })
  code!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

export class PortalService {
  @ApiProperty({ format: 'uuid' })
  bookingTypeId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  online!: boolean;

  @ApiProperty()
  faceToFace!: boolean;

  @ApiProperty()
  needsPayment!: boolean;

  @ApiProperty({ enum: ['pending', 'confirmed'], description: 'What a new booking starts as (§5.16, §5.23).' })
  starts!: 'pending' | 'confirmed';

  @ApiProperty()
  consentOnFile!: boolean;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Minutes of an online session; null when not offered online. A rule value from the database (§5.11).' })
  lengthOnlineMinutes!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Minutes of a face-to-face session; null when not offered face-to-face.' })
  lengthFaceToFaceMinutes!: number | null;

  @ApiProperty({ description: 'How soon a session may be booked, in minutes from now (the booking window, §5.13).' })
  leadMinutes!: number;

  @ApiProperty({ description: 'How far ahead a session may be booked, in minutes from now.' })
  aheadMinutes!: number;

  @ApiProperty({ description: 'Until how long before the session a parent may move or cancel it, in minutes (§5.15).' })
  noticeMinutes!: number;

  @ApiProperty({ description: 'True for the Initial Assessment (the first visit), for its description on the screen.' })
  initialAssessment!: boolean;

  @ApiProperty({ description: 'False while the clinic has not approved this service’s rule values: the screen flags them as samples.' })
  rulesApproved!: boolean;
}

export class PortalServices {
  @ApiProperty({ type: [PortalService], description: 'What this child may be booked into now (§5.12, §5.13).' })
  services!: PortalService[];

  @ApiPropertyOptional({ type: ConsentText, nullable: true })
  consent!: ConsentText | null;
}

export class PortalSeat {
  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  firstName!: string | null;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;
}

export class PortalAppointment {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty()
  service!: string;

  @ApiProperty({ enum: SESSION_MODES })
  mode!: SessionMode;

  @ApiProperty({ enum: APPOINTMENT_STATUSES })
  status!: AppointmentStatus;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description:
      'Online only: how many minutes before the start Join on Zoom opens (the setting of §7.4), so the screen can show the button. The API decides again on every tap. Null face-to-face.',
  })
  joinWindowMinutes!: number | null;

  @ApiProperty({ type: [PortalSeat], description: 'The family’s own seat only (§4.6).' })
  seats!: PortalSeat[];
}

export class PortalLatestProof {
  @ApiProperty({ enum: PROOF_SOURCES, description: 'portal = the family sent it here; staff = the clinic added one the family sent by message or email.' })
  from!: ProofSource;

  @ApiProperty({ enum: PROOF_STATUSES })
  status!: ProofStatus;
}

export class PortalSeatPayment {
  @ApiProperty({ description: 'The seat waits for an approved payment proof before it is confirmed (§5.23).' })
  needed!: boolean;

  @ApiProperty({ description: 'Screenshots on this seat, staff-added ones included (ADR 0047 Decision 6).' })
  proofs!: number;

  @ApiProperty({ description: 'How many more the seat can take (SKILL.md §5.24).' })
  moreAllowed!: number;

  @ApiPropertyOptional({ type: PortalLatestProof, nullable: true, description: 'The newest screenshot on the seat: who added it and where it stands. Never its image, method, reference number or uploader.' })
  latest!: PortalLatestProof | null;

  @ApiPropertyOptional({
    enum: REJECT_REASONS,
    nullable: true,
    description: 'Only when the newest screenshot is the family’s own portal upload and was not accepted (ADR 0047 Decision 5).',
  })
  rejectReason!: RejectReason | null;
}

export const EMAIL_KINDS = ['booked', 'confirmed', 'moved', 'cancelled'] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export class PortalSeatDetail extends PortalSeat {
  @ApiProperty({ format: 'uuid' })
  participantId!: string;

  @ApiProperty({ description: 'True when the signed-in parent is this seat’s guardian (only then payment and emails are shown).' })
  own!: boolean;

  @ApiPropertyOptional({ type: PortalSeatPayment, nullable: true, description: 'Null when the seat needs no payment and has none, or is not the parent’s own.' })
  payment!: PortalSeatPayment | null;

  @ApiProperty({
    enum: EMAIL_KINDS,
    isArray: true,
    description: 'The booking emails queued for this seat at the session’s current time (§8.2). Empty for a seat that is not the parent’s own.',
  })
  emailed!: EmailKind[];
}

export class PortalAppointmentDetail extends PortalAppointment {
  @ApiProperty({ format: 'uuid' })
  bookingTypeId!: string;

  @ApiProperty({ format: 'date-time', description: 'Until when a parent may move or cancel it here (§5.15).' })
  changeUntil!: string;

  @ApiProperty({ description: 'True while the parent may still move or cancel it here: a single-client session, before the cut-off, not cancelled or completed.' })
  canChange!: boolean;

  @ApiProperty({ description: 'The notice period for a move or cancel, in minutes (§5.15).' })
  noticeMinutes!: number;

  @ApiProperty({ description: 'The session’s length in minutes.' })
  lengthMinutes!: number;

  @ApiProperty({ description: 'How far ahead the service may be booked, in minutes from now (the window a move may use, §5.13).' })
  aheadMinutes!: number;

  @ApiProperty({ type: [PortalSeatDetail], description: 'The family’s own seat only (§4.6).' })
  declare seats: PortalSeatDetail[];

  @ApiProperty({ description: 'Made from an AAC screening request the family still sees (AR-80, AR-81).' })
  fromAacRequest!: boolean;
}

export class PortalAppointments {
  @ApiProperty({ type: [PortalAppointment], description: 'Upcoming sessions with a live seat of the family’s, soonest first; at most 50.' })
  appointments!: PortalAppointment[];
}
