import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aacCardLine,
  aacDoneLine,
  beforeAssessmentLine,
  nameOf,
  cardLine,
  chooseLine,
  correctionEffects,
  looksLikeEmail,
  peopleLines,
  readNumber,
  recordLine,
  saveAnswer,
  savedTitle,
  unpaidLine,
  whenRow,
} from '../src/lib/clients.ts';

// Clients and Session history (design/clients-history/spec.md §2, §5, §6, §8): the words, from the server's answer.

const base = {
  firstName: 'Paolo',
  initial: 'F',
  start: '2026-11-12T15:00:00+08:00',
  service: 'Initial Assessment',
  serviceCode: 'initial_assessment',
  state: 'attended',
  sessionNumber: null,
  programLength: null,
  effects: { stepDone: true, stepStays: false, services: ['Speech Therapy', 'Parent Coaching Program'], booked: [], requestIfMissed: null, requestIfAttended: false, newScreeningBooked: false },
};
const rec = (over = {}, effects = {}) => ({ ...base, ...over, effects: { ...base.effects, ...effects } });
const texts = (r, attended, office = true) => correctionEffects(r, attended, office).map((x) => x.text);
const KEPT = 'No email is sent. The change log keeps your name and the old record.';

describe('the card and the rows (spec §2)', () => {
  it('the small line: a number, else the service, else nothing yet', () => {
    assert.equal(cardLine({ service: 'Speech Therapy', sessionNumber: 12, programLength: 24 }), 'Session 12 of 24');
    assert.equal(cardLine({ service: 'AAC Screening', sessionNumber: null, programLength: null }), 'Last: AAC Screening');
    assert.equal(cardLine(null), 'No sessions yet');
  });
  it('Parent, Parents, Family, the client as their own contact, nobody', () => {
    const p = (name, relationship) => ({ name, relationship });
    assert.deepEqual(peopleLines([p('Joy A.', 'mother')]), ['Parent: Joy A.']);
    assert.deepEqual(peopleLines([p('Rina L.', 'mother'), p('Jun L.', 'legal_guardian')]), ['Parents: Rina L., Jun L.']);
    assert.deepEqual(peopleLines([p('Ana', 'mother'), p('Lola', 'grandparent')]), ['Parent: Ana', 'Family: Lola']);
    assert.deepEqual(peopleLines([p('Ben', 'self')]), ['Contact: the client']);
    assert.deepEqual(peopleLines([]), ['No parent linked']);
  });
  it('Today, this year without the year, another year with it', () => {
    assert.equal(whenRow('2027-01-13T09:00:00+08:00', '2027-01-13'), 'Today, 9:00 AM');
    assert.equal(whenRow('2027-01-12T16:00:00+08:00', '2027-01-13'), 'Tue 12 Jan, 4:00 PM');
    assert.equal(whenRow('2026-12-17T15:00:00+08:00', '2027-01-13'), 'Thu 17 Dec 2026, 3:00 PM');
  });
});

describe('fields', () => {
  it('CH-45: a whole number, 1 or higher, or empty', () => {
    assert.deepEqual(['', ' ', '7', ' 12 ', '999'].map(readNumber), [null, null, 7, 12, 999]);
    for (const bad of ['0', '-1', '1.5', 'seven', '1000', '1e2']) assert.equal(readNumber(bad), undefined, bad);
  });
  it('CH-72: a full email address', () => {
    for (const ok of ['a@example.com', ' ana.h@mail.example.ph ']) assert.ok(looksLikeEmail(ok), ok);
    for (const bad of ['', 'ana', 'ana@example', 'a b@example.com', 'a@@example.com']) assert.ok(!looksLikeEmail(bad), bad);
  });
});

