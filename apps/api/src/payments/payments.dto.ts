import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Equals, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { SEAT_STATES, SESSION_MODES, type SeatState, type SessionMode } from '../schedule/schedule.dto.js';
import { MAX_IMAGE_BASE64 } from './image.js';

// Request and answer shapes for the payment screenshot routes (SKILL.md §5.24-5.27, ADR 0046 Decision 3, ADR
// 0047; §11.6: every body, query and path parameter is a whitelisted DTO). The upload body has no field for an
// amount, a file name, a content type, a status, the uploader or the source: an unknown field is refused with
// 400 (cases 9 and 16). No answer here holds an image, a file name or a meeting link.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export const PAYMENT_METHODS = ['gcash', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Who added a proof: the family in the portal, or a coordinator or admin from a message or email. */
export const PROOF_SOURCES = ['portal', 'staff'] as const;
export type ProofSource = (typeof PROOF_SOURCES)[number];

export class SeatParams {
  @ApiProperty({ format: 'uuid', description: 'The seat (appointment participant).' })
  @IsString()
  @Matches(UUID)
  participantId!: string;
}

export class NoProofQuery {
  @ApiPropertyOptional({ maxLength: 80, description: 'Part of a child’s or a parent’s name. Empty = every seat.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  q?: string;
}

export class StaffProofDto {
  @ApiProperty({ enum: PAYMENT_METHODS, description: 'How the family paid. Online only (§5.23).' })
  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 40,
    description: 'Optional reference number read from the screenshot: letters, digits, spaces and dashes. Never logged (§5.27).',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @Matches(/^[A-Za-z0-9 -]{1,40}$/)
  referenceNo?: string | null;

  @ApiProperty({
    maxLength: MAX_IMAGE_BASE64,
    description: 'The screenshot as standard base64 (no data: prefix). PNG, JPEG or WebP by its first bytes, at most 5 MB decoded (§5.24).',
  })
  @IsString()
  @MaxLength(MAX_IMAGE_BASE64)
  image!: string;
}

export class ProofSeat {
  @ApiProperty({ format: 'uuid' })
  participantId!: string;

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

  @ApiProperty({ description: 'The child’s first (or preferred) name.' })
  childFirstName!: string;

  @ApiProperty()
  childFamilyName!: string;

  @ApiProperty({ description: 'The parent or guardian of this seat.' })
  parentName!: string;

  @ApiProperty({ description: 'True when the parent has a portal account.' })
  hasAccount!: boolean;

  @ApiProperty({ description: 'Proofs on this seat so far, every status and every uploader (§5.24, ADR 0047 Decision 3).' })
  proofsSent!: number;

  @ApiProperty({ description: 'How many of them were not accepted (rejected).' })
  notAccepted!: number;

  @ApiProperty({ description: 'How many of them the family removed before the clinic checked them (§5.29). They still count (§16.68).' })
  removedByFamily!: number;

  @ApiProperty({ description: 'How many more this seat can take (the database’s limit of 3 per seat, §5.24).' })
  moreAllowed!: number;
}

export class NoProofList {
  @ApiProperty({ description: 'Every seat waiting for a screenshot, whatever the search.' })
  total!: number;

  @ApiProperty({ type: [ProofSeat], description: 'Soonest session first; at most 100.' })
  seats!: ProofSeat[];
}

export class WaitingProof {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ enum: PROOF_SOURCES })
  source!: ProofSource;

  @ApiProperty({ format: 'date-time' })
  addedAt!: string;
}

/** The seat as the add form shows it, with where its payment stands. */
export class PaymentSeat extends ProofSeat {
  @ApiProperty({ enum: SEAT_STATES })
  state!: SeatState;

  @ApiProperty({ description: 'The session was cancelled.' })
  sessionCancelled!: boolean;

  @ApiPropertyOptional({ type: WaitingProof, nullable: true, description: 'The proof waiting for review, if any.' })
  waiting!: WaitingProof | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true, description: 'When a proof for this seat was approved.' })
  approvedAt!: string | null;

  @ApiProperty({ description: 'True when a screenshot can be added now.' })
  canAdd!: boolean;

  @ApiProperty({
    description:
      'True when an approval’s confirmation would reach the contact: linked, an address on file, and a session that has not started (§8.2, §8.25).',
  })
  willEmail!: boolean;

  @ApiProperty({ description: 'The contact’s link to the client is live. False: a screenshot can still be added, but not approved (§5.18).' })
  contactLinked!: boolean;
}

export class AddedProof {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ type: PaymentSeat, description: 'The seat after the upload: still waiting for payment (an upload never confirms it).' })
  seat!: PaymentSeat;
}

export class ParentAddedProof {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ format: 'uuid', description: 'The session of the seat, to read it again (GET /portal/appointments/{id}).' })
  appointmentId!: string;
}

