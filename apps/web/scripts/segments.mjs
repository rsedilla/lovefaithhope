// Next 16's static export writes route-segment prefetch files in folders
// ("contact/__next.contact/__PAGE__.txt"), but the browser asks for a dotted name
// ("contact/__next.contact.__PAGE__.txt"). postbuild-segments.mjs writes copies under the
// requested names, so prefetches work on any static server without a rewrite rule.

/** "contact/__next.contact/__PAGE__.txt" -> "contact/__next.contact.__PAGE__.txt"; else null. */
export function dottedName(rel) {
  const parts = rel.split(/[\\/]/);
  const at = parts.findIndex((p) => p.startsWith('__next.'));
  if (at < 0 || at === parts.length - 1) return null;
  return [...parts.slice(0, at), parts.slice(at).join('.')].join('/');
}
