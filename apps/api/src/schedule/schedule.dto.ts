import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  type ValidationOptions,
  registerDecorator,
} from 'class-validator';
import { LINK_MAX, isCalendarDate, isClockTime, isInstant } from './time.js';

// Request and answer shapes for the schedule routes (SKILL.md §11.6: every body, query and path parameter is a
// whitelisted DTO, so an unknown field such as therapist_id, created_by_user_id or updated_by_user_id is
// refused). Field errors carry a code, never the value sent. No answer shape here has a field for a full link,
// except LinkToOpen, which only the two "open" routes return (§7.8).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const THERAPIST = /^(me|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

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
const IsClockTime = (): PropertyDecorator => check('isClockTime', isClockTime);
const IsInstant = (): PropertyDecorator => check('isInstant', isInstant);

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

// ---- path and query parameters ----

export class TherapistParams {
  @ApiProperty({ description: '`me` for the signed-in therapist, or a therapist ID.' })
  @IsString()
  @Matches(THERAPIST)
  therapistId!: string;
}

export class WeekdayParams extends TherapistParams {
  @ApiProperty({ minimum: 1, maximum: 7, description: 'ISO weekday: 1 = Monday, 7 = Sunday.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(7)
  isoWeekday!: number;
}

export class TimeOffParams extends TherapistParams {
  @ApiProperty({ format: 'uuid' })
  @IsString()
  @Matches(UUID)
  timeOffId!: string;
}

export class AppointmentParams {
  @ApiProperty({ format: 'uuid' })
  @IsString()
  @Matches(UUID)
  appointmentId!: string;
}

export const CALENDAR_VIEWS = ['day', 'week', 'month'] as const;

export class CalendarQuery {
  @ApiProperty({ enum: CALENDAR_VIEWS })
  @IsIn(CALENDAR_VIEWS)
  view!: (typeof CALENDAR_VIEWS)[number];

  @ApiProperty({ format: 'date', description: 'Any date inside the day, week or month wanted (clinic time).' })
  @IsCalendarDate()
  date!: string;
}

export class PeriodQuery {
  @ApiProperty({ format: 'date-time', description: 'ISO 8601 with offset (§11.1).' })
  @IsInstant()
  start!: string;

  @ApiProperty({ format: 'date-time', description: 'ISO 8601 with offset. After `start`.' })
  @IsInstant()
  end!: string;
}

// ---- weekly hours ----

export class HoursBlockDto {
  @ApiProperty({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', description: 'Clinic wall clock, HH:MM.' })
  @IsClockTime()
  start!: string;

  @ApiProperty({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', description: 'Clinic wall clock, HH:MM. After `start`.' })
  @IsClockTime()
  end!: string;

  @ApiProperty()
  @IsBoolean()
  online!: boolean;

  @ApiProperty()
  @IsBoolean()
  faceToFace!: boolean;
}

/** Most blocks one day can have. A limit of the form, not a booking rule. */
export const MAX_BLOCKS = 4;

export class ReplaceDayDto {
  @ApiProperty({ type: [HoursBlockDto], maxItems: MAX_BLOCKS, description: 'Empty = not working that day.' })
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKS)
  @ValidateNested({ each: true })
  @Type(() => HoursBlockDto)
  blocks!: HoursBlockDto[];

  @ApiProperty({ format: 'date', description: 'The first date the new hours apply. Today or later (clinic time).' })
  @IsCalendarDate()
  startingOn!: string;
}

export class TherapistRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  displayName!: string;
}

export class TherapistChoice extends TherapistRef {
  @ApiProperty({ description: 'True for the signed-in person’s own therapist row.' })
  mine!: boolean;
}

export class TherapistChoices {
  @ApiProperty({ type: [TherapistChoice], description: 'The therapists this account may open: one’s own, or all for the office.' })
  therapists!: TherapistChoice[];
}

export class HoursChange {
  @ApiProperty({ format: 'date' })
  startingOn!: string;

  @ApiProperty({ type: [HoursBlockDto] })
  blocks!: HoursBlockDto[];
}

export class DayHours {
  @ApiProperty({ minimum: 1, maximum: 7 })
  isoWeekday!: number;

  @ApiProperty({ type: [HoursBlockDto], description: 'The hours in force today. Empty = not working.' })
  blocks!: HoursBlockDto[];

  @ApiPropertyOptional({ type: HoursChange, nullable: true, description: 'A change already saved for a later date.' })
  next!: HoursChange | null;
}

export class WeeklyHours {
  @ApiProperty({ type: TherapistRef })
  therapist!: TherapistRef;

  @ApiProperty({ format: 'date', description: 'Today in clinic time.' })
  today!: string;

  @ApiProperty({ type: [DayHours], description: 'Seven entries, Monday first.' })
  days!: DayHours[];
}

// ---- time off ----

export const TIME_OFF_KINDS = ['leave', 'training', 'holiday', 'other'] as const;
export type TimeOffKind = (typeof TIME_OFF_KINDS)[number];

export class AddTimeOffDto {
  @ApiProperty({ format: 'date-time', description: 'ISO 8601 with offset (§11.1).' })
  @IsInstant()
  start!: string;

  @ApiProperty({ format: 'date-time', description: 'ISO 8601 with offset. After `start`, and not in the past.' })
  @IsInstant()
  end!: string;

  @ApiProperty({ enum: TIME_OFF_KINDS, description: 'A kind from the list; there is no free-text reason (DM 1.5).' })
  @IsIn(TIME_OFF_KINDS)
  kind!: TimeOffKind;
}

export class TimeOffItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty({ enum: TIME_OFF_KINDS })
  kind!: TimeOffKind;
}

export class TimeOffList {
  @ApiProperty({ type: TherapistRef })
  therapist!: TherapistRef;

  @ApiProperty({ type: [TimeOffItem], description: 'Time off that has not ended yet, soonest first.' })
  items!: TimeOffItem[];
}

export const SESSION_MODES = ['online', 'face_to_face'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

export class BookedSession {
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

  @ApiProperty({ type: [String], description: 'First names of the clients with a live seat.' })
  clients!: string[];
}

export class Conflicts {
  @ApiProperty({ type: [BookedSession], description: 'Booked sessions the period covers (SKILL.md §6.13).' })
  conflicts!: BookedSession[];
}

export class TimeOffAdded extends TimeOffItem {
  @ApiProperty({
    type: [BookedSession],
    description: 'Sessions already booked in this time. Time off never moves or cancels them (SKILL.md §6.13).',
  })
  conflicts!: BookedSession[];
}

// ---- Zoom links ----

export class LinkDto {
  @ApiProperty({ maxLength: LINK_MAX, description: 'The whole link. Starts with https:// (SKILL.md §7.2).' })
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  url!: string;
}

export class LinkInfo {
  @ApiProperty({ description: 'False when no link is saved.' })
  set!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The site name only, e.g. zoom.us. Never the link.' })
  host!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  savedAt!: string | null;

  @ApiProperty({ description: 'False when the host is not zoom.us: the screen warns, the link is still saved (§16.16).' })
  zoomHost!: boolean;
}

export class TherapistLink extends LinkInfo {
  @ApiProperty({ type: TherapistRef })
  therapist!: TherapistRef;
}

export const LINK_SOURCES = ['own', 'usual', 'none'] as const;
export const APPOINTMENT_STATUSES = ['pending', 'tentative', 'confirmed', 'cancelled', 'completed'] as const;

export class AppointmentLink extends LinkInfo {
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

  @ApiProperty({ enum: APPOINTMENT_STATUSES })
  status!: (typeof APPOINTMENT_STATUSES)[number];

  @ApiProperty({ type: [String] })
  clients!: string[];

  @ApiProperty({ enum: LINK_SOURCES, description: '`own`: this session has its own link. `usual`: the therapist’s link.' })
  source!: (typeof LINK_SOURCES)[number];

  @ApiProperty({ description: 'Whether a link for this one session can be saved now (online, not over, not cancelled).' })
  canChange!: boolean;
}

export class LinkToOpen {
  @ApiProperty({ description: 'The link, to open at once. Never store, log or show it (SKILL.md §7.8).' })
  url!: string;
}

// ---- calendar ----

export const SEAT_STATES = [
  'confirmed',
  'waiting_for_payment',
  'waiting_for_clinic',
  'waitlisted',
  'cancelled',
  'attended',
  'no_show',
] as const;
export type SeatState = (typeof SEAT_STATES)[number];

export class CalendarSeat {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The seat (appointment participant) ID, sent to the office only (coordinator, admin), which uses it to add a payment screenshot (ADR 0047). A therapist never gets it (SKILL.md §4.4).',
  })
  id?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The client, for their page and their record; null when not visible to the reader.',
  })
  clientId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'First name, or null when the client is not visible to the reader.' })
  firstName!: string | null;

  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'The contact’s link to this seat’s client has ended, so a seat not confirmed yet can’t be confirmed with them (§5.18); never why. Another linked parent may still join a confirmed seat (§7.4). Null for a therapist who no longer sees the contact or the client.',
  })
  linkEnded!: boolean | null;
}

