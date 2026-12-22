import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOSE_REASONS,
  EMPTY_FORM,
  LANGUAGES,
  METHODS,
  PREFERRED,
  aacPayState,
  ageWords,
  bodyOf,
  checkForm,
  chipLabel,
  closeReasonLabel,
  fieldOfApi,
  languagesOf,
  linkCase,
  listOf,
  looksUnsure,
  officeAnswer,
  parentAnswer,
  preselectedMode,
  screeningIsNext,
  shortParent,
  summaryTitle,
  trackOf,
} from '../src/lib/aac.ts';
import { attemptKeys } from '../src/lib/parent-booking.ts';

// AAC screening requests (design/aac-requests/spec.md): every field error of §3.3 in the spec's order, the body the
// API gets, the card's track, the clinic's words, and the retry keys. The API checks every rule again.

const ID = '01a2873a-59c9-7a21-8079-9483c531cd55';
const good = { ...EMPTY_FORM, who: ID, methods: ['pointing', 'speech'], tool: 'no', mode: 'either', languages: ['en', 'fil'] };
const ids = (list) => list.map((e) => e.id);

describe('the choices (AR-17, AR-20, AR-21, AR-126)', () => {
  it('are the spec’s lists, in its order', () => {
    assert.deepEqual(
      METHODS.map((m) => m.label),
      ['Speaking', 'Sounds', 'Gestures or signs', 'Pointing', 'Pictures', 'A device or app', 'Writing', 'Another way'],
    );
    assert.deepEqual(
      LANGUAGES.map((l) => l.label),
      ['Filipino (Tagalog)', 'English', 'Hokkien', 'Bisaya', 'Bikol', 'Another language'],
    );
    assert.deepEqual(
      PREFERRED.map((p) => p.label),
      ['Online', 'Face-to-face', 'Either is fine'],
    );
    assert.equal(PREFERRED[1].small, 'At the clinic in Binondo');
    assert.deepEqual(
      CLOSE_REASONS.map((r) => r.id),
      ['family_asked', 'not_reached', 'duplicate', 'other'],
    );
  });
});

describe('checking the form on Send (AR-30 to AR-36)', () => {
  it('a complete form has no error', () => {
    assert.deepEqual(checkForm(good, 'Lia', false), []);
    assert.deepEqual(checkForm(good, 'Lia', true), []);
  });
  it('an empty form names every question, top to bottom, with the child’s name', () => {
    const list = checkForm(EMPTY_FORM, 'Lia', true);
    assert.deepEqual(ids(list), ['who', 'methods', 'tool', 'mode', 'languages']);
    assert.deepEqual(
      list.map((e) => e.text),
      [
        'Choose who the screening is for.',
        'Tick at least one way Lia communicates.',
        'Choose yes or no.',
        'Choose online, face-to-face or either.',
        'Tick at least one language.',
      ],
    );
    // From a card, the child is fixed: no "who" error.
    assert.deepEqual(ids(checkForm({ ...EMPTY_FORM, who: ID }, 'Lia', false)), ['methods', 'tool', 'mode', 'languages']);
  });
  it('too long: "Which one?" over 100 only with Yes, the note over 500, spaces at both ends not counted (AR-36)', () => {
    const long = 'a'.repeat(101);
    assert.deepEqual(ids(checkForm({ ...good, tool: 'yes', toolName: long }, 'Lia', false)), ['toolName']);
    assert.equal(checkForm({ ...good, tool: 'yes', toolName: long }, 'Lia', false)[0].text, 'This is too long. Use 100 letters or fewer.');
    assert.deepEqual(checkForm({ ...good, tool: 'no', toolName: long }, 'Lia', false), [], 'hidden after No: not checked, not sent');
    assert.deepEqual(checkForm({ ...good, tool: 'yes', toolName: ` ${'a'.repeat(100)} ` }, 'Lia', false), []);
    assert.equal(checkForm({ ...good, note: 'n'.repeat(501) }, 'Lia', false)[0].text, 'This is too long. Use 500 letters or fewer.');
    assert.deepEqual(checkForm({ ...good, note: `  ${'n'.repeat(500)}\n` }, 'Lia', false), []);
  });
  it('the summary title', () => {
    assert.equal(summaryTitle(1), 'Please check 1 thing');
    assert.equal(summaryTitle(3), 'Please check 3 things');
  });
});

