import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ageText,
  byEmail,
  cancelledNow,
  endedLine,
  firstWord,
  getEmail,
  groupCode,
  keyKeeper,
  listWords,
  modesOf,
  possessive,
  reachOf,
  refusalText,
  seatStatusText,
  spellCode,
  unmetRules,
} from '../src/lib/booking.ts';
import { whenRange, whenText } from '../src/lib/schedule.ts';

// Pure helpers of the staff booking screens (src/lib/booking.ts). Synthetic names only (SKILL.md §1.3).

describe('booking words', () => {
  it('writes an age from months', () => {
    assert.equal(ageText(49), '4 y 1 m');
    assert.equal(ageText(48), '4 y');
    assert.equal(ageText(11), '11 m');
    assert.equal(ageText(216), 'adult');
    assert.equal(ageText(null), '');
  });

  it('names people', () => {
    assert.equal(possessive('Pia'), 'Pia’s');
    assert.equal(firstWord('Ana Halimbawa'), 'Ana');
    assert.equal(firstWord('  '), 'the family');
    assert.equal(firstWord(null), 'the family');
    assert.equal(listWords([]), '');
    assert.equal(listWords(['a']), 'a');
    assert.equal(listWords(['a', 'b']), 'a and b');
    assert.equal(listWords(['a', 'b', 'c']), 'a, b and c');
  });

  it('says who gets the emails of a session, and who has none on file (add-family spec §10.1)', () => {
    const seat = (guardianName, guardianHasEmail, state = 'confirmed') => ({ guardianName, guardianHasEmail, guardianLinkEnded: guardianHasEmail === null ? null : false, state });
    assert.deepEqual(byEmail([seat('Ana Halimbawa', true), seat('Ben Halimbawa', false), seat('Ana Halimbawa', true), seat('Cora Halimbawa', true, 'cancelled')]), {
      reached: ['Ana'],
      ended: [],
      unreached: ['Ben'],
      unknown: false,
    });
    assert.deepEqual(byEmail([]), { reached: [], ended: [], unreached: [], unknown: false });
    // A therapist who no longer sees the contact: neither yes nor no; a cancelled seat says nothing.
    assert.deepEqual(byEmail([seat(null, null)]), { reached: [], ended: [], unreached: [], unknown: true });
    assert.deepEqual(byEmail([seat(null, null, 'cancelled')]), { reached: [], ended: [], unreached: [], unknown: false });
    assert.equal(getEmail(['Ana']), 'Ana gets an email');
    assert.equal(getEmail(['Ana', 'Ben']), 'Ana and Ben get an email');
  });

  describe('a contact whose link to the client has ended (add-family spec §10.3, AF-134)', () => {
    let n = 0;
    const seat = (guardian, client, email, ended, state = 'confirmed') => ({
      seatId: `s${(n += 1)}`, guardianId: `g-${guardian}`, guardianName: `${guardian.split('#')[0]} Halimbawa`, clientId: `c-${client}`, firstName: client.split('#')[0],
      guardianHasEmail: email, guardianLinkEnded: ended, state,
    });
    const lines = (seats) => byEmail(seats).ended.map(endedLine);

    it('gives the true reason, word for word, and never blames a missing email or tells her to tell the family', () => {
      const text = 'Ana’s link to Pia has ended, so Ana gets no email about Pia’s session, and nobody is emailed instead. Decide who needs to know, then tell them yourself.';
      assert.deepEqual(lines([seat('Ana', 'Pia', false, true)]), [text]);
      assert.doesNotMatch(text, /no email on file|tell the family/i);
    });
    it('first row that fits: not known, then ended, then no address, then an address', () => {
      const to = byEmail([seat('Ana', 'Pia', null, null), seat('Ben', 'Gab', false, true), seat('Cora', 'Rina', false, false), seat('Dino', 'Mika', true, false)]);
      assert.deepEqual([to.unknown, to.ended.map((e) => e.contact), to.unreached, to.reached], [true, ['Ben'], ['Cora'], ['Dino']]);
    });
    it('one contact, linked to one client and no longer to another: the email line and the ended line', () => {
      const to = byEmail([seat('Ana', 'Pia', true, false), seat('Ana', 'Gab', false, true)]);
      assert.deepEqual([to.reached, to.ended.map(endedLine).length, to.ended[0].child, to.unreached], [['Ana'], 1, 'Gab', []]);
    });
    it('one line for each contact and client, never merged by first name', () => {
      assert.equal(lines([seat('Ana', 'Pia', false, true), seat('Ana', 'Gab', false, true)]).length, 2);
      const same = byEmail([seat('Ana#1', 'Pia#1', false, true), seat('Ana#2', 'Pia#2', false, true)]).ended;
      assert.deepEqual([same.length, new Set(same.map((e) => e.key)).size], [2, 2]);
      const twice = seat('Ana', 'Pia', false, true);
      assert.equal(lines([twice, { ...twice, seatId: 'again' }]).length, 1);
    });
    it('Cancelled: the facts of the answer, for the seats that were live before the cancel only', () => {
      const [a, b] = [seat('Ana', 'Pia', true, false), seat('Ben', 'Gab', true, false, 'cancelled')];
      const answer = [{ ...a, state: 'cancelled', guardianHasEmail: false, guardianLinkEnded: true }, b];
      assert.deepEqual(cancelledNow([a, b], answer), [answer[0]]);
      const to = reachOf(cancelledNow([a, b], answer));
      assert.deepEqual([to.reached, to.ended.map((e) => e.contact), to.unreached], [[], ['Ana'], []]);
    });
  });

  it('lists the modes a service is offered in, online first', () => {
    assert.deepEqual(modesOf({ online: true, faceToFace: true }), ['online', 'face_to_face']);
    assert.deepEqual(modesOf({ online: false, faceToFace: true }), ['face_to_face']);
    assert.deepEqual(modesOf({ online: false, faceToFace: false }), []);
  });

  it('writes a session time in clinic time', () => {
    assert.equal(whenText('2027-01-18T14:00:00+08:00'), 'Mon 18 Jan, 2:00 PM');
    assert.equal(whenRange('2027-01-18T13:00:00+08:00', '2027-01-18T14:00:00+08:00'), 'Mon 18 Jan, 1:00–2:00 PM');
  });

  it('says a seat status in words', () => {
    assert.equal(seatStatusText('waiting_for_payment'), 'waiting for payment');
    assert.equal(seatStatusText('confirmed'), 'confirmed');
    assert.equal(seatStatusText('no_show'), 'no show');
  });

  it('groups and spells an invite code', () => {
    assert.equal(groupCode('K7P29XQM4D'), 'K7P2 9XQM 4D');
    assert.equal(groupCode('ABCDEFGH'), 'ABCD EFGH');
    assert.equal(spellCode('K7P2'), 'K 7 P 2');
  });
});

