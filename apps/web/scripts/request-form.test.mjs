import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clientErrors, errorsAfterChange, furthestStep, hasAnswers, readAnswer, unsettledAfter } from '../src/lib/request-form.ts';

const EMPTY = { who: '', age: '', service: '', mode: '', name: '', phone: '', email: '', message: '', consent: false, website: '' };
const STEP1 = { ...EMPTY, who: 'child', age: '3-5', service: 'speech', mode: 'online' };
const FULL = { ...STEP1, name: 'Ana Halimbawa', phone: '0917 123 4567', email: 'ana@example.invalid', consent: true };
const problem = (status, code) => ({ type: 'about:blank', title: 'x', status, code });

describe('request form answers', () => {
  it('a step opens only when the ones before it are complete', () => {
    assert.equal(furthestStep(EMPTY), 1);
    assert.equal(furthestStep(STEP1), 2);
    assert.equal(furthestStep({ ...FULL, consent: false }), 3);
    assert.equal(furthestStep(FULL), 3);
    assert.equal(furthestStep({ ...FULL, age: '' }), 1);
    assert.deepEqual(clientErrors(FULL), []);
  });

  it('a corrected answer drops its own error only, and a change never adds one', () => {
    const shown = ['who', 'age', 'service', 'mode'];
    assert.deepEqual(errorsAfterChange(shown, 'service', { ...EMPTY, service: 'aac' }), ['who', 'age', 'mode']);
    assert.deepEqual(errorsAfterChange(['phone'], 'phone', { ...FULL, phone: '0917' }), ['phone']);
    assert.deepEqual(errorsAfterChange([], 'phone', { ...FULL, phone: '0' }), []);
    // A field only the API refused passes our own check, so any change to it drops the error.
    assert.deepEqual(errorsAfterChange(['email'], 'name', FULL), ['email']);
    assert.deepEqual(errorsAfterChange(['email'], 'email', FULL), []);
  });

  it('the honeypot does not count as an answer', () => {
    assert.equal(hasAnswers(EMPTY), false);
    assert.equal(hasAnswers({ ...EMPTY, website: 'x' }), false);
    assert.equal(hasAnswers({ ...EMPTY, message: 'x' }), true);
  });
});

describe('what an answer to a send means (SKILL.md §8.17, §15.9)', () => {
  it('only our API\'s own "received" is a sent request', () => {
    assert.equal(readAnswer(202, { status: 'received' }, false), 'sent');
    assert.equal(readAnswer(202, { status: 'received' }, true), 'sent');
    assert.equal(readAnswer(202, undefined, false), 'unclear');
    assert.equal(readAnswer(200, { status: 'received' }, false), 'unclear');
  });

  it('certain refusals keep their own text', () => {
    assert.equal(readAnswer(503, problem(503, 'send_failed'), false), 'general');
    assert.equal(readAnswer(429, problem(429, 'rate_limited'), false), 'busy');
    assert.equal(readAnswer(400, problem(400, 'validation_failed'), false), 'fields');
  });

  it('anything else is unknown, never "wasn\'t sent"', () => {
    assert.equal(readAnswer(409, problem(409, 'request_in_progress'), false), 'slow');
    for (const [status, body] of [
      [500, problem(500, 'internal_error')],
      [502, '<h1>Bad gateway</h1>'],
      [502, problem(502, 'api_unreachable')],
      [503, undefined],
      [503, { code: 'send_failed' }], // not our API's shape
      [429, '<h1>Slow down</h1>'],
      [418, problem(418, 'a_new_code')],
    ]) {
      assert.equal(readAnswer(status, body, false), 'unclear', `${status}`);
    }
  });

  it('a later refusal does not settle an earlier try; refused answers still show their errors', () => {
    assert.equal(readAnswer(503, problem(503, 'send_failed'), true), 'unclear');
    assert.equal(readAnswer(429, problem(429, 'rate_limited'), true), 'limited');
    assert.equal(readAnswer(400, problem(400, 'validation_failed'), true), 'fields');
  });

  it('an earlier try stays unsettled through changed answers and refusals, until a send succeeds', () => {
    let unsettled = unsettledAfter(false, readAnswer(502, '<h1>Bad gateway</h1>', false));
    assert.equal(unsettled, true);
    for (const [status, code, shown] of [
      [400, 'validation_failed', 'fields'],
      [429, 'rate_limited', 'limited'],
      [503, 'send_failed', 'unclear'],
    ]) {
      const result = readAnswer(status, problem(status, code), unsettled);
      assert.equal(result, shown);
      unsettled = unsettledAfter(unsettled, result);
      assert.equal(unsettled, true, code);
    }
    assert.equal(unsettledAfter(true, 'sent'), false);
    // With no earlier unknown try, a plain refusal leaves nothing open.
    for (const plain of ['fields', 'busy', 'general']) assert.equal(unsettledAfter(false, plain), false);
  });
});
