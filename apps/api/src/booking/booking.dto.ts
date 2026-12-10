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
import { SEAT_STATES, SESSION_MODES, type SeatState, type SessionMode } from '../schedule/schedule.dto.js';
import { isCalendarDate, isInstant } from '../schedule/time.js';

// Request and answer shapes for the booking routes (SKILL.md §11.6: every body, query and path parameter is a
// whitelisted DTO). A body has no field for the therapist of a parent's booking, a room, a status, who booked,
// `override_rules` or a length: an unknown field is refused with 400 (permission case 9). No answer shape here
// has a field for a meeting link (§7.4, §7.8).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function check(name: string, test: (value: unknown) => boolean, options?: ValidationOptions): PropertyDecorator {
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
const IsInstant = (): PropertyDecorator => check('isInstant', isInstant);
const IsId = (): PropertyDecorator => check('isId', (v) => typeof v === 'string' && UUID.test(v));

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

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

export class FamiliesQuery {
  @ApiPropertyOptional({ maxLength: 80, description: 'Part of a parent’s or a client’s name. Empty = the first families by name.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  q?: string;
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

  @ApiProperty({ type: [PortalSeat], description: 'The family’s own seat only (§4.6).' })
  seats!: PortalSeat[];
}
