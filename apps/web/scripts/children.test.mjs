import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_FORM,
  againAt,
  answerSoon,
  birthDate,
  checkForm,
  checkText,
  childBody,
  dayMonthYear,
  errorsFromApi,
  formFrom,
  officeAnswer,
  parentAnswer,
  relationshipWord,
  sameText,
  settlesAnswer,
  shortChild,
  shortName,
  shownName,
  summaryTitle,
  under18,
} from '../src/lib/children.ts';
import { attemptKeys } from '../src/lib/parent-booking.ts';
import { manilaToday } from '../src/lib/schedule.ts';

// "My children" and the clinic's child link requests: every field error of design/my-children/spec.md §3, the date
// rules, the retry keys, and the words of design/staff-dashboard/child-links-spec.md. The API checks again.

const TODAY = '2026-12-17';
const good = { given: 'Maria Lia', family: 'Halimbawa', nickname: 'Lia', day: '14', month: '2', year: '2024', relationship: 'mother' };
const form = (o = {}) => ({ ...good, ...o });
const check = (o, edit = false, today = TODAY) => checkForm(form(o), edit, today);
const only = (o, id, focus, marked, edit = false, today = TODAY) => {
  const list = check(o, edit, today);
  assert.deepEqual(list.map((e) => e.id), [id], JSON.stringify(o));
  assert.equal(list[0].focus, focus);
  assert.deepEqual([...list[0].marked], marked);
  return list[0].text;
};

describe('the form (MC-40 to MC-50)', () => {
  it('a good form has no error, also without a nickname, with spaces around, hyphens and apostrophes', () => {
    assert.deepEqual(check({}), []);
    assert.deepEqual(check({ nickname: '', given: '  Jose-Maria ', family: "D'Ñejo", day: ' 3 ', year: ' 2021 ' }), []);
  });
  it('an empty form lists the four things in order, and the whole date is marked', () => {
    const list = checkForm(EMPTY_FORM, false, TODAY);
    assert.deepEqual(list.map((e) => e.id), ['MC-41', 'MC-42', 'MC-44', 'MC-50']);
    assert.deepEqual(list.map((e) => e.text), [
      'Type the child’s given name.',
      'Type the child’s family name.',
      'Enter the child’s birth date.',
      'Choose how you are related to the child.',
    ]);
    assert.deepEqual(list.map((e) => e.focus), ['given', 'family', 'day', 'relationship']);
    assert.deepEqual([...list[2].marked], ['day', 'month', 'year']);
    assert.equal(summaryTitle(4), 'Please check 4 things');
    assert.equal(summaryTitle(1), 'Please check 1 thing');
  });
  it('spaces only is empty; 80 characters fit, 81 do not, counted as a reader counts them', () => {
    only({ given: '   ' }, 'MC-41', 'given', ['given']);
    assert.deepEqual(check({ given: 'a'.repeat(80), family: '😀'.repeat(80) }), []);
    for (const f of ['given', 'family', 'nickname']) assert.equal(only({ [f]: 'a'.repeat(81) }, 'MC-43', f, [f]), 'This is too long. Use 80 letters or fewer.');
  });
  it('a missing part: only that box, and the focus goes to the first one missing', () => {
    assert.equal(only({ day: '' }, 'MC-45', 'day', ['day']), 'Add the day of the birth date.');
    assert.equal(only({ month: '' }, 'MC-45', 'month', ['month']), 'Add the month of the birth date.');
    assert.equal(only({ year: '' }, 'MC-45', 'year', ['year']), 'Add the year of the birth date.');
    assert.equal(only({ month: '', year: ' ' }, 'MC-45', 'month', ['month', 'year']), 'Add the month and the year of the birth date.');
  });
  it('the year needs 4 numbers, from 1900', () => {
    for (const year of ['24', '20244', 'abcd', '2o24', '1899', '0000']) assert.equal(only({ year }, 'MC-46', 'year', ['year']), 'Type the year with 4 numbers, like 2021.');
    only({ year: '1900' }, 'MC-49', 'year', ['year']);
  });
  it('only real dates, leap years included', () => {
    assert.equal(only({ day: '30' }, 'MC-47', 'day', ['day']), '30 February 2024 isn’t on the calendar. Check the day, month and year.');
    only({ day: '29', year: '2023' }, 'MC-47', 'day', ['day']);
    for (const day of ['0', '32', '1a', '-1', '1.5']) only({ day }, 'MC-47', 'day', ['day']);
    only({ day: '31', month: '4' }, 'MC-47', 'day', ['day']);
    assert.deepEqual(check({ day: '29' }), []);
    assert.deepEqual(check({ day: '31', month: '5' }), []);
  });
  it('not after today; today itself is fine', () => {
    assert.equal(only({ day: '18', month: '12', year: '2026' }, 'MC-48', 'year', ['year']), 'This date is after today. Check the year.');
    assert.deepEqual(check({ day: '17', month: '12', year: '2026' }), []);
  });
  it('under 18 today: the 18th birthday is too old, the day before is not', () => {
    assert.equal(only({ day: '17', month: '12', year: '2008' }, 'MC-49', 'year', ['year']), 'This form is for children under 18. To add an adult, message us and we’ll help.');
    assert.deepEqual(check({ day: '18', month: '12', year: '2008' }), []);
    assert.equal(under18('2008-02-29', '2026-02-28'), true, 'born on 29 February: 18 on 1 March');
    assert.equal(under18('2008-02-29', '2026-03-01'), false);
  });
  it('the day is the clinic’s day, not the phone’s', () => {
    const lateEvening = new Date('2026-12-16T16:30:00Z'); // 17 December, 00:30 in Manila
    assert.equal(manilaToday(lateEvening), TODAY);
    assert.deepEqual(check({ day: '17', month: '12', year: '2026' }, false, manilaToday(lateEvening)), []);
    only({ day: '17', month: '12', year: '2026' }, 'MC-48', 'year', ['year'], false, manilaToday(new Date('2026-12-16T15:30:00Z')));
  });
  it('editing never asks for the relationship', () => {
    only({ relationship: '' }, 'MC-50', 'relationship', ['relationship']);
    assert.deepEqual(check({ relationship: '' }, true), []);
  });
});