export class CalendarAppointment {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty()
  service!: string;

  @ApiProperty({ description: 'The booking type’s fixed code, like `aac_screening`. The name can be edited; the code can’t.' })
  serviceCode!: string;

  @ApiProperty({ enum: SESSION_MODES })
  mode!: SessionMode;

  @ApiPropertyOptional({ type: String, nullable: true })
  room!: string | null;

  @ApiProperty({ enum: APPOINTMENT_STATUSES })
  status!: (typeof APPOINTMENT_STATUSES)[number];

  @ApiProperty({ type: [CalendarSeat], description: 'Confirmed seats (confirmed, attended, no-show).' })
  confirmedSeats!: CalendarSeat[];

  @ApiProperty({ type: [CalendarSeat], description: 'Seats not confirmed yet: waiting for payment or for the clinic.' })
  unconfirmedSeats!: CalendarSeat[];

  @ApiProperty({ type: [CalendarSeat], description: 'Waitlisted or cancelled: not seats in this session.' })
  otherSeats!: CalendarSeat[];

  @ApiProperty({ description: 'True when this session has its own Zoom link. The link itself is never listed.' })
  ownLink!: boolean;
}

export const BLOCK_KINDS = ['time_off', 'clinic_closed'] as const;

export class CalendarBlock {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: BLOCK_KINDS })
  kind!: (typeof BLOCK_KINDS)[number];

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiPropertyOptional({ enum: TIME_OFF_KINDS, nullable: true })
  timeOffKind!: TimeOffKind | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The clinic’s own label for a closure.' })
  label!: string | null;
}

export class Calendar {
  @ApiProperty({ type: TherapistRef })
  therapist!: TherapistRef;

  @ApiProperty({ enum: CALENDAR_VIEWS })
  view!: (typeof CALENDAR_VIEWS)[number];

  @ApiProperty({ format: 'date', description: 'First date covered.' })
  from!: string;

  @ApiProperty({ format: 'date', description: 'Last date covered.' })
  to!: string;

  @ApiProperty({ format: 'date', description: 'Today in clinic time.' })
  today!: string;

  @ApiProperty({ format: 'date-time' })
  now!: string;

  @ApiProperty({ type: [CalendarAppointment] })
  appointments!: CalendarAppointment[];

  @ApiProperty({ type: [CalendarBlock], description: 'Times families can’t book: time off and clinic closures.' })
  blocked!: CalendarBlock[];
}
