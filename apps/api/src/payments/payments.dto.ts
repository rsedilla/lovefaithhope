import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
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
}

export class AddedProof {
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ type: PaymentSeat, description: 'The seat after the upload: still waiting for payment (an upload never confirms it).' })
  seat!: PaymentSeat;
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