/** The body of a parent's "Remove screenshot": no field (SKILL.md §11.6). Which screenshot is never the caller's to name. */
export class RemoveOwnProofDto {
  // Not a field of the API: see PortalCancelDto (booking.dto.ts).
  @Equals(undefined)
  readonly paymentId?: undefined;
}

export class ParentRemovedProof {
  @ApiProperty({ format: 'uuid', description: 'The session of the seat, to read it again (GET /portal/appointments/{id}).' })
  appointmentId!: string;
}

export class AddedBy {
  @ApiProperty({ enum: PROOF_SOURCES, description: '`staff`: added by a coordinator or admin from a message or email.' })
  source!: ProofSource;

  @ApiProperty({ description: 'The staff user’s display name, or the parent’s name for a portal upload.' })
  name!: string;

  @ApiProperty({ description: 'True when the signed-in user added it.' })
  you!: boolean;
}

export class ReviewProof extends ProofSeat {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ enum: PAYMENT_METHODS })
  method!: PaymentMethod;

  @ApiProperty({ format: 'date-time' })
  addedAt!: string;

  @ApiProperty({ type: AddedBy, description: 'Who added it (ADR 0047 Decision 4).' })
  addedBy!: AddedBy;

  @ApiProperty({ description: 'The contact’s link to the client is live. False: the proof can’t be approved, only rejected (§5.18).' })
  contactLinked!: boolean;
}

export class ReviewList {
  @ApiProperty({ type: [ReviewProof], description: 'Proofs waiting for review, soonest session first; at most 100.' })
  proofs!: ReviewProof[];
}

export const CLINIC_PROOF_STATES = ['checking', 'approved', 'not_accepted'] as const;
export type ClinicProofState = (typeof CLINIC_PROOF_STATES)[number];

export class ClinicProof {
  @ApiPropertyOptional({
    enum: CLINIC_PROOF_STATES,
    nullable: true,
    description:
      'Where the latest screenshot the clinic added for this seat stands; null when the clinic added none. Never its image, method or reference number (ADR 0047 Decision 2).',
  })
  status!: ClinicProofState | null;
}

// ---- review: one proof, approve and reject (SKILL.md §5.25, §5.26) ----

/** The reasons a reviewer picks from (the database's lfh.payment_reject_reason; wording NEEDS CLINIC APPROVAL). */
export const REJECT_REASONS = ['unclear', 'amount_mismatch', 'not_found', 'not_a_payment', 'other_booking'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export const PROOF_STATUSES = ['submitted', 'approved', 'rejected', 'withdrawn'] as const;
export type ProofStatus = (typeof PROOF_STATUSES)[number];

export class PaymentParams {
  @ApiProperty({ format: 'uuid', description: 'The payment proof.' })
  @IsString()
  @Matches(UUID)
  paymentId!: string;
}

export class RejectDto {
  @ApiProperty({ enum: REJECT_REASONS, description: 'Why the proof can’t be accepted, from the list (§5.25). No free text.' })
  @IsIn(REJECT_REASONS)
  reason!: RejectReason;
}

export class PaymentReview extends ReviewProof {
  @ApiProperty({ enum: PROOF_STATUSES, description: '`submitted` = waiting for review.' })
  status!: ProofStatus;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'The reference number sent with it, for the reviewer to find the payment. Never logged (§5.27).',
  })
  referenceNo!: string | null;

  @ApiPropertyOptional({ enum: REJECT_REASONS, nullable: true })
  rejectReason!: RejectReason | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  reviewedAt!: string | null;

  @ApiProperty({ description: 'True when the signed-in user approved or rejected it.' })
  reviewedByYou!: boolean;

  @ApiProperty({ description: 'Which of the seat’s proofs this is (1 = the first sent).' })
  number!: number;

  @ApiProperty({ description: 'False once the image was deleted (retention or erasure, §5.27).' })
  imageKept!: boolean;

  @ApiProperty({ enum: SEAT_STATES, description: 'The seat’s state now.' })
  state!: SeatState;

  @ApiProperty({ description: 'The session was cancelled.' })
  sessionCancelled!: boolean;

  @ApiProperty({
    description:
      'True when an approval’s confirmation would reach the contact: linked, an address on file, and a session that has not started (§8.2, §8.25).',
  })
  willEmail!: boolean;
}

export class NextProof {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty()
  childFirstName!: string;

  @ApiProperty({ format: 'date-time' })
  start!: string;
}

export class ReviewDecision {
  @ApiProperty({ type: PaymentReview, description: 'The proof and its seat after the decision.' })
  proof!: PaymentReview;

  @ApiProperty({ description: 'True when the seat’s confirmation email is queued and can reach the contact (approve only; §8.2, §8.25).' })
  confirmationQueued!: boolean;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'For an approved online seat: how many minutes before the session the Join button shows (a setting, §7.4). Null once the session has started.',
  })
  joinWindowMinutes!: number | null;

  @ApiPropertyOptional({ type: NextProof, nullable: true, description: 'The soonest other proof waiting for review.' })
  next!: NextProof | null;
}
