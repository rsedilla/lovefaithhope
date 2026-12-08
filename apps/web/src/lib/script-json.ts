// Serialises data for an inline <script type="application/ld+json">. `<`, `>` and `&` become
// JSON unicode escapes, so the text can never close the tag or open a comment, and the JSON
// still parses to the same value. No imports: scripts/script-json.test.mjs loads this file
// directly with Node's type stripping.
export function scriptJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
