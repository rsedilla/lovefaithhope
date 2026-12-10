// What an entry in src/content/stories.json must look like before it can be built into the site (PRD FR-06;
// SKILL.md §1.8, §14.6, §14.17). This checks the shape only: that a story is real, consented and SLP-approved is
// the clinic's sign-off, which no script can prove. Used by stories.test.mjs (`npm test`, so CI fails on a bad entry).

const FIELDS = ['id', 'words', 'name', 'approvedOn', 'approvedBy'];

// A first name (one word, up to 20 letters) or initials ("M.R.", "MR", "M. R."). Never a full name.
const FIRST_NAME = /^\p{Lu}[\p{L}'’-]{1,19}$/u;
const INITIALS = /^\p{Lu}\.?(?: ?\p{Lu}\.?){0,2}$/u;
// The SLP's initials: 2 to 4 capital letters, with or without full stops.
const APPROVER = /^(?:\p{Lu}\.?){2,4}$/u;

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** Every problem found in the list, as plain sentences. An empty list of stories has none. */
export function storyProblems(stories) {
  if (!Array.isArray(stories)) return ['"stories" must be a list'];
  const problems = [];
  const seen = new Set();
  stories.forEach((s, i) => {
    const at = `story ${i + 1}`;
    if (s === null || typeof s !== 'object' || Array.isArray(s)) {
      problems.push(`${at}: must be an object`);
      return;
    }
    for (const key of Object.keys(s)) {
      if (!FIELDS.includes(key)) problems.push(`${at}: field "${key}" is not allowed (only ${FIELDS.join(', ')})`);
    }
    for (const key of FIELDS) {
      if (typeof s[key] !== 'string' || s[key].trim() === '') problems.push(`${at}: "${key}" is missing or empty`);
      else if (s[key] !== s[key].trim()) problems.push(`${at}: "${key}" has spaces at the start or end`);
      else if (s[key].includes('[')) problems.push(`${at}: "${key}" holds placeholder text ("[")`);
    }
    if (typeof s.id === 'string') {
      if (/^sample/i.test(s.id.trim())) problems.push(`${at}: the id starts with "sample"`);
      if (seen.has(s.id)) problems.push(`${at}: the id "${s.id}" is used twice`);
      seen.add(s.id);
    }
    if (typeof s.name === 'string' && s.name.trim() !== '' && !FIRST_NAME.test(s.name) && !INITIALS.test(s.name)) {
      problems.push(`${at}: "name" must be a first name or initials only`);
    }
    if (typeof s.approvedOn === 'string' && s.approvedOn.trim() !== '' && !isRealDate(s.approvedOn)) {
      problems.push(`${at}: "approvedOn" must be a real date written YYYY-MM-DD`);
    }
    if (typeof s.approvedBy === 'string' && s.approvedBy.trim() !== '' && !APPROVER.test(s.approvedBy)) {
      problems.push(`${at}: "approvedBy" must be the SLP's initials`);
    }
  });
  return problems;
}
