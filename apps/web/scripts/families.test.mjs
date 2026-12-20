import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../src/lib/families.ts';

// "Add a family" (design/add-family/spec.md §2, §3, §6; ADR 0054): phone, email suggestions, dates, errors, matches and
// what is sent. The API checks all of it again (apps/api/test/permissions-families.test.ts). Synthetic names only.

const TODAY = '2026-12-21';
const typed = (o = {}) => ({
  ...F.EMPTY_FAMILY,
  relationship: 'mother',
  contact: 'Joy Abad',
  email: 'Joy.Abad@Example.invalid ',
  phone: '0900 000 0000',
  given: 'Bea',
  family: 'Abad',
  day: '20',
  month: '9',
  year: '2022',
  ...o,
});
const texts = (f, a = 'family') => F.checkFamily(f, a, TODAY).map((e) => e.text);

describe('phone (spec §2)', () => {
  it('Philippine numbers become +63, with or without marks', () => {
    for (const t of ['09170000000', '0917 000 0000', '(0917) 000-0000', '639170000000', '+63 917 000 0000', '+63.917.000.0000']) {
      assert.equal(F.storedPhone(t), '+639170000000', t);
      assert.ok(F.isPhone(F.storedPhone(t)));
    }
    assert.equal(F.storedPhone('02 8123 4567'), '+63281234567');
    assert.ok(F.isPhone('+63281234567'));
  });
  it('any other number starts with + and has 8 to 15 digits', () => {
    for (const ok of ['+15550100000', '+12345678', '+123456789012345']) assert.ok(F.isPhone(ok), ok);
    for (const no of ['', '917', '9170000000', '0917 000 000', '+1234567', '+1234567890123456', '+0123456789', '+63917000000', 'call me', '0917 000 0000 x']) {
      assert.ok(!F.isPhone(F.storedPhone(no)), no);
    }
  });
  it('is shown back in the everyday form, which is stored as the same number', () => {
    for (const [stored, shown] of [
      ['+639170000000', '0917 000 0000'],
      ['+63281234567', '02 8123 4567'],
      ['+63321234567', '032 123 4567'],
      ['+15550100000', '+15550100000'],
    ]) {
      assert.equal(F.everydayPhone(stored), shown);
      assert.equal(F.storedPhone(shown), stored);
    }
  });
});

describe('leaving a box (spec §2)', () => {
  it('keeps the error Save put on an empty box while it is true, and clears an old one', () => {
    const f = typed({ noEmail: true, phone: '' });
    const onSave = F.checkFamily(f, 'family', TODAY).find((e) => e.group === 'phone');
    const check = F.checkGroup(f, 'family', 'phone', TODAY);
    assert.equal(check, null);
    assert.equal(F.afterLeaving(check, onSave, onSave), onSave, 'pressing Save leaves the box too');
    assert.equal(F.afterLeaving(check, null, onSave), null, 'an empty box says nothing before Save');
    const bad = F.phoneError('0917', null);
    assert.equal(F.afterLeaving(null, bad, undefined), null, 'emptied, and not needed: the old error goes');
    assert.equal(F.afterLeaving(bad, onSave, onSave), bad);
  });
});

describe('email suggestions (AF-17)', () => {
  it('suggests the likely domain and nothing for a right or unknown one', () => {
    assert.equal(F.likelyDomain('joy@gmial.com'), 'gmail.com');
    assert.equal(F.likelyDomain(' JOY@Gmail.Con '), 'gmail.com');
    assert.equal(F.likelyDomain('joy@yaho.com'), 'yahoo.com');
    for (const ok of ['joy@gmail.com', 'joy@yahoo.com.ph', 'joy@clinic.example', 'joy', '', 'joy@constructor']) assert.equal(F.likelyDomain(ok), null, ok);
    assert.equal(F.withDomain(' Joy.A@gmial.com', 'gmail.com'), 'joy.a@gmail.com');
  });
  it('a likely mistake is never an error', () => assert.deepEqual(texts(typed({ email: 'joy@gmial.com' })), []));
});

