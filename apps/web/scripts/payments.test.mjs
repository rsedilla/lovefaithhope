import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { attemptKeys } from '../src/lib/parent-booking.ts';
import {
  REJECT_REASONS,
  addLabel,
  addedNext,
  addedNote,
  addingNote,
  approveRefusedWhy,
  approvingDoes,
  decisionBanner,
  endedAdd,
  endedReject,
  endedReview,
  limitText,
  reachOf,
  serverSize,
  nextText,
  ordinalText,
  pictureAlt,
  proofStatusText,
  addedByText,
  base64Of,
  byDay,
  checkPicture,
  otherKind,
  pictureType,
  referenceOk,
  parentReason,
  refusalOf,
  rejectedHeading,
  uploadSettles,
  afterUnsureUpload,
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
    // SU-80, SU-81: the ones the family removed themselves (ADR 0057).
    assert.equal(rowNote({ ...seat, removedByFamily: 1, moreAllowed: 2 }), '1 screenshot removed by the family. 2 more allowed.');
    assert.equal(rowNote({ ...seat, hasAccount: true, removedByFamily: 2, moreAllowed: 1 }), '2 screenshots removed by the family. 1 more allowed.');
    assert.equal(rowNote({ ...seat, notAccepted: 1, removedByFamily: 1, moreAllowed: 1 }), '1 not accepted, 1 removed by the family. 1 more allowed.');
    assert.equal(rowNote({ ...seat, removedByFamily: 0 }), 'No portal account');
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
    assert.equal(addedByText({ addedAt: at, addedBy: { source: 'staff', name: 'Coordinator Test C.', you: true } }), 'You, from a message or email, Wed 13 Jan, 9:12 AM');
    assert.equal(addedByText({ addedAt: at, addedBy: { source: 'staff', name: 'Coordinator Test C.', you: false } }), 'Coordinator Test C., from a message or email, Wed 13 Jan, 9:12 AM');
    assert.equal(addedByText({ addedAt: at, addedBy: { source: 'portal', name: 'Ana Halimbawa', you: false } }), 'Ana Halimbawa, in the portal, Wed 13 Jan, 9:12 AM');
    assert.equal(staffAddedLead({ addedBy: { source: 'staff', name: 'Coordinator Test C.', you: true } }), 'You added this screenshot yourself.');
    assert.equal(staffAddedLead({ addedBy: { source: 'staff', name: 'Coordinator Test C.', you: false } }), 'Coordinator Test C. added this screenshot.');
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
    assert.equal(refusalOf(409, 'something_new'), 'seat_not_open', 'a definite no, never “we couldn’t tell”');
    assert.equal(refusalOf(403, 'forbidden'), 'forbidden');
    assert.equal(refusalOf(0, undefined), 'network', 'no answer at all');
    assert.equal(refusalOf(500, undefined), 'network');
  });
  it('gives a busy server, a running request, a reused key and other 400s their own states (§11.5)', () => {
    assert.equal(refusalOf(503, 'try_again'), 'busy');
    assert.equal(refusalOf(409, 'request_in_progress'), 'in_progress');
    assert.equal(refusalOf(422, 'idempotency_key_reused'), 'reused');
    assert.equal(refusalOf(400, 'validation_failed', 'isEnum'), 'bad_request');
    assert.equal(refusalOf(400, 'idempotency_key_required'), 'bad_request');
  });
  it('keeps the key only while the answer is unknown or the server asks to wait', () => {
    for (const r of ['network', 'busy', 'in_progress', 'too_many_uploads']) assert.equal(uploadSettles(r), false, r);
    for (const r of ['ok', 'already_paid', 'session_cancelled', 'proof_waiting', 'proof_limit', 'seat_not_open', 'not_found', 'type', 'size', 'reused', 'bad_request']) {
      assert.equal(uploadSettles(r), true, r);
    }
  });
  it('the upload forms (parent and staff) key one attempt by picture choice, method and reference (§11.5)', () => {
    let n = 0;
    const keys = attemptKeys(() => `k${++n}`);
    const answers = (p, m, r) => JSON.stringify({ p, m, r });
    const first = keys.keyFor(answers('pick1', 'gcash', ''));
    assert.equal(keys.keyFor(answers('pick1', 'gcash', '')), first, 'a retry after a dropped send keeps the key');
    const changedRef = keys.keyFor(answers('pick1', 'gcash', 'SYN 1'));
    assert.notEqual(changedRef, first, 'a changed reference number is a new attempt');
    assert.notEqual(keys.keyFor(answers('pick1', 'bank_transfer', 'SYN 1')), changedRef, 'a changed method is a new attempt');
    assert.notEqual(keys.keyFor(answers('pick2', 'bank_transfer', 'SYN 1')), changedRef, 'another picture is a new attempt');
    const last = keys.keyFor(answers('pick2', 'bank_transfer', 'SYN 1'));
    if (uploadSettles('reused')) keys.settle();
    assert.notEqual(keys.keyFor(answers('pick2', 'bank_transfer', 'SYN 1')), last, 'after a 422 the next Add is a new attempt');
  });
  it('after an unsure 422 the seat read again decides what the staff form says (§13.10)', () => {
    const open = { canAdd: true, approvedAt: null, sessionCancelled: false, waiting: null, moreAllowed: 2 };
    assert.equal(afterUnsureUpload(null), 'unchecked', 'the seat could not be read again');
    assert.equal(afterUnsureUpload(open), 'open', 'open with nothing waiting: SU-68');
    assert.equal(afterUnsureUpload({ ...open, canAdd: false, waiting: { paymentId: 'p', source: 'staff', addedAt: 'x' } }), 'proof_waiting');
    assert.equal(afterUnsureUpload({ ...open, canAdd: false, approvedAt: '2027-01-01T10:00:00+08:00' }), 'already_paid');
    assert.equal(afterUnsureUpload({ ...open, canAdd: false, sessionCancelled: true }), 'session_cancelled');
    assert.equal(afterUnsureUpload({ ...open, canAdd: false, moreAllowed: 0 }), 'proof_limit');
    assert.equal(afterUnsureUpload({ ...open, canAdd: false }), 'seat_not_open');
  });
  it('the amount reason names no service (L1)', () => {
    const r = REJECT_REASONS.find((x) => x.id === 'amount_mismatch');
    assert.equal(r.why, 'The amount on the screenshot doesn’t match the fee for this session.');
    assert.equal(r.todo, 'Please message us so we can sort it out.');
  });
});