describe('what is sent', () => {
  it('trims, pads the date, sends no empty nickname, and turns a pasted tab into a space', () => {
    assert.deepEqual(childBody(form({ given: ' Maria\tLia ', nickname: '  ', day: '3', month: '5', year: '2021' })), {
      givenName: 'Maria Lia',
      familyName: 'Halimbawa',
      nickname: null,
      dateOfBirth: '2021-05-03',
    });
    assert.equal(birthDate(form()), '2024-02-14');
  });
  it('the edit form starts from what was sent', () => {
    const d = { clientId: 'x', givenName: 'Maria Lia', familyName: 'Halimbawa', nickname: null, dateOfBirth: '2021-05-03', relationship: 'father', link: 'pending' };
    assert.deepEqual(formFrom(d), form({ nickname: '', day: '3', month: '5', year: '2021', relationship: 'father' }));
    assert.equal(shownName(d), 'Maria Lia');
    assert.equal(shownName({ givenName: 'Maria Lia', nickname: 'Lia' }), 'Lia');
  });
  it('the API’s field errors get the same words; one it can’t place gives none (then MC-58)', () => {
    const ids = (errors) => errorsFromApi(errors, form({ day: '30' })).map((e) => e.id);
    assert.deepEqual(ids([{ field: 'givenName', code: 'minLength' }, { field: 'familyName', code: 'maxLength' }]), ['MC-41', 'MC-43']);
    for (const [code, id] of Object.entries({ realDate: 'MC-47', notTooEarly: 'MC-46', notAfterToday: 'MC-48', under18: 'MC-49' })) {
      assert.deepEqual(ids([{ field: 'dateOfBirth', code }]), [id]);
    }
    assert.deepEqual(ids([{ field: 'relationship', code: 'isIn' }]), ['MC-50']);
    assert.deepEqual(ids([{ field: 'givenName', code: 'plainText' }]), []);
    assert.deepEqual(ids([{ field: 'dateOfBirth', code: 'toString' }]), []);
    assert.deepEqual(ids([]), []);
  });
});