describe('birth date (AF-27, AF-45, AF-46)', () => {
  const err = (day, month, year) => F.birthError({ day, month, year }, TODAY)?.text ?? null;
  it('names what is missing or wrong', () => {
    assert.equal(err('', '', ''), 'Enter the client’s birth date.');
    assert.equal(err('3', '', '2021'), 'Add the month of the birth date.');
    assert.equal(err('', '', '2021'), 'Add the day and the month of the birth date.');
    assert.equal(err('3', '5', '21'), 'Type the year with 4 numbers, like 2021.');
    assert.equal(err('3', '5', '1899'), 'Type the year with 4 numbers, like 2021.');
    assert.equal(err('30', '2', '2024'), '30 February 2024 isn’t on the calendar. Check the day, month and year.');
    assert.equal(err('29', '2', '2023'), '29 February 2023 isn’t on the calendar. Check the day, month and year.');
    assert.equal(err('0', '2', '2024')?.includes('calendar'), true);
    assert.equal(err('22', '12', '2026'), 'This date is after today. Check the year.');
    assert.equal(err('21', '12', '2026'), null);
    assert.equal(err('29', '2', '2024'), null);
  });
  it('the age: months under 2 years, years from then, nothing until the date is whole', () => {
    const age = (day, month, year) => F.ageLine({ day, month, year }, TODAY);
    const ask = ' old today. Does that sound right?';
    assert.equal(age('20', '9', '2022'), `4 years${ask}`);
    assert.equal(age('21', '12', '2024'), `2 years${ask}`);
    assert.equal(age('22', '12', '2024'), `23 months${ask}`);
    assert.equal(age('21', '11', '2026'), `1 month${ask}`);
    assert.equal(age('21', '12', '2026'), `0 months${ask}`);
    assert.equal(age('20', '9', ''), '');
    assert.equal(age('20', '9', '2030'), '');
  });
  it('the boxes of a date on file make the same date', () => {
    assert.deepEqual(F.datedFrom('2022-09-03'), { year: '2022', month: '9', day: '3' });
    assert.equal(F.birthYmd(F.datedFrom('2022-09-03')), '2022-09-03');
    assert.deepEqual(F.datedFrom(null), { year: '', month: '', day: '' });
  });
});

describe('what is missing, top to bottom', () => {
  it('an empty form', () => {
    assert.deepEqual(texts(F.EMPTY_FAMILY), [
      'Choose who the contact is.',
      'Enter the contact’s full name.',
      'Enter an email, or tick “This family has no email”.',
      'Enter the client’s first name.',
      'Enter the client’s family name.',
      'Enter the client’s birth date.',
    ]);
    assert.deepEqual(texts(typed()), []);
  });
  it('asks only for what each page shows', () => {
    assert.deepEqual(F.checkFamily(F.EMPTY_FAMILY, 'child', TODAY).map((e) => e.group), ['relationship', 'given', 'family', 'birth']);
    assert.deepEqual(F.checkFamily(F.EMPTY_FAMILY, 'contact', TODAY).map((e) => e.group), ['relationship', 'contact', 'email']);
    assert.ok(texts(F.EMPTY_FAMILY, 'contact').includes('Enter an email, or tick “This person has no email”.'));
  });
  it('no email: the phone is needed, and the typed email is neither checked nor sent', () => {
    const f = typed({ noEmail: true, phone: '', email: 'half' });
    assert.deepEqual(texts(f), ['Enter a phone number, so you can reach this family.']);
    assert.equal('email' in F.familyBody({ ...f, phone: '0917 000 0000' }, {}, false, []), false);
  });
  it('too long, a bad email, a bad phone', () => {
    assert.deepEqual(texts(typed({ contact: 'x'.repeat(161), given: 'x'.repeat(81), email: 'joy@', phone: '12' })), [
      'This is too long. Use 160 letters or fewer.',
      'Check the email. It should look like name@example.com.',
      'Type a full number, like 0917 000 0000, or start with + for another country.',
      'This is too long. Use 80 letters or fewer.',
    ]);
  });
  it('an adult who is their own contact: no name asked; under 18 is refused, at the 18th birthday not', () => {
    const own = (year, day = '21') => texts(typed({ relationship: 'self', contact: '', day, month: '12', year }));
    assert.deepEqual(own('2008'), []);
    assert.deepEqual(own('2008', '22'), ['This client is under 18. Choose a parent or guardian as the contact.']);
  });
  it('on leaving a box: nothing about an empty one, only its own error', () => {
    for (const g of ['contact', 'email', 'phone', 'given', 'family', 'birth', 'relationship']) assert.equal(F.checkGroup(F.EMPTY_FAMILY, 'family', g, TODAY), null, g);
    assert.equal(F.checkGroup(typed({ email: 'joy' }), 'family', 'email', TODAY)?.id, 'AF-43');
    assert.equal(F.checkGroup(typed({ day: '31', month: '2' }), 'family', 'birth', TODAY)?.id, 'AF-46');
    assert.equal(F.checkGroup(typed({ day: '' }), 'family', 'birth', TODAY), null);
  });
  it('the API’s errors in the same words; an unknown one gives none', () => {
    const of = (field, code, f = typed()) => F.familyErrorsFromApi([{ field, code }], f, 'family').map((e) => e.id);
    assert.deepEqual(of('relationship', 'adultOnly'), ['AF-47']);
    assert.deepEqual(of('relationship', 'notSamePerson'), ['AF-128']);
    assert.deepEqual(of('email', 'isEmail'), ['AF-43']);
    assert.deepEqual(of('email', 'emailOrPhone', typed({ noEmail: true })), ['AF-44']);
    assert.deepEqual(of('phone', 'phone'), ['AF-44']);
    assert.deepEqual(of('dateOfBirth', 'notAfterToday'), ['AF-46']);
    assert.deepEqual(of('contactName', 'maxLength'), ['AF-42']);
    assert.deepEqual(of('differentFrom', 'x'), []);
  });
});

