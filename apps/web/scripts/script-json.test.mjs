import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scriptJson } from '../src/lib/script-json.ts';

test('scriptJson escapes characters that could end the script tag', () => {
  const out = scriptJson({ a: '</script><!-- & -->' });
  assert.ok(!out.includes('<'), out);
  assert.ok(!out.includes('>'), out);
  assert.ok(!out.includes('&'), out);
  assert.ok(out.includes('\\u003c/script\\u003e'), out);
});

test('scriptJson output parses back to the same value', () => {
  const data = { name: 'A & B <clinic>', list: [1, 'x'] };
  assert.deepEqual(JSON.parse(scriptJson(data)), data);
});