describe('the body sent to the API (spec §3.2)', () => {
  it('in the lists’ order, trimmed, empty text as none, "Which one" only with Yes', () => {
    assert.deepEqual(bodyOf({ ...good, note: '  ' }, ID), {
      clientId: ID,
      communicationMethods: ['speech', 'pointing'],
      usesAacTool: false,
      aacToolName: null,
      preferredMode: 'either',
      homeLanguages: ['fil', 'en'],
      note: null,
    });
    assert.equal(bodyOf({ ...good, tool: 'yes', toolName: '  Picture board ' }, ID).aacToolName, 'Picture board');
    assert.equal(bodyOf({ ...good, tool: 'yes', toolName: '   ' }, ID).aacToolName, null);
    assert.equal(bodyOf({ ...good, tool: 'no', toolName: 'left over' }, ID).aacToolName, null);
    assert.equal(bodyOf({ ...good, note: ' Mornings are best. ' }, ID).note, 'Mornings are best.');
  });
  it('an API field error lands on its question', () => {
    assert.equal(fieldOfApi('homeLanguages'), 'languages');
    assert.equal(fieldOfApi('aacToolName'), 'toolName');
    assert.equal(fieldOfApi('clientId'), 'who');
    assert.equal(fieldOfApi('somethingElse'), null);
    assert.equal(fieldOfApi(undefined), null);
  });
});

describe('what the answers read as (AR-61, AR-121)', () => {
  it('labels in the list’s order; "und" (sent before the list had a choice) reads "not known"', () => {
    assert.equal(listOf(['pointing', 'sounds', 'gestures'], METHODS), 'Sounds, gestures or signs, pointing');
    assert.equal(languagesOf(['en', 'nan', 'fil']), 'Filipino (Tagalog), English, Hokkien');
    assert.equal(languagesOf(['und']), 'Not known');
  });
  it('the card’s track (AR-51)', () => {
    assert.deepEqual(
      trackOf('waiting', '3 Dec 2026').map((s) => s.state),
      ['done', 'now', 'later'],
    );
    assert.deepEqual(
      trackOf('booked', '3 Dec 2026').map((s) => s.state),
      ['done', 'done', 'now'],
    );
  });
  it('the date shows once: in the Next session box when the screening is next (AR-53, AR-54)', () => {
    const aac = { screening: { appointmentId: 'x' } };
    assert.equal(screeningIsNext(aac, 'x'), true);
    assert.equal(screeningIsNext(aac, 'y'), false);
    assert.equal(screeningIsNext({ screening: null }, 'x'), false);
  });
});

describe('the payment state on the card (AR-55 to AR-55e)', () => {
  const pay = (over = {}) => ({ needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'portal', status: 'submitted' }, amountMismatch: false, ...over });
  const of = (state, payment) => aacPayState({ state, payment });
  it('follows the appointment page: who sent the last one, its answer, and the limit of 3', () => {
    assert.equal(of('waiting_for_payment', pay({ proofs: 0, moreAllowed: 3, latest: null })), 'upload');
    assert.equal(of('waiting_for_payment', pay()), 'checking_own');
    assert.equal(of('waiting_for_payment', pay({ latest: { from: 'staff', status: 'submitted' } })), 'checking_clinic');
    assert.equal(of('waiting_for_payment', pay({ proofs: 3, moreAllowed: 0 })), 'checking_own', 'the third one is still being checked');
    assert.equal(of('waiting_for_payment', pay({ latest: { from: 'portal', status: 'rejected' } })), 'rejected_own');
    assert.equal(of('waiting_for_payment', pay({ latest: { from: 'portal', status: 'rejected' }, amountMismatch: true })), 'rejected_own');
    assert.equal(of('waiting_for_payment', pay({ latest: { from: 'staff', status: 'rejected' } })), 'rejected_clinic');
    assert.equal(of('waiting_for_payment', pay({ proofs: 3, moreAllowed: 0, latest: { from: 'portal', status: 'rejected' } })), 'limit');
    assert.equal(of('confirmed', pay({ latest: { from: 'portal', status: 'approved' } })), 'approved_own');
    assert.equal(of('confirmed', pay({ latest: { from: 'staff', status: 'approved' } })), 'approved_clinic');
    assert.equal(of('confirmed', null), 'none');
    assert.equal(of('waiting_for_payment', null), 'none', 'the seat of the child’s other parent: no ask to pay');
  });
});