describe('what is sent', () => {
  it('a new family, clean', () => {
    assert.deepEqual(F.familyBody(typed({ given: ' Bea\t' }), {}, false, []), {
      relationship: 'mother',
      contactName: 'Joy Abad',
      email: 'joy.abad@example.invalid',
      phone: '+639000000000',
      givenName: 'Bea',
      familyName: 'Abad',
      dateOfBirth: '2022-09-20',
    });
  });
  it('a person on record is an ID, never an ID and details', () => {
    assert.deepEqual(F.familyBody(typed(), { guardianId: 'g' }, true, ['m']), {
      relationship: 'mother',
      guardianId: 'g',
      givenName: 'Bea',
      familyName: 'Abad',
      dateOfBirth: '2022-09-20',
      identityChecked: true,
      differentFrom: ['m'],
    });
    assert.deepEqual(Object.keys(F.familyBody(typed(), { clientId: 'c' }, false, [])), ['relationship', 'contactName', 'email', 'phone', 'clientId']);
    assert.deepEqual(F.familyBody(typed(), { guardianId: 'g', clientId: 'c' }, false, []), { relationship: 'mother', guardianId: 'g', clientId: 'c' });
    assert.equal('contactName' in F.familyBody(typed({ relationship: 'self' }), {}, false, []), false);
  });
});

