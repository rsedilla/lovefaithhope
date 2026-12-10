import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { storyProblems } from './stories-check.mjs';

// Parent stories (PRD FR-06; SKILL.md §14.6): the file the site is built from holds only complete entries.
// All examples below are synthetic (SKILL.md §1.3).

const file = new URL('../src/content/stories.json', import.meta.url);
const good = { id: 'story-1', words: 'Synthetic words for a test.', name: 'Ana', approvedOn: '2026-12-01', approvedBy: 'AB' };
const problemsFor = (change) => storyProblems([{ ...good, ...change }]);

describe('content/stories.json', () => {
  it('holds only complete, approved-looking entries (the empty list passes)', () => {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(storyProblems(data.stories), []);
  });
});

describe('storyProblems', () => {
  it('accepts an empty list and a complete entry', () => {
    assert.deepEqual(storyProblems([]), []);
    assert.deepEqual(storyProblems([good]), []);
    assert.deepEqual(problemsFor({ name: 'M.R.' }), []);
    assert.deepEqual(problemsFor({ name: 'MR' }), []);
    assert.deepEqual(problemsFor({ name: 'Niña', approvedBy: 'A.B.C.' }), []);
  });

  it('refuses a list that is not a list, and an entry that is not an object', () => {
    assert.equal(storyProblems(undefined).length, 1);
    assert.equal(storyProblems({}).length, 1);
    assert.equal(storyProblems(['words']).length, 1);
  });

  it('refuses empty or missing words', () => {
    assert.match(problemsFor({ words: '' }).join(), /"words" is missing or empty/);
    assert.match(problemsFor({ words: '   ' }).join(), /"words" is missing or empty/);
    assert.match(problemsFor({ words: undefined }).join(), /"words" is missing or empty/);
  });

  it('refuses a name that is more than a first name or initials', () => {
    for (const name of ['Ana Halimbawa', 'Ana H.', 'ana', 'A very long first name indeed', 'Ana, mother of Child A1', 'A.B.C.D.']) {
      assert.match(problemsFor({ name }).join(), /"name" must be a first name or initials only/, name);
    }
    assert.match(problemsFor({ name: '' }).join(), /"name" is missing or empty/);
  });

  it('refuses a date that is not a real YYYY-MM-DD date', () => {
    for (const approvedOn of ['2026-13-01', '2026-02-30', '01-12-2026', '2026-12-1', 'December 2026']) {
      assert.match(problemsFor({ approvedOn }).join(), /"approvedOn" must be a real date/, approvedOn);
    }
    assert.match(problemsFor({ approvedOn: '' }).join(), /"approvedOn" is missing or empty/);
  });

  it('refuses an approver that is not initials', () => {
    for (const approvedBy of ['Therapist One', 'ab', 'A', 'ABCDE', 'the SLP']) {
      assert.match(problemsFor({ approvedBy }).join(), /"approvedBy" must be the SLP's initials/, approvedBy);
    }
    assert.match(problemsFor({ approvedBy: '' }).join(), /"approvedBy" is missing or empty/);
  });

  it('refuses placeholder text and sample ids', () => {
    assert.match(problemsFor({ words: '[Parent’s own words]' }).join(), /"words" holds placeholder text/);
    assert.match(problemsFor({ name: '[First name or initials]' }).join(), /"name" holds placeholder text/);
    assert.match(problemsFor({ id: 'sample-1' }).join(), /the id starts with "sample"/);
    assert.match(problemsFor({ id: 'Sample2' }).join(), /the id starts with "sample"/);
    assert.match(problemsFor({ id: '' }).join(), /"id" is missing or empty/);
  });

  it('refuses the staging sample stories as they are written', () => {
    const sample = { id: 'sample-1', words: '[Parent’s own words, with written consent.]', name: '[First name or initials]', approvedOn: '', approvedBy: '' };
    assert.ok(storyProblems([sample]).length >= 5);
  });

  it('refuses a repeated id and any extra field (no consent record ID, no child detail)', () => {
    assert.match(storyProblems([good, good]).join(), /the id "story-1" is used twice/);
    assert.match(problemsFor({ consentRecordId: 'X-1' }).join(), /field "consentRecordId" is not allowed/);
    assert.match(problemsFor({ child: 'Child A1' }).join(), /field "child" is not allowed/);
  });
});