describe('the clinic’s screens (§9)', () => {
  it('cases A, B and C of §9.1: C comes first', () => {
    assert.equal(linkCase({ childLinked: true, parentSees: true }), 'linked');
    assert.equal(linkCase({ childLinked: false, parentSees: true }), 'waiting');
    assert.equal(linkCase({ childLinked: false, parentSees: false }), 'gone');
  });
  it('the age words of a row (AR-104)', () => {
    assert.equal(ageWords({ ageGroup: 'child', ageYears: 6 }), 'child, age 6');
    assert.equal(ageWords({ ageGroup: 'child', ageYears: null }), 'child');
  });
  it('chips and reasons in the spec’s words', () => {
    assert.equal(chipLabel('new'), 'New');
    assert.equal(chipLabel('contacted'), 'Contacted');
    assert.equal(chipLabel('again'), 'Didn’t go ahead, book again');
    assert.equal(chipLabel('waiting_for_payment'), 'Waiting for payment');
    assert.equal(chipLabel('closed'), 'Closed');
    assert.equal(closeReasonLabel('not_reached'), 'We couldn’t reach the family');
    assert.equal(closeReasonLabel(null), '');
    assert.equal(shortParent('Ana Maria Halimbawa'), 'Ana H.');
  });
  it('the mode is preselected only when the family chose one, and only if it can be booked (AR-141, AR-153)', () => {
    assert.equal(preselectedMode('online', true, true), 'online');
    assert.equal(preselectedMode('online', false, true), null);
    assert.equal(preselectedMode('face_to_face', true, true), 'face_to_face');
    assert.equal(preselectedMode('either', true, true), null);
  });
});

describe('answers and retries (AR-42 to AR-46, AR-73, AR-150 to AR-152, AR-162, AR-163)', () => {
  it('maps the API’s codes', () => {
    assert.equal(parentAnswer(409, 'already_requested'), 'already');
    assert.equal(parentAnswer(409, 'request_not_possible'), 'not_found');
    assert.equal(parentAnswer(409, 'already_answered'), 'answered');
    assert.equal(parentAnswer(404, 'not_found'), 'not_found');
    assert.equal(parentAnswer(503, 'try_again'), 'unsure');
    assert.equal(parentAnswer(0, undefined), 'unsure');
    assert.equal(officeAnswer(409, 'request_withdrawn'), 'withdrawn');
    assert.equal(officeAnswer(409, 'request_withdrawn_link_ended'), 'withdrawn_link_ended', 'withdrawn when the link ended, not by the parent (ADR 0055 Decision 14)');
    assert.equal(officeAnswer(409, 'request_answered'), 'answered');
    assert.equal(officeAnswer(409, 'slot_taken'), 'slot_taken');
    assert.equal(officeAnswer(409, 'child_already_booked'), 'child_busy');
    assert.equal(officeAnswer(409, 'child_not_linked'), 'not_linked');
  });
  it('a reused key reads as "couldn’t tell" but the next press gets a new key', () => {
    assert.equal(parentAnswer(422, 'idempotency_key_reused'), 'reused');
    assert.equal(looksUnsure('reused'), true);
    assert.equal(looksUnsure('unsure'), true);
    assert.equal(looksUnsure('refused'), false);
    let n = 0;
    const keys = attemptKeys(() => `k${(n += 1)}`);
    const body = JSON.stringify(bodyOf(good, ID));
    const first = keys.keyFor(body);
    assert.equal(keys.keyFor(body), first, 'unchanged answers after an unclear reply: the same key (AR-43 never sends twice)');
    keys.settle();
    assert.notEqual(keys.keyFor(body), first, 'after a clear answer: a new key');
    assert.notEqual(keys.keyFor(JSON.stringify(bodyOf({ ...good, mode: 'online' }, ID))), first, 'after a change: a new key');
  });
});
