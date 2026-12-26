import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { SESSION_MODES, type SessionMode } from '../schedule/schedule.dto.js';

// Bodies and answers of /staff/booking-requests (SKILL.md §5.35; ADR 0056). Short names only: no family name in
// full, no phone, no email address, nothing about why the family books.

/** The body of Confirm and of Decline: only the version the page showed. Anything else is refused (§11.6). */
export class BookingAnswerDto {
  @ApiProperty({ description: 'The `version` the list or the page showed. Another value answers 409 `booking_changed`.' })
  @IsString()
  @Matches(/^[0-9]{1,9}$/)
  version!: string;
}

export class ShortName {
  @ApiProperty()
  firstName!: string;

  @ApiProperty({ description: 'First letter of the family name; empty when there is none.' })
  initial!: string;
}

export class BookingRequest {
  @ApiProperty({ format: 'uuid' })
  appointmentId!: string;

  @ApiProperty({ format: 'uuid' })
  seatId!: string;

  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty({ description: 'Send it back with the answer; it changes when the family moves the booking.' })
  version!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;

  @ApiProperty({ format: 'date-time' })
  end!: string;

  @ApiProperty()
  service!: string;

  @ApiProperty({ enum: SESSION_MODES })
  mode!: SessionMode;

  @ApiProperty({ type: ShortName })
  child!: ShortName;

  @ApiProperty({ type: ShortName })
  parent!: ShortName;

  @ApiProperty({ format: 'date-time' })
  bookedAt!: string;

  @ApiProperty({ description: 'The session’s end time has passed, by the server’s clock: it can only be recorded or cancelled.' })
  sessionEnded!: boolean;

  @ApiProperty({ description: 'False when a decline or a move would email nobody: no address, or the contact’s link to this client has ended.' })
  willEmail!: boolean;

  @ApiProperty({
    description:
      'The contact’s link to this client is live. False: the link has ended, so Confirm answers 409 `link_ended` (§5.18); the booking can only be declined.',
  })
  contactLinked!: boolean;

  @ApiProperty({ description: 'The contact is linked and has a portal account in use, so they can book another time in the portal themselves.' })
  contactCanBook!: boolean;
}

export class BookingRequests {
  @ApiProperty({ type: [BookingRequest], description: 'Soonest start first.' })
  requests!: BookingRequest[];
}

export class BookingRequestsCount {
  @ApiProperty({ description: 'For the menu.' })
  waiting!: number;
}

export class BookingAnswered {
  @ApiProperty({ description: 'Whether an email to the family is in the outbox and will go out: a confirmation given after the session has started does not.' })
  emailQueued!: boolean;
}

export class BookingDeclined extends BookingAnswered {
  @ApiProperty({ description: 'The contact’s link to the client has ended, so nobody is emailed. The page gives that reason, never “tell the family”.' })
  linkEnded!: boolean;
}
