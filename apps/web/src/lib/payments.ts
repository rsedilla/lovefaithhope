import type { components } from '@/api/schema';
import { clockOf, dateOf, shortDay, time12 } from './schedule.ts';

// Words and small decisions of the staff payment screenshot screens (design/staff-proof-upload/spec.md, ADR
// 0047). Pure functions: no browser APIs, no fetch, so they are unit-tested (scripts/payments.test.mjs). The
// database decides every rule (one waiting, 3 per seat, never confirms); these only check the picture early
// and put the API's answers into the spec's words. No file name is read or kept anywhere (§5.27).

type S = components['schemas'];
export type ProofSeat = S['ProofSeat'];
export type NoProofList = S['NoProofList'];
export type PaymentSeat = S['PaymentSeat'];
export type AddedProof = S['AddedProof'];
export type ReviewProof = S['ReviewProof'];
export type PaymentMethod = S['StaffProofDto']['method'];

/** 5 MB, as the API and the database refuse above it (SKILL.md §5.24). */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

export const METHODS: readonly { id: PaymentMethod; label: string }[] = [
  { id: 'gcash', label: 'GCash' },
  { id: 'bank_transfer', label: 'Bank transfer' },
];

export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp';
export type PictureCheck = { ok: true; type: PictureType } | { ok: false; problem: 'type'; kind: string | null } | { ok: false; problem: 'size'; mb: string };

const ascii = (b: Uint8Array, from: number, to: number): string => String.fromCharCode(...b.subarray(from, to));

/** The type from the first 12 bytes (spec §6.5); the server checks again. */
export function pictureType(head: Uint8Array): PictureType | null {
  if (head.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => head[i] === v)) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** A name for a file that isn't a usable picture, for SU-51; null when unknown. */
export function otherKind(head: Uint8Array): string | null {
  if (head.length >= 4 && ascii(head, 0, 4) === '%PDF') return 'PDF';
  if (head.length >= 4 && ascii(head, 0, 4) === 'GIF8') return 'GIF';
  if (head.length >= 12 && ascii(head, 4, 8) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(ascii(head, 8, 12))) return 'HEIC photo';
  return null;
}

/** Megabytes with one decimal: "6.2". */
export function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/** "640 KB", "2.4 MB" (SU-25: type and size, never the file name). */
export function sizeText(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${megabytes(bytes)} MB`;
}

export function typeWord(type: PictureType): string {
  return type === 'image/png' ? 'PNG' : type === 'image/jpeg' ? 'JPG' : 'WebP';
}

/** The browser's check before sending: type by first bytes, then size (spec §6.5). */
export function checkPicture(head: Uint8Array, size: number): PictureCheck {
  const type = pictureType(head);
  if (!type) return { ok: false, problem: 'type', kind: otherKind(head) };
  if (size > MAX_PICTURE_BYTES) return { ok: false, problem: 'size', mb: megabytes(size) };
  return { ok: true, type };
}

/** SU-51 field text. */
export function typeError(kind: string | null): string {
  return kind
    ? `This file is a ${kind}. Choose a PNG, JPG or WebP picture. If the family sent a ${kind}, ask them for a screenshot of the success screen.`
    : 'This file isn’t a picture we can use. Choose a PNG, JPG or WebP picture.';
}

/** SU-51 summary link. */
export function typeSummary(kind: string | null): string {
  return kind ? `The file is a ${kind}: choose a picture` : 'The file isn’t a picture: choose a PNG, JPG or WebP';
}

/** SU-52 field text. */
export function sizeError(mb: string): string {
  return `This picture is ${mb} MB. The limit is 5 MB. Crop it, or ask the family for a screenshot instead of a camera photo.`;
}

/** SU-55: letters, digits, spaces and dashes, up to 40, or empty. Same pattern as the API. */
export function referenceOk(value: string): boolean {
  const v = value.trim();
  return v === '' || /^[A-Za-z0-9 -]{1,40}$/.test(v);
}

/** The base64 part of a data URL (the API takes plain base64). */
export function base64Of(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma < 0 ? '' : dataUrl.slice(comma + 1);
}

/** "Thu 14 Jan, 10:00 AM" */
export function dayTime(at: string): string {
  return `${shortDay(dateOf(at))}, ${time12(clockOf(at))}`;
}

/** "Thu 14 Jan, 10:00 to 11:00 AM" (SU-21 When). */
export function whenTo(start: string, end: string): string {
  return `${shortDay(dateOf(start))}, ${time12(clockOf(start), Number(clockOf(start).slice(0, 2)) < 12 !== Number(clockOf(end).slice(0, 2)) < 12)} to ${time12(clockOf(end))}`;
}

export function childFull(s: Pick<ProofSeat, 'childFirstName' | 'childFamilyName'>): string {
  return `${s.childFirstName} ${s.childFamilyName}`.trim();
}

/** SU-05: the row's note. */
export function rowNote(s: Pick<ProofSeat, 'hasAccount' | 'notAccepted' | 'moreAllowed'>): string {
  if (s.notAccepted > 0) {
    const shots = s.notAccepted === 1 ? '1 screenshot' : `${s.notAccepted} screenshots`;
    return `${shots} not accepted. ${s.moreAllowed} more allowed.`;
  }
  return s.hasAccount ? 'Has a portal account' : 'No portal account';
}

/** SU-06: the row button's accessible name. */
export function addLabel(s: ProofSeat): string {
  return `Add payment screenshot for ${childFull(s)}, ${shortDay(dateOf(s.start))}, ${time12(clockOf(s.start))}`;
}

/** Rows grouped by day, soonest first, as the API sent them. */
export function byDay<T extends { start: string }>(rows: readonly T[]): { day: string; rows: T[] }[] {
  const out: { day: string; rows: T[] }[] = [];
  for (const r of rows) {
    const day = dateOf(r.start);
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

/** SU-70: "You, from a message or email, Thu 14 Jan, 9:12 AM", "{name}, …", "{parent}, in the portal, …". */
export function addedByText(p: Pick<ReviewProof, 'addedBy' | 'addedAt'>): string {
  const when = dayTime(p.addedAt);
  if (p.addedBy.source === 'portal') return `${p.addedBy.name}, in the portal, ${when}`;
  return `${p.addedBy.you ? 'You' : p.addedBy.name}, from a message or email, ${when}`;
}

/** SU-71's lead, only for a staff-added proof. */
export function staffAddedLead(p: Pick<ReviewProof, 'addedBy'>): string | null {
  if (p.addedBy.source !== 'staff') return null;
  return p.addedBy.you ? 'You added this screenshot yourself.' : `${p.addedBy.name} added this screenshot.`;
}

export type UploadRefusal =
  | 'already_paid'
  | 'session_cancelled'
  | 'proof_waiting'
  | 'proof_limit'
  | 'seat_not_open'
  | 'too_many_uploads'
  | 'not_found'
  | 'type'
  | 'size'
  | 'network';

/** Which spec error a failed upload is, from the HTTP status and the Problem code. */
export function refusalOf(status: number, code: string | undefined, fieldCode?: string): UploadRefusal {
  if (status === 409 && (code === 'already_paid' || code === 'session_cancelled' || code === 'proof_waiting' || code === 'proof_limit' || code === 'seat_not_open')) {
    return code;
  }
  if (status === 429) return 'too_many_uploads';
  if (status === 404) return 'not_found';
  if (status === 413) return 'size';
  if (status === 400 && fieldCode === 'too_large') return 'size';
  if (status === 400 && fieldCode === 'not_an_image') return 'type';
  return 'network';
}
