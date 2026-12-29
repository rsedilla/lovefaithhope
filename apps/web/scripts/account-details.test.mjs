import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from '../src/lib/account-details.ts';

// A parent's own name and phone, and a contact link's own page (design/account-details-and-links, option B; ADR 0055;
// SKILL.md §3.17, §3.24). The API and the database check everything again (apps/api/test/permissions-account-details.test.ts,
// db/tests/42_account_details_links.sql). Synthetic names only.

const api = (file) => readFileSync(new URL(`../../api/src/${file}`, import.meta.url), 'utf8');
const codesIn = (file) => new Set([...api(file).matchAll(/new ProblemException\(\s*(\d{3}),\s*'([a-z_]+)'/g)].map((m) => `${m[1]} ${m[2]}`));

describe('a parent’s name (mockup b_p_name)', () => {
  it('asks for a name, and one no longer than the API takes', () => {
    assert.deepEqual(A.nameProblem(''), { field: 'name', text: 'Type your full name.' });
    assert.deepEqual(A.nameProblem('   '), { field: 'name', text: 'Type your full name.' });
    assert.equal(A.nameProblem('Ana Reyes'), null);
    assert.equal(A.nameProblem('x'.repeat(A.NAME_MAX)), null);
    assert.match(A.nameProblem('x'.repeat(A.NAME_MAX + 1)).text, /120 letters or fewer/);
  });
});

describe('a parent’s phone (mockup b_p_phone, b_p_phone_err)', () => {
  it('a phone like the clinic stores it, and the password, each with its own line', () => {
    assert.deepEqual(A.phoneProblems('0917 00', ''), [
      { field: 'phone', text: 'Type a phone number like 0917 000 0000.' },
      { field: 'password', text: 'Type your password.' },
    ]);
    assert.deepEqual(A.phoneProblems('0917 000 0000', 'correct horse battery'), []);
    assert.deepEqual(A.phoneProblems('+44 20 7946 0000', 'pw'), []);
    assert.deepEqual(A.phoneProblems('', 'pw').map((e) => e.field), ['phone'], 'never emptied (Decision 10)');
  });

  it('a wrong password, a cool-down and a lost connection each have their own answer', () => {
    assert.equal(A.changeAnswer(200, undefined), 'ok');
    assert.equal(A.changeAnswer(400, 'password_wrong'), 'password');
    assert.equal(A.changeAnswer(429, 'too_many_attempts'), 'locked');
    assert.equal(A.changeAnswer(400, 'validation_failed'), 'fields');
    assert.equal(A.changeAnswer(409, 'own_contact'), 'own_contact');
    assert.equal(A.changeAnswer(503, 'try_again'), 'unsure');
    assert.equal(A.changeAnswer(0, undefined), 'unsure');
  });

  it('every code the account routes answer with has a definite answer: a refusal never reads “we couldn’t tell”', () => {
    const codes = [...codesIn('account/account.service.ts'), '400 password_wrong', '429 too_many_attempts', '400 validation_failed', '403 forbidden', '422 idempotency_key_reused'];
    for (const c of codes) {
      const [status, code] = c.split(' ');
      if (Number(status) >= 500) continue;
      assert.notEqual(A.changeAnswer(Number(status), code), 'unsure', c);
    }
  });
});

describe('dates on the link pages', () => {
  it('the clinic’s day, short month, and the time on a 12-hour clock', () => {
    assert.equal(A.dayOf('2026-12-20T09:15:00+08:00'), '20 Dec 2026');
    assert.equal(A.dayTime('2026-12-22T16:05:00+08:00'), '22 Dec 2026, 4:05 PM');
    assert.equal(A.changedByParent('2026-12-20T09:15:00+08:00'), 'Changed by the parent on 20 Dec 2026', 'SKILL.md §3.17 word for word');
  });
});

describe('a contact link (mockup b_s_link, b_s_end, b_s_ended)', () => {
  const ended = {
    linkId: '00000000-0000-4000-8000-000000000001',
    name: 'Ben Cruz',
    relationship: 'father',
    linkedAt: '2026-12-10T10:00:00+08:00',
    linkedBy: 'Liza T. (sample)',
    endedAt: '2026-12-22T16:05:00+08:00',
    endedBy: 'Liza T. (sample)',
    reason: 'entered_in_error',
  };

  it('the reasons are the database’s fixed list, with no free text; custody is marked for the clinic’s approval (K4)', () => {
    const dto = api('links/links.dto.ts');
    const list = /END_REASONS = \[([^\]]+)\]/.exec(dto)[1].match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1));
    assert.deepEqual(A.END_REASONS.map((r) => r.id), list);
    assert.deepEqual(A.END_REASONS.filter((r) => r.needsApproval).map((r) => r.id), ['custody_change']);
    assert.equal(A.endReasonLabel('entered_in_error'), 'Added by mistake');
  });

  it('an ended link says who, when and why (Decision 11)', () => {
    assert.equal(A.endedLine(ended), 'Was: Father. Linked 10 Dec 2026 by Liza T. (sample). Ended 22 Dec 2026, 4:05 PM, by Liza T. (sample). Reason: Added by mistake.');
    assert.equal(A.endedLine({ ...ended, relationship: 'self', linkedAt: null, endedBy: null }), 'Was: The client. Ended 22 Dec 2026, 4:05 PM. Reason: Added by mistake.');
  });

  it('the identity check row, and the last-link line (Decision 8)', () => {
    const page = { hasAccount: true, identityCheckedAt: null, identityCheckedBy: null, relationship: 'mother', clientFirstName: 'Lia' };
    assert.equal(A.identityLine(page), 'None recorded.');
    assert.equal(A.identityLine({ ...page, identityCheckedAt: '2026-12-22T10:00:00+08:00', identityCheckedBy: 'Liza T. (sample)' }), 'Ticked by Liza T. (sample), 22 Dec 2026');
    assert.equal(A.identityLine({ ...page, hasAccount: false }), 'Not needed: no account.');
    assert.equal(A.lastLinkLine('Lia'), 'Lia has no contact now. You can’t book for Lia until you add one.');
  });

  it('every refusal of a fix has its own words; none reads “we couldn’t tell”', () => {
    assert.equal(A.linkAnswer(409, 'check_required'), 'check');
    assert.equal(A.linkAnswer(409, 'already_ended'), 'ended');
    assert.equal(A.linkAnswer(409, 'link_ended'), 'ended');
    assert.equal(A.linkAnswer(409, 'self_link'), 'self');
    assert.equal(A.linkAnswer(409, 'nothing_changed'), 'same');
    assert.equal(A.linkAnswer(404, 'not_found'), 'gone');
    assert.equal(A.linkAnswer(409, 'not_confirmed'), 'gone');
    assert.equal(A.linkAnswer(502, undefined), 'unsure');
    for (const c of codesIn('links/links.service.ts')) {
      const [status, code] = c.split(' ');
      assert.notEqual(A.linkAnswer(Number(status), code), 'unsure', c);
    }
  });

  it('the relationship to correct to is never “the client” (Decision 12)', () => {
    assert.equal(A.relationshipName('self'), 'The client');
    assert.equal(A.relationshipName('legal_guardian'), 'Legal guardian');
    assert.doesNotMatch(api('links/links.dto.ts').match(/class CorrectRelationshipDto[\s\S]*?\n}/)[0], /FAMILY_RELATIONSHIPS/);
  });
});