describe('matches (spec §3)', () => {
  const m = { clients: [{ id: 'c1' }, { id: 'c2' }], requests: [{ id: 'r1' }], contacts: [{ id: 'g1' }] };
  const ids = (n) => n && [n.on, ...n.items.map((x) => x.id)];
  it('the child first, a client or a request, then the contact, then nothing', () => {
    assert.deepEqual(ids(F.nextMatch(m, [])), ['child', 'c1', 'c2', 'r1']);
    assert.deepEqual(ids(F.nextMatch(m, ['c1', 'c2'])), ['child', 'r1']);
    assert.deepEqual(ids(F.nextMatch(m, ['c1', 'c2', 'r1'])), ['contact', 'g1']);
    assert.equal(F.nextMatch(m, ['c1', 'c2', 'r1', 'g1']), null);
  });
  it('an answer is forgotten when the box it was found by changes, and only then', () => {
    const f = typed();
    const said = [
      { id: 'c1', foundBy: F.foundBy(f, 'child') },
      { id: 'g1', foundBy: F.foundBy(f, 'contact') },
    ];
    assert.deepEqual(F.stillDifferent(said, f), ['c1', 'g1']);
    assert.deepEqual(F.stillDifferent(said, typed({ contact: 'Joyce Abad', given: ' bea ' })), ['c1', 'g1']);
    assert.deepEqual(F.stillDifferent(said, typed({ year: '2021' })), ['g1']);
    assert.deepEqual(F.stillDifferent(said, typed({ phone: '+639000000001' })), ['c1']);
    assert.deepEqual(F.stillDifferent(said, typed({ noEmail: true })), ['c1']);
  });
  it('already linked is no question only for the same name: two parents can share a phone', () => {
    const linked = (name, alreadyLinked = true) => [{ id: 'g1', name, alreadyLinked }];
    assert.equal(F.sameContact(linked('joy  ABAD'), typed())?.id, 'g1');
    assert.equal(F.sameContact(linked('Joy Abad'), typed({ contact: 'Marvin Abad' })), null);
    assert.equal(F.sameContact(linked('Joy Abad', false), typed()), null);
  });
  it('AF-38 and AF-39', () => {
    const t = (o) => F.differentContactText({ name: 'Joy Abad', hasAccount: false, sameEmail: true, ...o });
    assert.match(t({}), /^Two people can share one email\./);
    assert.equal(t({ sameEmail: false }), 'Two people can share one phone number.');
    assert.equal(t({ sameEmail: false, hasAccount: true }), 'Two people can share one phone number.');
    assert.match(t({ hasAccount: true }), /^This email already belongs to Joy’s account\./);
  });
  it('AF-51 and AF-52', () => {
    assert.equal(F.familyCheckText('Joy Abad', 'Migo', 'mother'), 'I checked who Joy Abad is, and that Joy is Migo’s mother.');
    assert.equal(F.familyCheckText('Joy Abad', '', 'mother'), 'I checked who Joy Abad is, and that Joy is this child’s mother.');
    assert.equal(F.familyCheckText('Joy Abad', 'Migo', 'other'), 'I checked who Joy Abad is, and that Joy may act for Migo.');
    assert.equal(F.familyCheckText('Ben Ramos', 'Ben', 'self'), 'I checked who Ben Ramos is, and that Ben is the client.');
  });
  it('the button, and the error of an unticked check: AF-130 and AF-133 for an own contact', () => {
    assert.equal(F.addToText('Joy Abad', false, 'Migo', 'mother'), 'Add Migo to Joy’s family');
    assert.equal(F.addToText('Joy Abad', true, 'Migo', 'other'), 'Add Migo to Joy’s account');
    assert.equal(F.addToText('Ben Ramos', false, 'Ben', 'self'), 'Save with Ben’s contact record');
    assert.equal(F.addToText('Ben Ramos', true, 'Ben', 'self'), 'Save with Ben’s account');
    assert.equal(F.notTickedText('mother'), F.NOT_TICKED.text);
    assert.equal(F.notTickedText('self'), 'Tick the box once you have checked. If you haven’t, don’t save this yet.');
  });
  it('who a contact on record will be saved as (AF-127)', () => {
    assert.equal(F.savedAsText('Joy Abad', 'Migo', 'mother'), 'Joy will be saved as Migo’s mother.');
    assert.equal(F.savedAsText('Joy Abad', 'Migo', 'other'), 'Joy will be saved as someone else who may act for Migo.');
    assert.equal(F.savedAsText('Ben Ramos', 'Ben', 'self'), 'Ben will be saved as the client’s own contact.');
  });
  it('an own contact on record has the client’s name; for anyone else the name doesn’t matter (§5.34)', () => {
    const self = typed({ relationship: 'self', contact: '', given: 'Ben', family: 'Ramos' });
    assert.equal(F.canBeOwnContact(self, { name: ' ben  RAMOS' }), true);
    assert.equal(F.canBeOwnContact(self, { name: 'Joy Abad' }), false);
    assert.equal(F.canBeOwnContact({ ...self, relationship: 'mother' }, { name: 'Joy Abad' }), true);
  });
});

describe('after saving', () => {
  it('the address holds IDs and a word, never a name; an unknown word is nothing', () => {
    assert.equal(F.landing('book', 'c', 'g', 'saved'), '/staff/book?client=c&guardian=g&just=saved');
    assert.equal(F.landing('client', 'c', null, 'used'), '/staff/clients/client?id=c&just=used');
    assert.equal(F.justOf('joined'), 'joined');
    assert.equal(F.justOf('constructor'), null);
    assert.equal(F.justOf(null), null);
  });
  it('AF-81 and AF-83', () => {
    assert.equal(F.outsideAgeText(0, 'Bea'), '');
    assert.equal(F.outsideAgeText(1, 'Bea'), '1 booked session no longer fits Bea’s age. It stays booked until you move or cancel it.');
    assert.equal(F.outsideAgeText(2, 'Bea'), '2 booked sessions no longer fit Bea’s age. They stay booked until you move or cancel them.');
    assert.match(F.stillWaitingText('waiting_for_payment'), /^It’s still waiting for payment\./);
    assert.match(F.stillWaitingText('waiting_for_clinic'), /^It’s still waiting for your answer\./);
    assert.equal(F.stillWaitingText('confirmed'), null);
  });
});