describe('refusals', () => {
  it('reads the unmet rules of a 409 rule_not_met', () => {
    assert.deepEqual(
      unmetRules([
        { field: 'exception', code: 'prerequisite' },
        { field: 'exception', code: 'eligibility' },
        { field: 'exception', code: 'prerequisite' },
        { field: 'start', code: 'in_the_past' },
        { field: 'exception', code: 'made_up' },
      ]),
      ['prerequisite', 'eligibility'],
    );
    assert.deepEqual(unmetRules(undefined), []);
  });

  it('words a refusal, with the API’s sentence where it has one', () => {
    assert.match(refusalText('slot_taken', 'x', 'booked'), /Just taken/);
    assert.match(refusalText('child_already_booked', 'x', 'moved'), /already has a session/);
    assert.equal(refusalText('payment_needed', 'This session waits for an approved payment proof.', 'booked'), 'This session waits for an approved payment proof.');
    assert.match(refusalText('validation_failed', 'start must be …', 'moved'), /wasn’t moved/);
    assert.match(refusalText(undefined, undefined, 'cancelled'), /wasn’t cancelled.*Nothing was changed/);
  });
});

describe('Idempotency-Key (SKILL.md §11.5)', () => {
  it('keeps one key per request body until the request is answered', () => {
    let n = 0;
    const keys = keyKeeper(() => `key-${(n += 1)}`);
    assert.equal(keys.keyFor('{"a":1}'), 'key-1');
    assert.equal(keys.keyFor('{"a":1}'), 'key-1', 'a retry after a network error reuses the key');
    assert.equal(keys.keyFor('{"a":2}'), 'key-2', 'another body is another action');
    keys.settle();
    assert.equal(keys.keyFor('{"a":2}'), 'key-3', 'after an answer, the same body is a new action');
  });
});