describe('the pages (§9.7, §16.90)', () => {
  const page = (p) => readFileSync(new URL(`../src/app/${p}/page.tsx`, import.meta.url), 'utf8');
  const screen = (p) => readFileSync(new URL(`../src/components/${p}`, import.meta.url), 'utf8');
  it('are never indexed, and their tab titles name nobody', () => {
    for (const p of ['portal/account', 'portal/account/name', 'portal/account/phone', 'portal/account/email', 'staff/clients/link', 'staff/clients/link/relationship', 'staff/clients/link/end']) {
      assert.match(page(p), /robots: \{ index: false, follow: false \}/, p);
      assert.doesNotMatch(/title: '([^']*)'/.exec(page(p))[1], /Ana|Ben|Lia|Reyes|Cruz/, p);
    }
  });
  it('carry the §16.90 flag, so no build with them is released (ADR 0029); the email notice wording is marked', () => {
    for (const f of ['portal/Account.tsx', 'staff/LinkPages.tsx']) assert.match(screen(f), /<Flag kind="open" note="§16\.90" \/>/, f);
    assert.match(api('notifications/code-emails.ts'), /details_changed_notice[\s\S]*NEEDS CLINIC APPROVAL|NEEDS CLINIC APPROVAL[\s\S]*detailsChangedNotice/);
  });
  it('the password box welcomes paste and password managers (§3.3)', () => {
    const s = screen('portal/Account.tsx');
    assert.match(s, /autoComplete="current-password"/);
    assert.doesNotMatch(s, /onPaste|onCopy|preventDefault\(\)\s*;?\s*\/\/\s*paste/);
  });
});

describe('the emailed code on Change your email (design/account-details-and-links/email-change-review.md, finding 4)', () => {
  it('the hint’s minutes are the API’s own number, the one the email’s text uses', () => {
    const m = /export const EMAIL_CODE_MINUTES = (\d+);/.exec(api('auth/limits.ts'));
    assert.ok(m, 'apps/api/src/auth/limits.ts names EMAIL_CODE_MINUTES');
    assert.equal(A.EMAIL_CODE_MINUTES, Number(m[1]));
  });
  it('only 6 digits are sent as a code', () => {
    assert.equal(A.isEmailCode('123456'), true);
    for (const bad of ['', '12345', '1234567', '12345a', 'ABCDEF', '123 456']) assert.equal(A.isEmailCode(bad), false, bad);
  });
});
