import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addLabel,
  addedByText,
  base64Of,
  byDay,
  checkPicture,
  otherKind,
  pictureType,
  referenceOk,
  refusalOf,
  rowNote,
  sizeError,
  sizeText,
  staffAddedLead,
  typeError,
  whenTo,
} from '../src/lib/payments.ts';

// Pure helpers of the staff payment screenshot screens (src/lib/payments.ts; design/staff-proof-upload/spec.md).
// Synthetic names and bytes only (SKILL.md §1.3).

const bytes = (...v) => new Uint8Array(v);
const text = (s) => new Uint8Array(Buffer.from(s, 'latin1'));
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13);
const JPG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1);
const WEBP = text('RIFF\x10\x00\x00\x00WEBP');

const seat = {
  participantId: 's1',
  appointmentId: 'a1',
  start: '2027-01-14T10:00:00+08:00',
  end: '2027-01-14T11:00:00+08:00',
  service: 'Initial Assessment',
  mode: 'online',
  childFirstName: 'Mika',
  childFamilyName: 'Halimbawa',
  parentName: 'Ana Halimbawa',
  hasAccount: false,
  proofsSent: 0,
  notAccepted: 0,
  moreAllowed: 3,
};

describe('the picture check before sending (spec §6.5)', () => {
  it('reads the type from the first bytes, never the file name', () => {
    assert.equal(pictureType(PNG), 'image/png');
    assert.equal(pictureType(JPG), 'image/jpeg');
    assert.equal(pictureType(WEBP), 'image/webp');
    assert.equal(pictureType(text('%PDF-1.7 synth')), null);
    assert.equal(pictureType(bytes()), null);
  });

  it('names a PDF, a GIF and a HEIC photo; anything else is unknown', () => {
    assert.equal(otherKind(text('%PDF-1.7')), 'PDF');
    assert.equal(otherKind(text('GIF89a')), 'GIF');
    assert.equal(otherKind(text('\0\0\0\x18ftypheic')), 'HEIC photo');
    assert.equal(otherKind(text('plain words')), null);
  });

  it('refuses a wrong type first, then a picture over 5 MB', () => {
    assert.deepEqual(checkPicture(PNG, 640 * 1024), { ok: true, type: 'image/png' });
    assert.deepEqual(checkPicture(PNG, 5 * 1024 * 1024), { ok: true, type: 'image/png' });
    assert.deepEqual(checkPicture(PNG, 5 * 1024 * 1024 + 1), { ok: false, problem: 'size', mb: '5.0' });
    assert.deepEqual(checkPicture(JPG, 6.5 * 1024 * 1024), { ok: false, problem: 'size', mb: '6.5' });
    assert.deepEqual(checkPicture(text('%PDF-1.7 synth'), 10), { ok: false, problem: 'type', kind: 'PDF' });
  });

  it('writes SU-51 and SU-52', () => {
    assert.equal(typeError('PDF'), 'This file is a PDF. Choose a PNG, JPG or WebP picture. If the family sent a PDF, ask them for a screenshot of the success screen.');
    assert.equal(typeError(null), 'This file isn’t a picture we can use. Choose a PNG, JPG or WebP picture.');
    assert.equal(sizeError('6.2'), 'This picture is 6.2 MB. The limit is 5 MB. Crop it, or ask the family for a screenshot instead of a camera photo.');
    assert.equal(sizeText(640 * 1024), '640 KB');
    assert.equal(sizeText(2.4 * 1024 * 1024), '2.4 MB');
    assert.equal(sizeText(10), '1 KB');
  });

  it('takes plain base64 out of a data URL', () => {
    assert.equal(base64Of('data:image/png;base64,iVBORw0KGgo='), 'iVBORw0KGgo=');
    assert.equal(base64Of('nothing'), '');
  });

  it('accepts a reference number of letters, digits, spaces and dashes up to 40, or none (SU-55)', () => {
    assert.equal(referenceOk(''), true);
    assert.equal(referenceOk('  '), true);
    assert.equal(referenceOk('0000 0000-ABC'), true);
    assert.equal(referenceOk('A'.repeat(40)), true);
    assert.equal(referenceOk('A'.repeat(41)), false);
    assert.equal(referenceOk('ref#12'), false);
    assert.equal(referenceOk('ñ123'), false);
  });
});