describe('retrying (parent-booking spec §4)', () => {
  it('same key while the answers are unchanged and the reply is unclear; a new one after a change or a clear reply', () => {
    let n = 0;
    const keys = attemptKeys(() => `key-${(n += 1)}`);
    const press = (answers, answer) => {
      const k = keys.keyFor(answers);
      if (settlesAnswer(answer)) keys.settle();
      return k;
    };
    assert.equal(press('a', 'unsure'), 'key-1');
    assert.equal(press('a', 'unsure'), 'key-1', 'a second try of the same answers');
    assert.equal(press('b', 'unsure'), 'key-2', 'a changed answer');
    assert.equal(press('b', 'limit'), 'key-2');
    assert.equal(press('b', 'reused'), 'key-3', 'after a clear refusal');
    assert.equal(press('b', 'ok'), 'key-4', 'a used-up key is never sent again');
  });
  it('still being saved keeps the key; every clear answer settles', () => {
    assert.equal(settlesAnswer(parentAnswer(409, 'request_in_progress')), false);
    for (const [s, c] of [[409, 'already_on_list'], [429, 'too_many_requests'], [409, 'already_answered'], [404, 'not_found'], [400, 'validation_failed'], [422, 'idempotency_key_reused']]) {
      assert.equal(settlesAnswer(parentAnswer(s, c)), true, c);
    }
  });
  it('MC-54’s time is Philippine time, rounded up, with "tomorrow" on the next day', () => {
    const now = new Date('2026-12-17T06:00:00Z'); // 2:00 PM in Manila
    assert.equal(againAt(new Date('2026-12-17T07:40:00Z'), now), '3:40 PM');
    assert.equal(againAt(new Date('2026-12-17T07:39:01Z'), now), '3:40 PM');
    assert.equal(againAt(new Date('2026-12-17T15:59:59Z'), now), '12:00 AM tomorrow');
    assert.equal(againAt(new Date('2026-12-18T01:15:00Z'), now), '9:15 AM tomorrow');
  });
});

describe('the clinic’s words', () => {
  it('names: "Nena C.", "Iko C.", one word as it is', () => {
    assert.equal(shortName('Nena Cuento'), 'Nena C.');
    assert.equal(shortName(' Maria  de la Cruz '), 'Maria C.');
    assert.equal(shortName('Nena'), 'Nena');
    assert.equal(shortChild({ givenName: 'Maria Lia', familyName: 'ñejo' }), 'Maria Lia Ñ.');
  });
  it('CL-48, and its own ending for "Someone else"', () => {
    assert.equal(checkText('Nena Cuento', 'Iko', 'grandparent'), 'I checked who Nena Cuento is, and that Nena is Iko’s grandparent.');
    assert.equal(checkText('Nena Cuento', 'Iko', 'legal_guardian'), 'I checked who Nena Cuento is, and that Nena is Iko’s legal guardian.');
    assert.equal(checkText('Nena Cuento', 'Iko', 'other'), 'I checked who Nena Cuento is, and that Nena may act for Iko.');
    assert.equal(relationshipWord('other'), 'someone else');
  });
  it('the table compares exact text, ignoring capitals and extra spaces', () => {
    assert.equal(sameText('Iko  Cuento', ' iko cuento '), true);
    assert.equal(sameText('Iko', 'Ikoy'), false);
    assert.equal(sameText(null, null), true);
    assert.equal(sameText(null, 'Koko'), false);
    assert.equal(sameText('Peña', 'Peña'), true);
  });
  it('CL-14 shows from day 75', () => {
    const r = { sentAt: '2026-10-03T09:00:00+08:00', answerBy: '2027-01-01T09:00:00+08:00' };
    assert.equal(answerSoon(r, '2026-12-16'), null, 'day 74');
    assert.equal(answerSoon(r, '2026-12-17'), '2027-01-01', 'day 75');
    assert.equal(answerSoon({ ...r, answerBy: null }, '2026-12-17'), null);
  });
  it('dates are day, month, year', () => {
    assert.equal(dayMonthYear('2023-05-03'), '3 May 2023');
    assert.equal(dayMonthYear(null), null);
  });
  it('an answer that can’t be told apart is never "done"', () => {
    for (const s of [0, 500, 502, 503]) assert.equal(officeAnswer(s, undefined), 'unsure');
  });
});