describe('the review step (design/payment-proof screens 15-21; SKILL.md §5.25; ADR 0047 Decision 5)', () => {
  const proof = {
    ...seat,
    paymentId: 'p1',
    method: 'gcash',
    addedAt: '2027-01-13T10:12:00+08:00',
    addedBy: { source: 'portal', name: 'Ana Halimbawa', you: false },
    status: 'approved',
    referenceNo: null,
    rejectReason: null,
    reviewedAt: '2027-01-13T11:00:00+08:00',
    reviewedByYou: true,
    number: 1,
    imageKept: true,
    state: 'confirmed',
    sessionCancelled: false,
    willEmail: true,
    contactLinked: true,
    hasAccount: true,
  };

  it('offers exactly the database’s reject reasons, each with what the parent sees', () => {
    assert.deepEqual(
      REJECT_REASONS.map((r) => r.id),
      ['unclear', 'amount_mismatch', 'not_found', 'not_a_payment', 'other_booking'],
    );
    for (const r of REJECT_REASONS) {
      assert.ok(r.label && r.why && r.todo, r.id);
    }
  });
  it('a parent who can still send reads why and what to do; at the limit only why (PP-26, PP-08b)', () => {
    assert.equal(
      parentReason('unclear', true),
      'The screenshot is blurry or cut off, so we can’t read the amount or reference number. Send a clear screenshot that shows the whole success screen.',
    );
    assert.equal(parentReason('unclear', false), 'The screenshot is blurry or cut off, so we can’t read the amount or reference number.');
    for (const r of REJECT_REASONS) assert.doesNotMatch(parentReason(r.id, false), /\b(Send|Upload|Check|Please)\b/, r.id);
    assert.equal(parentReason(null, true), null);
  });
  it('the heading asks for a new screenshot, except when the amount doesn’t match (PP-25)', () => {
    assert.equal(rejectedHeading('amount_mismatch'), 'Please message us about your payment');
    for (const id of ['unclear', 'not_found', 'not_a_payment', 'other_booking']) assert.equal(rejectedHeading(id), 'New screenshot needed', id);
  });

  it('after approving: the seat is confirmed, the family emailed, the Join window from the setting (online, with an account)', () => {
    const b = decisionBanner({ proof, confirmationQueued: true, joinWindowMinutes: 15, next: null });
    assert.equal(b.title, 'Approved. Mika’s seat is confirmed.');
    assert.equal(b.text, 'An email is on its way to Ana. The Join button shows in the portal 15 minutes before the session.');
    const noAccount = decisionBanner({ proof: { ...proof, hasAccount: false }, confirmationQueued: true, joinWindowMinutes: 15, next: null });
    assert.equal(noAccount.text, 'An email is on its way to Ana.');
    const f2f = decisionBanner({ proof: { ...proof, mode: 'face_to_face' }, confirmationQueued: true, joinWindowMinutes: null, next: null });
    assert.equal(f2f.text, 'An email is on its way to Ana.');
    // SU-88: no email goes out; said as it is, not as a fault, and it says what to do.
    const none = decisionBanner({ proof: { ...proof, hasAccount: false, willEmail: false }, confirmationQueued: false, joinWindowMinutes: 15, next: null });
    assert.deepEqual(none, { title: 'Approved. Mika’s seat is confirmed.', text: 'No email goes out for this one. Please tell the family yourself.' });
  });

  it('after rejecting: a staff-added proof tells staff to tell the family themselves; a portal one keeps the reason with the screenshot; never an email', () => {
    const rejected = { ...proof, status: 'rejected', rejectReason: 'unclear', state: 'waiting_for_payment', moreAllowed: 2 };
    const staff = decisionBanner({ proof: { ...rejected, addedBy: { source: 'staff', name: 'Coordinator Test', you: true } }, confirmationQueued: false, joinWindowMinutes: null, next: null });
    assert.equal(staff.title, 'Not accepted. Mika’s seat is still waiting for payment.');
    assert.equal(staff.text, 'No message went to Ana. Tell them yourself by Messenger or phone. This seat can take 2 more screenshots.');
    const portal = decisionBanner({ proof: { ...rejected, moreAllowed: 0 }, confirmationQueued: false, joinWindowMinutes: null, next: null });
    assert.equal(portal.text, 'No email went to Ana. The reason is kept with the screenshot. This seat can’t take more screenshots.');
    // SU-92: the link has ended, whoever added it: nobody is named, and no count.
    for (const source of ['staff', 'portal']) {
      const ended = decisionBanner({ proof: { ...rejected, contactLinked: false, willEmail: false, addedBy: { source, name: 'X', you: false } }, confirmationQueued: false, joinWindowMinutes: null, next: null });
      assert.deepEqual(ended, {
        title: 'Not accepted. Mika’s seat is still waiting for payment.',
        text: 'No message went to anyone. Decide who needs to know, then tell them yourself.',
      });
    }
  });

  it('after rejecting for a cancelled booking: no seat waits for payment, and no more screenshots are offered (SU-101)', () => {
    const rejected = { ...proof, status: 'rejected', rejectReason: 'unclear', state: 'cancelled', sessionCancelled: true, moreAllowed: 2 };
    const say = (p) => decisionBanner({ proof: p, confirmationQueued: false, joinWindowMinutes: null, next: null });
    const title = 'Not accepted. Mika’s booking was cancelled.';
    assert.deepEqual(say({ ...rejected, addedBy: { source: 'staff', name: 'Coordinator Test', you: true } }), {
      title,
      text: 'No message went to Ana. Tell them yourself by Messenger or phone.',
    });
    assert.deepEqual(say(rejected), { title, text: 'No email went to Ana. The reason is kept with the screenshot.' });
    // One seat cancelled in a session that goes on; and an ended link still names nobody.
    assert.equal(say({ ...rejected, sessionCancelled: false }).title, title);
    assert.deepEqual(say({ ...rejected, contactLinked: false }), { title, text: 'No message went to anyone. Decide who needs to know, then tell them yourself.' });
  });

  it('approving a session that has started says nothing of the Join button', () => {
    const begun = decisionBanner({ proof, confirmationQueued: false, joinWindowMinutes: null, next: null });
    assert.equal(begun.text, 'No email goes out for this one. Please tell the family yourself.');
  });

  it('names the next proof, the screenshot’s number, its status and its text alternative', () => {
    assert.equal(nextText({ paymentId: 'p2', childFirstName: 'Sofia', start: '2027-01-18T14:00:00+08:00' }), 'Next: Sofia, Mon 18 Jan, 2:00 PM');
    assert.equal(ordinalText({ number: 2, proofsSent: 3 }), 'Screenshot 2 of 3 for this seat');
    assert.equal(proofStatusText({ status: 'submitted', reviewedAt: null, rejectReason: null, sessionCancelled: false }), 'Pending, waiting for approval');
    assert.equal(proofStatusText({ status: 'rejected', reviewedAt: null, rejectReason: 'not_found', sessionCancelled: false }), 'Not accepted: payment not found in our account');
    assert.equal(pictureAlt({ addedBy: { source: 'portal', name: 'Ana Halimbawa', you: false } }), 'Payment screenshot sent by Ana Halimbawa');
    assert.equal(pictureAlt({ addedBy: { source: 'staff', name: 'Coordinator Test', you: true } }), 'Payment screenshot added by staff from a message or email');
  });

  it('says why an approval was refused (screen 21), with a plain fallback', () => {
    assert.match(approveRefusedWhy('consent_required', proof), /online-session consent/);
    assert.match(approveRefusedWhy('slot_taken', proof), /another session/);
    assert.equal(approveRefusedWhy('link_ended', proof), 'Ana’s link to Mika has ended.'); // SU-89
    assert.equal(approveRefusedWhy(undefined, proof), 'Something about the booking changed. Open the session to check it.');
  });
});

