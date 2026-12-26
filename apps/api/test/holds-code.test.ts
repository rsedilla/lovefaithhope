import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { holdsCode } from './helpers.js';

// The check the log-privacy tests use for a six-digit code (CLAUDE.md case 14; SKILL.md §10.8): a leaked code is found in
// any form, and random values that hold the same digits by chance are not a leak.

const CODE = '918273';
const ID = '0197a420-1b2c-7d3e-8f40-5a6b7c8d9e0f';
const HASH = 'ab'.repeat(32);

describe('holdsCode()', () => {
  for (const leaked of [
    '{"code":"918273"}',
    '{"code":918273}',
    '?code=918273&x',
    'code%3D918273',
    '%22918273%22',
    'is%20918273',
    'code918273',
    '918273expired',
    'x_918273',
    '918273',
    `${ID}918273`,
    `918273${ID}`,
    `${ID}-918273`,
    `${HASH}918273`,
    `918273${HASH}`,
    '2026-12-26T04:20:14.477Z918273',
    '2026-12-26 04:20:14.477123+08918273',
    '2026-12-26T04:20:14.477918273Z',
    '04:20:14.918273',
    '{"txid": "7", "code": "918273"}',
    '{"id": 918273}',
    '{"sha256_12": "918273"}',
  ]) {
    it(`finds ${leaked}`, () => assert.equal(holdsCode(leaked, CODE), true));
  }

  for (const random of [
    '01918273-1b2c-7d3e-8f40-5a6b7c8d9e0f',
    '0197a420-1b2c-7d3e-8f40-5a918273ee0f',
    '%220197A420-1B2C-7D3E-8F40-5A918273EE0F%22',
    '{"time":"2026-12-26T04:20:14.918273Z"}',
    '["2026-12-26 04:20:14.918273+08","2026-12-26T04:20:14.918273+08:00")',
    `{"hash":"${'ab'.repeat(20)}918273${'c'.repeat(18)}"}`,
    `${'ab'.repeat(10)}918273${'c'.repeat(6)}`,
    '{"sha256_12": "ab918273cdef"}',
    '{"txid": "918273"}',
  ]) {
    it(`leaves ${random}`, () => {
      assert.ok(random.includes(CODE), 'the digits are really there');
      assert.equal(holdsCode(random, CODE), false);
    });
  }
});
