import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { IsId } from '../booking/booking.dto.js';
import { RELATIONSHIPS, type Relationship } from '../children/relationships.js';
import type { FamilyRelationship } from '../clients/clients.dto.js';
import { SESSION_MODES, type SessionMode } from '../schedule/schedule.dto.js';

// Request and answer shapes for a contact link's own page (ADR 0055; SKILL.md §3.24). Office only. Whitelisted DTOs
// (§11.6): a correction carries only the relationship and the check; an end only a reason from the fixed list. No
// free text anywhere: custody details are not written on the site (Decision 11).

const FAMILY_RELATIONSHIPS = [...RELATIONSHIPS, 'self'] as const;

/** The fixed reasons (`link_revoke_reason`). `custody_change` is shown with NEEDS CLINIC APPROVAL (§16.90 K4). */
export const END_REASONS = ['entered_in_error', 'guardian_request', 'custody_change', 'other'] as const;
export type EndReason = (typeof END_REASONS)[number];

export class LinkParams {
  @ApiProperty({ format: 'uuid' })
  @IsId()
  linkId!: string;
}

export class CorrectRelationshipDto {
  @ApiProperty({ enum: RELATIONSHIPS, description: 'Never `self`: an own-contact link is not corrected, only ended (Decision 12).' })
  @IsIn(RELATIONSHIPS)
  relationship!: Relationship;

  @ApiPropertyOptional({
    description: 'The office checked again who the contact is to the client (Decision 7). Needed, and recorded with who and when, for a contact with a portal account; without it 409 `check_required`.',
  })
  @IsOptional()
  @IsBoolean()
  identityChecked?: boolean;
}

export class EndLinkDto {
  @ApiProperty({ enum: END_REASONS, description: 'Why the link ends. No notes (Decision 11).' })
  @IsIn(END_REASONS)
  reason!: EndReason;
}

export class LinkSession {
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
}

export class LinkPage {
  @ApiProperty({ format: 'uuid' })
  linkId!: string;

  @ApiProperty({ format: 'uuid' })
  clientId!: string;

  @ApiProperty()
  clientFirstName!: string;

  @ApiProperty({ description: 'First letter of the client’s family name.' })
  clientInitial!: string;

  @ApiProperty({ format: 'uuid' })
  guardianId!: string;

  @ApiProperty()
  contactName!: string;

  @ApiProperty({ enum: FAMILY_RELATIONSHIPS })
  relationship!: FamilyRelationship;

  @ApiProperty({ description: 'The link has ended (`revoked`): shown as Ended, nothing can change.' })
  ended!: boolean;

  @ApiProperty()
  hasAccount!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  linkedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The staff member who confirmed the link.' })
  linkedBy!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time', description: 'The last identity check, for a contact with an account.' })
  identityCheckedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  identityCheckedBy!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time', description: 'When the contact last changed their own phone in the portal (Decision 5).' })
  phoneChangedAt!: string | null;

  @ApiProperty({ description: 'The client’s other confirmed contacts. 0: ending this link leaves the client with no contact (Decision 8).' })
  otherContacts!: number;

  @ApiProperty({ type: [LinkSession], description: 'Sessions still to come booked with this contact for this client. They stay booked if the link ends.' })
  bookedWith!: LinkSession[];

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  endedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  endedBy!: string | null;

  @ApiPropertyOptional({ enum: END_REASONS, nullable: true })
  endReason!: EndReason | null;
}