describe('What this changes (spec §6, §8)', () => {
  const flags = (r, attended, office = true) => correctionEffects(r, attended, office).map((x) => x.flag);
  const aac = (over, effects) => rec({ service: 'AAC Screening', serviceCode: 'aac_screening', ...over }, { services: ['AAC Intervention'], ...effects });

  it('a program session, or the number only: this record and nothing else', () => {
    const program = rec({ service: 'Speech Therapy', serviceCode: 'speech_therapy', sessionNumber: 6, programLength: 24 }, { services: [] });
    for (const office of [true, false]) {
      assert.deepEqual(texts(program, false, office), ['Only this record changes.', KEPT]);
      assert.deepEqual(texts(rec(), true, office), ['Only this record changes.', KEPT]);
    }
    assert.deepEqual(flags(program, false), [null, null]);
  });

  const booked = [
    { start: '2027-01-14T15:00:00+08:00', service: 'Speech Therapy', state: 'confirmed' },
    { start: '2027-01-21T15:00:00+08:00', service: 'Speech Therapy', state: 'waiting_for_payment' },
    { start: '2027-01-28T15:00:00+08:00', service: 'Speech Therapy', state: 'waiting_for_clinic' },
  ];
  const STAY =
    'Booked sessions stay: Thu 14 Jan 2027, 3:00 PM (Speech Therapy), Thu 21 Jan 2027, 3:00 PM (Speech Therapy) and Thu 28 Jan 2027, 3:00 PM (Speech Therapy). Cancel them yourself if needed.';
  it('CH-51, CH-52: an assessment off, with booked sessions, one unpaid and one not confirmed yet', () => {
    assert.deepEqual(texts(rec({}, { booked }), false), [
      'Paolo’s Initial Assessment no longer counts as done.',
      'Speech Therapy and Parent Coaching Program can’t be booked until one is attended, unless you make an exception.',
      STAY,
      'Thu 21 Jan is still waiting for payment. It can’t be confirmed while this is missing. Cancel it, or book it again with an exception.',
      'Thu 28 Jan isn’t confirmed yet. It can’t be confirmed while this is missing. Cancel it, or book it again with an exception.',
      KEPT,
    ]);
    assert.deepEqual(flags(rec({}, { booked }), false), ['slp', 'slp', 'clinic', 'slp', 'slp', null]);
  });
  it('CH-82, CH-83, CH-86: the same for a therapist, who can’t make an exception', () => {
    assert.deepEqual(texts(rec({}, { booked }), false, false), [
      'Paolo’s Initial Assessment no longer counts as done.',
      'Speech Therapy and Parent Coaching Program can’t be booked until one is attended, unless the clinic office makes an exception.',
      STAY,
      'Sessions with other therapists are not listed here.',
      'Thu 21 Jan is still waiting for payment. It can’t be confirmed while this is missing. Cancel it, or ask the clinic office to book it again with an exception.',
      'Thu 28 Jan isn’t confirmed yet. It can’t be confirmed while this is missing. Cancel it, or ask the clinic office to book it again with an exception.',
      KEPT,
    ]);
    assert.deepEqual(flags(rec({}, { booked }), false, false), ['slp', 'slp', 'clinic', null, 'slp', 'slp', null]);
    assert.deepEqual(texts(rec({}, { booked: [] }), false, false), [
      'Paolo’s Initial Assessment no longer counts as done.',
      'Speech Therapy and Parent Coaching Program can’t be booked until one is attended, unless the clinic office makes an exception.',
      'Sessions with other therapists are not listed here.',
      KEPT,
    ]);
    assert.ok(!texts(rec({}, { booked: [] }), false).join().includes('other therapists'), 'the office sees them all');
  });
  it('CH-75: a step that still counts replaces the lines about booking', () => {
    for (const office of [true, false]) {
      const r = rec({}, { stepStays: true, booked });
      assert.deepEqual(texts(r, false, office), ['The Initial Assessment still counts as done for Paolo: another one was attended, or the clinic marked it as done.', KEPT]);
      assert.deepEqual(flags(r, false, office), ['slp', null]);
      const s = aac({}, { stepStays: true, booked, requestIfMissed: 'done' });
      assert.deepEqual(texts(s, false, office), [
        'The screening still counts as done for Paolo: another one was attended, or the clinic marked it as done.',
        'Paolo’s screening request stays in Done, with the other screening that was attended.',
        KEPT,
      ]);
      assert.deepEqual(flags(s, false, office), ['slp', 'clinic', null]);
    }
  });
  it('CH-53, CH-84: an assessment on', () => {
    const r = rec({ state: 'no_show' });
    assert.deepEqual(texts(r, true), ['The Initial Assessment counts as done for Paolo. You can then choose what Paolo’s family can book.', KEPT]);
    assert.deepEqual(texts(r, true, false), ['The Initial Assessment counts as done for Paolo. The clinic office can then choose what Paolo’s family can book.', KEPT]);
    assert.deepEqual(flags(r, true), ['slp', null]);
  });
  it('CH-54, CH-85: an AAC screening off, its request back to Waiting, a session booked', () => {
    const r = aac({}, { requestIfMissed: 'waiting', booked: [{ ...booked[1], service: 'AAC Intervention' }] });
    const lines = (who, then, others = []) => [
      'The screening no longer counts as done for Paolo.',
      `Paolo’s screening request goes back to Waiting in AAC screening, so ${who} can book a new time.`,
      'AAC Intervention can’t be booked until a screening is attended.',
      'Booked sessions stay: Thu 21 Jan 2027, 3:00 PM (AAC Intervention). Cancel them yourself if needed.',
      ...others,
      `Thu 21 Jan is still waiting for payment. It can’t be confirmed while this is missing. Cancel it, or ${then}.`,
      KEPT,
    ];
    assert.deepEqual(texts(r, false), lines('you', 'book it again with an exception'));
    assert.deepEqual(texts(r, false, false), lines('the clinic office', 'ask the clinic office to book it again with an exception', ['Sessions with other therapists are not listed here.']));
    assert.deepEqual(flags(r, false), ['slp', 'clinic', 'slp', 'clinic', 'slp', null]);
    assert.deepEqual(flags(r, false, false), ['slp', 'clinic', 'slp', 'clinic', null, 'slp', null]);
  });
  it('CH-76 to CH-78: where else the request goes; a closed one isn’t mentioned', () => {
    const line = (requestIfMissed) => correctionEffects(aac({}, { requestIfMissed }), false, true)[1];
    assert.deepEqual(line('done'), { text: 'Paolo’s screening request stays in Done, with the other screening that was attended.', flag: 'clinic' });
    assert.deepEqual(line('booked'), { text: 'Paolo’s screening request goes back to Booked, with the new screening already booked.', flag: 'clinic' });
    assert.deepEqual(line('ended'), {
      text: 'Paolo’s screening request leaves the AAC screening page, because there is a newer request or the parent’s data was erased.',
      flag: 'clinic',
    });
    assert.ok(!texts(aac(), false).join().includes('request'));
  });
  it('CH-55: an AAC screening on, with and without a request and a newer screening', () => {
    const on = aac({ state: 'no_show' }, { requestIfAttended: true, newScreeningBooked: true });
    for (const office of [true, false]) {
      assert.deepEqual(texts(on, true, office), [
        'The screening counts as done for Paolo.',
        'Paolo’s screening request moves to Done.',
        'A new screening already booked stays: cancel it if it isn’t needed.',
        'AAC Intervention can then be booked.',
        KEPT,
      ]);
      assert.deepEqual(flags(on, true, office), ['slp', 'clinic', 'clinic', 'slp', null]);
    }
    assert.deepEqual(texts(aac({ state: 'no_show' }), true), ['The screening counts as done for Paolo.', 'AAC Intervention can then be booked.', KEPT]);
  });
  it('CH-21 and CH-88: who chooses after the assessment', () => {
    assert.equal(beforeAssessmentLine('Noah', true), 'After the Initial Assessment is recorded as attended, choose here what Noah’s family can book.');
    assert.equal(beforeAssessmentLine('Noah', false), 'After the Initial Assessment is recorded as attended, the clinic office can choose what Noah’s family can book.');
  });
  it('a name without its initial has no stray full stop', () => {
    assert.deepEqual([nameOf({ firstName: 'Ben', initial: 'H' }), nameOf({ firstName: 'Ben', initial: '' })], ['Ben H.', 'Ben']);
  });
  it('CH-24, CH-48 and CH-87: who books the first AAC session', () => {
    assert.equal(aacCardLine(true), 'AAC Intervention can be booked. You book the first session.');
    assert.equal(aacCardLine(false), 'AAC Intervention can be booked. The clinic office books the first session.');
    assert.equal(aacDoneLine(['AAC Intervention'], true), 'The screening is done. AAC Intervention can now be booked, and you book the first session.');
    assert.equal(aacDoneLine([], false), 'The screening is done. AAC Intervention can now be booked. The clinic office books the first session.');
  });
  it('CH-32 and CH-65, CH-41 and CH-81: the office, then a therapist', () => {
    assert.equal(unpaidLine(true), 'Can’t be recorded until you approve the payment.');
    assert.equal(unpaidLine(false), 'Can’t be recorded until the clinic office approves the payment.');
    assert.equal(chooseLine('Paolo', true), 'You can then choose what Paolo’s family can book.');
    assert.equal(chooseLine('Paolo', false), 'The clinic office can then choose what Paolo’s family can book.');
  });
});

describe('after a save', () => {
  it('CH-46, CH-56: the titles and the line', () => {
    const now = rec({ state: 'no_show', sessionNumber: 5, programLength: 24 });
    assert.equal(savedTitle({ state: 'confirmed' }, now), 'Saved: Paolo didn’t attend');
    assert.equal(savedTitle({ state: 'attended' }, now), 'Changed: Paolo didn’t attend');
    assert.equal(savedTitle({ state: 'no_show' }, now), 'Changed: session 5');
    assert.equal(savedTitle({ state: 'no_show' }, { ...now, sessionNumber: null }), 'Changed: no session number', 'CH-79');
    assert.equal(recordLine(now), 'Thu 12 Nov 2026, 3:00 PM, session 5 of 24.');
    assert.equal(recordLine(rec()), 'Thu 12 Nov 2026, 3:00 PM.');
  });
  it('no answer, a server error or a proxy’s 4xx is "couldn’t tell"; a refusal never is', () => {
    for (const [status, code] of [[0], [502], [408], [503, 'try_again'], [409, 'request_in_progress']]) assert.equal(saveAnswer(status, code), 'unsure', `${status} ${code}`);
    assert.equal(saveAnswer(409, 'something_new'), 'refused');
  });
});