describe('will the family be emailed: SU-85 to SU-99, word for word', () => {
  const emailed = { childFirstName: 'Mika', parentName: 'Ana Reyes', willEmail: true, contactLinked: true };
  const none = { ...emailed, willEmail: false };
  const ended = { ...none, contactLinked: false };
  const TODO = 'Cancel the session in your calendar. If it should still happen, book it again with a contact who is linked to Mika.';

  it('three cases; an ended link counts whether or not an address is on file', () => {
    assert.deepEqual([emailed, none, ended, { ...emailed, contactLinked: false }].map(reachOf), ['emailed', 'no_email', 'ended', 'ended']);
  });
  it('the review page (SU-87, SU-85, SU-90)', () => {
    assert.equal(approvingDoes(emailed), 'Approving confirms Mika’s seat and emails Ana.');
    assert.equal(approvingDoes(none), 'Approving confirms Mika’s seat. No email goes out for this one. Please tell the family yourself.');
    assert.deepEqual(endedReview(ended), [
      `Ana’s link to Mika has ended, so this screenshot can’t be approved. ${TODO}`,
      'If this payment was made, the clinic decides what happens with it. The website does nothing about it by itself.',
    ]);
    assert.deepEqual(endedReject(ended), {
      lead: 'Ana isn’t told about this,',
      text: 'because Ana’s link to Mika has ended. Decide who needs to know, then tell them yourself.',
    });
  });
  it('the adding page (SU-28, SU-42, SU-44, SU-93 to SU-96)', () => {
    const step = 'The screenshot waits in To review. Approving it is a separate step, and only that confirms Mika’s seat';
    assert.equal(addingNote(emailed), `${step} and emails Ana.`);
    assert.equal(addingNote(none), `${step}. No email goes out when you approve it, so please tell the family yourself then.`);
    assert.equal(addingNote(ended), 'The screenshot waits in To review, but it can’t be approved.');
    assert.equal(addedNote(emailed), 'Mika’s seat is still waiting for payment. Nothing is confirmed yet, and Ana hasn’t been emailed.');
    for (const s of [none, ended]) assert.equal(addedNote(s), 'Mika’s seat is still waiting for payment. Nothing is confirmed yet, and no email was sent.');
    assert.equal(addedNext(emailed), 'Approving it confirms Mika’s seat and emails Ana.');
    assert.equal(addedNext(none), 'Approving it confirms Mika’s seat. No email goes out, so please tell the family yourself then.');
    const money = 'If a payment was made, the clinic decides what happens with it. The website does nothing about it by itself.';
    assert.deepEqual(endedAdd(ended, false), [
      'Ana’s link to Mika has ended, so a screenshot for this seat can’t be approved. You can still add one to keep it on record.',
      TODO,
      money,
    ]);
    assert.deepEqual(endedAdd(ended, true), ['Ana’s link to Mika has ended, so a screenshot for this seat can’t be approved.', TODO, money]);
  });
  it('3 screenshots already (SU-60, SU-98) and the picture errors (SU-51, SU-52, SU-52b, SU-99): an ended link names nobody to ask', () => {
    const most = 'That is the most one seat can take, whoever sent them, so no more can be added here.';
    assert.deepEqual(limitText(none), [`${most} Message or call Ana directly to sort out the payment.`]);
    assert.deepEqual(limitText(ended), [`${most} Ana’s link to Mika has ended, so this seat can’t be confirmed.`, TODO]);
    assert.equal(typeError('PDF', true), 'This file is a PDF. Choose a PNG, JPG or WebP picture.');
    assert.equal(typeError(null, true), typeError(null));
    assert.equal(sizeError('6.2', true), 'This picture is 6.2 MB. The limit is 5 MB. Crop it, or choose a smaller picture.');
    assert.equal(serverSize(true).text, 'The system couldn’t take the picture at this size. Crop it, or choose a smaller picture.');
    assert.equal(serverSize().text, 'The system couldn’t take the picture at this size. Crop it, or ask the family for a screenshot instead of a camera photo.');
  });
});