describe('the list and review words', () => {
  it('writes the row note (SU-05) and the row button’s name (SU-06)', () => {
    assert.equal(rowNote(seat), 'No portal account');
    assert.equal(rowNote({ ...seat, hasAccount: true }), 'Has a portal account');
    assert.equal(rowNote({ ...seat, notAccepted: 1, moreAllowed: 2 }), '1 screenshot not accepted. 2 more allowed.');
    assert.equal(rowNote({ ...seat, notAccepted: 2, moreAllowed: 1 }), '2 screenshots not accepted. 1 more allowed.');
    assert.equal(addLabel(seat), 'Add payment screenshot for Mika Halimbawa, Thu 14 Jan, 10:00 AM');
  });

  it('groups rows by day in the order the API sent them', () => {
    const a = { start: '2027-01-14T10:00:00+08:00' };
    const b = { start: '2027-01-14T14:00:00+08:00' };
    const c = { start: '2027-01-15T09:00:00+08:00' };
    assert.deepEqual(byDay([a, b, c]), [
      { day: '2027-01-14', rows: [a, b] },
      { day: '2027-01-15', rows: [c] },
    ]);
  });

  it('writes the session time span (SU-21)', () => {
    assert.equal(whenTo(seat.start, seat.end), 'Thu 14 Jan, 10:00 to 11:00 AM');
    assert.equal(whenTo('2027-01-14T11:30:00+08:00', '2027-01-14T12:30:00+08:00'), 'Thu 14 Jan, 11:30 AM to 12:30 PM');
  });

  it('says who added a proof (SU-70) and leads the bank-history note only for staff (SU-71)', () => {
    const at = '2027-01-13T09:12:00+08:00';
    assert.equal(addedByText({ addedAt: at, addedBy: { source: 'staff', name: 'Kim C.', you: true } }), 'You, from a message or email, Wed 13 Jan, 9:12 AM');
    assert.equal(addedByText({ addedAt: at, addedBy: { source: 'staff', name: 'Kim C.', you: false } }), 'Kim C., from a message or email, Wed 13 Jan, 9:12 AM');
    assert.equal(addedByText({ addedAt: at, addedBy: { source: 'portal', name: 'Ana Halimbawa', you: false } }), 'Ana Halimbawa, in the portal, Wed 13 Jan, 9:12 AM');
    assert.equal(staffAddedLead({ addedBy: { source: 'staff', name: 'Kim C.', you: true } }), 'You added this screenshot yourself.');
    assert.equal(staffAddedLead({ addedBy: { source: 'staff', name: 'Kim C.', you: false } }), 'Kim C. added this screenshot.');
    assert.equal(staffAddedLead({ addedBy: { source: 'portal', name: 'Ana', you: false } }), null);
  });
});

describe('a refused upload, in the spec’s terms (SU-56 to SU-62)', () => {
  it('maps the API’s answers', () => {
    for (const code of ['already_paid', 'session_cancelled', 'proof_waiting', 'proof_limit', 'seat_not_open']) {
      assert.equal(refusalOf(409, code), code);
    }
    assert.equal(refusalOf(429, 'too_many_uploads'), 'too_many_uploads');
    assert.equal(refusalOf(404, 'not_found'), 'not_found');
    assert.equal(refusalOf(413, 'payload_too_large'), 'size');
    assert.equal(refusalOf(400, 'validation_failed', 'too_large'), 'size');
    assert.equal(refusalOf(400, 'validation_failed', 'not_an_image'), 'type');
    assert.equal(refusalOf(503, 'try_again'), 'network');
    assert.equal(refusalOf(409, 'something_new'), 'network');
  });
});
