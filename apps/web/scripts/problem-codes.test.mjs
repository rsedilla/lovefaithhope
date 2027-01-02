import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refusalOf as bookingRefusal } from '../src/lib/parent-booking.ts';
import { refusalOf as uploadRefusal } from '../src/lib/payments.ts';
import { officeAnswer, parentAnswer } from '../src/lib/children.ts';
import { officeAnswer as aacOffice, parentAnswer as aacParent } from '../src/lib/aac.ts';
import { saveAnswer } from '../src/lib/clients.ts';
import { familyAnswer } from '../src/lib/families.ts';
import { NOT_SENT, readAnswer } from '../src/lib/request-form.ts';
import { answerOf as bookingRequestAnswer } from '../src/lib/booking-requests.ts';

// Every Problem code the booking, move, cancel and proof-upload routes can answer with, against the web's mapping.
// A definite refusal (a 4xx with a code) means nothing was saved, so it must never end in the "we couldn't tell,
// the connection dropped" text (`failed` for booking, `network` for an upload; design/parent-booking/spec.md §9).
// The codes are read from the API's own source, so a new one fails here until someone decides what the screen says.

const api = (file) => readFileSync(new URL(`../../api/src/${file}`, import.meta.url), 'utf8');

/** `status code` pairs written as `new ProblemException(409, 'slot_taken', …)` or `problemBody(403, '…')`. */
function codesIn(file) {
  const text = api(file);
  const out = new Set();
  for (const m of text.matchAll(/(?:new ProblemException|problemBody)\(\s*(\d{3}),\s*'([a-z_]+)'/g)) out.add(`${m[1]} ${m[2]}`);
  // A call whose status or code is not a plain literal would be missed here: only problem.ts itself may do that.
  const calls = [...text.matchAll(/new ProblemException\(/g)].length;
  const read = [...text.matchAll(/new ProblemException\(\s*\d{3},\s*'[a-z_]+'/g)].length;
  assert.equal(read, calls, `${file}: a ProblemException this test can't read`);
  return out;
}

// What every route shares: the guard, the origin/JSON/body checks, the validation pipe and the framework's own.
const SHARED = {
  '400 validation_failed': 'not_open',
  '400 invalid_json': 'not_open',
  '400 bad_request': 'not_open',
  '403 forbidden': 'not_open',
  '403 origin_not_allowed': 'not_open',
  '404 not_found': 'not_found',
  '413 payload_too_large': 'not_open',
  '415 unsupported_media_type': 'not_open',
};
// 401 never reaches the mapping: the page leaves for the sign-in screen first (leaveIfSignedOut).
const SIGNED_OUT = ['401 unauthorized', '401 second_factor_required'];

const BOOKING = {
  ...SHARED,
  '400 idempotency_key_required': 'not_open',
  '403 exception_office_only': 'not_open',
  '404 not_on_calendar': 'not_found',
  '409 slot_taken': 'taken',
  '409 child_already_booked': 'child',
  '409 request_in_progress': 'in_progress',
  '422 idempotency_key_reused': 'reused',
  '409 consent_required': 'consent',
  '409 online_closed': 'online_closed',
  '409 too_late_to_change': 'too_late',
  '409 not_open_for_booking': 'not_open',
  '409 mode_not_allowed': 'not_open',
  '409 outside_booking_window': 'not_open',
  '409 outside_working_hours': 'not_open',
  '409 rule_not_met': 'not_open',
  '409 service_not_offered': 'not_open',
  '409 contact_clinic': 'not_open',
  '409 first_session_by_clinic': 'not_open',
  '409 payment_needed': 'not_open',
  '409 session_not_started': 'not_open', // recording a session only
  '409 session_recorded': 'not_open', // staff only: a parent hears appointment_closed
  '409 child_not_linked': 'not_open', // booking an AAC screening from its request only
  '409 appointment_full': 'not_open',
  '409 appointment_closed': 'not_open',
  '409 invite_not_possible': 'not_open', // the invite route only
  '409 invite_needs_email': 'not_open', // the invite route only; its own words on both pages (IE-08)
  '503 try_again': 'failed',
};
const UPLOAD = {
  '400 validation_failed': 'bad_request',
  '400 invalid_json': 'bad_request',
  '400 bad_request': 'bad_request',
  '403 forbidden': 'forbidden',
  '403 origin_not_allowed': 'forbidden',
  '404 not_found': 'not_found',
  '413 payload_too_large': 'size',
  '415 unsupported_media_type': 'bad_request',
  '409 already_paid': 'already_paid',
  '409 session_cancelled': 'session_cancelled',
  '409 proof_waiting': 'proof_waiting',
  '409 proof_limit': 'proof_limit',
  '409 seat_not_open': 'seat_not_open',
  '409 request_in_progress': 'in_progress',
  '422 idempotency_key_reused': 'reused',
  '429 too_many_uploads': 'too_many_uploads',
  '409 proof_not_waiting': 'seat_not_open', // the review routes only
  '409 seat_not_confirmed': 'seat_not_open', // the review routes only
  '409 link_ended': 'seat_not_open', // approve only: its own refused box (SU-89)
  '503 try_again': 'busy',
};

// "My children" (design/my-children/spec.md §3, §4) and the clinic's child link requests (child-links-spec §5). One
// service answers both sides, so each table names the codes of the other side as never sent to it.
const CHILDREN_SHARED = { '400 idempotency_key_required': 'refused', '409 request_in_progress': 'unsure', '422 idempotency_key_reused': 'reused', '503 try_again': 'unsure' };
const REFUSED = Object.fromEntries(Object.keys(SHARED).map((c) => [c, 'refused']));
const PARENT_CHILDREN = {
  ...REFUSED,
  ...CHILDREN_SHARED,
  '400 validation_failed': 'field',
  '404 not_found': 'not_found',
  '409 account_not_linked': 'not_linked',
  '409 already_on_list': 'listed',
  '409 already_answered': 'answered',
  '429 too_many_requests': 'limit',
};
const OFFICE_LINKS = {
  ...REFUSED,
  ...CHILDREN_SHARED,
  '403 forbidden': 'forbidden',
  '404 record_not_found': 'no_record',
  '409 request_changed': 'changed',
  '409 request_withdrawn': 'withdrawn',
  '409 request_answered': 'answered',
  '409 match_found': 'match',
  '409 check_required': 'check',
  '409 already_linked': 'linked_already',
};

// AAC screening requests (design/aac-requests/spec.md §3.4, §5, §9.3, §9.4). The clinic's Book goes through the
// booking service, so its codes come too; a refusal with no words of its own reads "This wasn't booked".
const AAC_SHARED = { '400 idempotency_key_required': 'refused', '409 request_in_progress': 'unsure', '422 idempotency_key_reused': 'reused', '503 try_again': 'unsure' };
const PARENT_AAC = {
  ...REFUSED,
  ...AAC_SHARED,
  '400 validation_failed': 'field',
  '404 not_found': 'not_found',
  '409 already_requested': 'already',
  '409 request_not_possible': 'not_found',
  '409 already_answered': 'answered',
};
const FROM_BOOKING = { not_found: 'not_found', in_progress: 'unsure', reused: 'reused', failed: 'unsure' };
const OFFICE_AAC = {
  ...Object.fromEntries(Object.entries(BOOKING).map(([k, v]) => [k, FROM_BOOKING[v] ?? 'refused'])),
  ...REFUSED,
  ...AAC_SHARED,
  '404 not_found': 'not_found',
  '409 request_withdrawn': 'withdrawn',
  '409 request_withdrawn_link_ended': 'withdrawn_link_ended',
  '409 request_answered': 'answered',
  '409 child_not_linked': 'not_linked',
  '409 slot_taken': 'slot_taken',
  '409 child_already_booked': 'child_busy',
  '409 consent_required': 'consent',
  '409 online_closed': 'online_closed',
};

// Recording a session and correcting it (design/clients-history/spec.md CH-45, CH-57 to CH-63).
const RECORD = {
  ...REFUSED,
  '400 validation_failed': 'number',
  '400 idempotency_key_required': 'refused',
  '403 forbidden': 'forbidden',
  '403 origin_not_allowed': 'forbidden',
  '404 not_found': 'changed', // the session, or the client's seat in it, is gone
  '409 session_changed': 'changed',
  '409 already_recorded': 'recorded',
  '409 nothing_changed': 'same',
  '409 session_not_started': 'too_early',
  '409 payment_needed': 'unpaid',
  '409 session_recorded': 'refused', // move and cancel only
  '409 request_in_progress': 'unsure',
  '422 idempotency_key_reused': 'refused',
  '409 step_not_done': 'refused', // choosing services only
  '409 has_account': 'refused', // the family's email only
  '503 try_again': 'unsure',
};

// Add a family and the corrections (design/add-family/spec.md §6, §8; ADR 0054).
const FAMILIES = {
  ...REFUSED,
  '400 validation_failed': 'field',
  '400 idempotency_key_required': 'refused',
  '403 forbidden': 'forbidden',
  '404 not_found': 'not_found',
  '409 check_required': 'check',
  '409 request_needed': 'needs_request',
  '409 already_linked': 'linked',
  '409 details_changed': 'changed',
  '409 nothing_changed': 'same',
  '409 has_account': 'account',
  '409 own_contact': 'own_contact',
  '409 request_in_progress': 'unsure',
  '422 idempotency_key_reused': 'refused',
  '503 try_again': 'unsure',
};

// The clinic's Booking requests (design/staff-dashboard/booking-requests/spec.md §3, §4; ADR 0056).
const BOOKING_REQUESTS = {
  ...REFUSED,
  '400 idempotency_key_required': 'refused',
  '404 not_found': 'gone',
  '409 booking_changed': 'moved',
  '409 appointment_closed': 'cancelled',
  '409 already_confirmed': 'already',
  '409 payment_needed': 'payment',
  '409 session_over': 'over',
  '409 link_ended': 'ended', // confirm only: the contact's link to the client ended; its own box says to decline it (BQ-76)
  '409 request_in_progress': 'working',
  '422 idempotency_key_reused': 'refused',
  '503 try_again': 'unsure',
};

const split = (pair) => [Number(pair.slice(0, 3)), pair.slice(4)];

describe('every Problem code of the booking and proof routes has a screen state', () => {
  const shared = [...codesIn('common/http.ts'), ...codesIn('auth/session.guard.ts')].filter((c) => !SIGNED_OUT.includes(c));

  it('the tables name every code in the API source', () => {
    for (const c of [...codesIn('booking/booking.service.ts'), ...shared]) assert.ok(c in BOOKING, `booking: no screen state decided for "${c}"`);
    for (const c of [...codesIn('payments/payments.service.ts'), ...shared]) assert.ok(c in UPLOAD, `upload: no screen state decided for "${c}"`);
  });
  it('book, move and cancel: each code reaches its state', () => {
    for (const [pair, state] of Object.entries(BOOKING)) assert.equal(bookingRefusal(...split(pair)), state, pair);
  });
  it('proof upload: each code reaches its state', () => {
    for (const [pair, state] of Object.entries(UPLOAD)) assert.equal(uploadRefusal(...split(pair)), state, pair);
  });
  it('my children and child link requests: every code of the service has a state on the side that gets it', () => {
    for (const c of codesIn('children/children.service.ts')) assert.ok(c in PARENT_CHILDREN || c in OFFICE_LINKS, `children: no screen state decided for "${c}"`);
    for (const c of shared) assert.ok(c in PARENT_CHILDREN && c in OFFICE_LINKS, `children: no screen state decided for "${c}"`);
    for (const [pair, state] of Object.entries(PARENT_CHILDREN)) assert.equal(parentAnswer(...split(pair)), state, `parent ${pair}`);
    for (const [pair, state] of Object.entries(OFFICE_LINKS)) assert.equal(officeAnswer(...split(pair)), state, `office ${pair}`);
  });
  it('AAC screening requests: every code of the service has a state on the side that gets it', () => {
    for (const c of [...codesIn('aac/aac.service.ts'), ...codesIn('booking/booking.service.ts')]) {
      assert.ok(c in PARENT_AAC || c in OFFICE_AAC, `aac: no screen state decided for "${c}"`);
    }
    for (const c of shared) assert.ok(c in PARENT_AAC && c in OFFICE_AAC, `aac: no screen state decided for "${c}"`);
    for (const [pair, state] of Object.entries(PARENT_AAC)) assert.equal(aacParent(...split(pair)), state, `parent ${pair}`);
    for (const [pair, state] of Object.entries(OFFICE_AAC)) assert.equal(aacOffice(...split(pair)), state, `office ${pair}`);
  });
  it('recording a session: every code of the clients service has a state', () => {
    for (const c of [...codesIn('clients/clients.service.ts'), ...shared]) assert.ok(c in RECORD, `clients: no screen state decided for "${c}"`);
    for (const [pair, state] of Object.entries(RECORD)) assert.equal(saveAnswer(...split(pair)), state, pair);
  });
  it('adding a family and correcting it: every code of the families service has a state', () => {
    const text = api('families/families.service.ts');
    const codes = [...text.matchAll(/\bconflict\('([a-z_]+)'/g)].map((m) => `409 ${m[1]}`);
    assert.equal(codes.length, [...text.matchAll(/\bconflict\(/g)].length, 'a conflict() this test can’t read');
    assert.ok(codes.length >= 6);
    // match_found never leaves the service: add() answers 200 with the matches instead.
    assert.match(text, /instanceof MatchesFound/);
    for (const c of [...codes, ...shared]) assert.ok(c in FAMILIES, `families: no screen state decided for "${c}"`);
    for (const [pair, state] of Object.entries(FAMILIES)) assert.equal(familyAnswer(...split(pair)), state, pair);
  });
  it('booking requests: every code of the service has a state', () => {
    for (const c of [...codesIn('booking-requests/booking-requests.service.ts'), ...shared]) {
      assert.ok(c in BOOKING_REQUESTS, `booking requests: no screen state decided for "${c}"`);
    }
    // The shared write helper and the payment refusal come from the booking service.
    assert.match(api('booking-requests/booking-requests.service.ts'), /idempotentWrite/);
    for (const [pair, state] of Object.entries(BOOKING_REQUESTS)) assert.equal(bookingRequestAnswer(...split(pair)), state, pair);
  });
  it('a definite refusal never falls through to the "couldn’t tell" text, not even a code the web doesn’t know', () => {
    const all = new Set([...Object.keys(BOOKING), ...Object.keys(UPLOAD), '400 something_new', '403 something_new', '409 something_new']);
    for (const pair of all) {
      const [status, code] = split(pair);
      if (status >= 500) continue;
      assert.notEqual(bookingRefusal(status, code), 'failed', `booking ${pair}`);
      assert.notEqual(uploadRefusal(status, code), 'network', `upload ${pair}`);
      if (code === 'request_in_progress') continue; // still being saved: the same key is tried again
      assert.notEqual(parentAnswer(status, code), 'unsure', `parent children ${pair}`);
      assert.notEqual(officeAnswer(status, code), 'unsure', `office links ${pair}`);
      assert.notEqual(aacParent(status, code), 'unsure', `parent aac ${pair}`);
      assert.notEqual(aacOffice(status, code), 'unsure', `office aac ${pair}`);
      assert.notEqual(familyAnswer(status, code), 'unsure', `families ${pair}`);
      assert.notEqual(bookingRequestAnswer(status, code), 'unsure', `booking requests ${pair}`);
    }
  });
  it('no answer, a server error, or a 4xx with no code (a proxy’s) stays unknown', () => {
    for (const status of [0, 408, 500, 502, 504]) {
      assert.equal(bookingRefusal(status, undefined), 'failed', String(status));
      assert.equal(uploadRefusal(status, undefined), 'network', String(status));
      assert.equal(parentAnswer(status, undefined), 'unsure', String(status));
      assert.equal(officeAnswer(status, undefined), 'unsure', String(status));
      assert.equal(aacParent(status, undefined), 'unsure', String(status));
      assert.equal(aacOffice(status, undefined), 'unsure', String(status));
      assert.equal(familyAnswer(status, undefined), 'unsure', String(status));
      assert.equal(bookingRequestAnswer(status, undefined), 'unsure', String(status));
    }
  });
});

describe('the public request form (design/emc-style/spec-option-b.md §3.2)', () => {
  // `request_in_progress` is the one answer of this route that doesn't say what became of the request.
  const known = () =>
    new Set([...codesIn('assessment-requests/assessment-requests.service.ts'), ...codesIn('assessment-requests/assessment-requests.controller.ts'), ...codesIn('common/http.ts'), '400 validation_failed']);

  it('every code of the route is listed as certain, except a first try that is still running', () => {
    for (const pair of known()) {
      const [status, code] = pair.split(' ');
      const answer = readAnswer(Number(status), { status: Number(status), code }, false);
      if (code === 'request_in_progress') assert.equal(answer, 'slow');
      else assert.ok(['fields', 'busy', 'general'].includes(answer), `${pair}: ${answer}`);
    }
  });

  it('an unplanned API error is never listed as certain', () => {
    assert.equal(NOT_SENT.includes('internal_error'), false);
  });
});
