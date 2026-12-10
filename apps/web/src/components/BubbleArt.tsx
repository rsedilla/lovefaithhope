// Decorative drawings ported from the Launch 1 mockup. Colours are @theme tokens via fill-* utilities.

/** 404 speech bubbles ("Naku! Saan?"), decorative. */
export function BubbleArt() {
  return (
    <svg className="bubble-art" viewBox="0 0 150 100" aria-hidden="true">
      <path className="fill-blush" d="M20 10h90a18 18 0 0 1 0 36H70l-12 14-3-14H20a18 18 0 0 1 0-36z" />
      <text className="fill-navy bubble-text" x="65" y="35" textAnchor="middle" fontSize="20">
        Naku!
      </text>
      <path className="fill-peach" d="M60 58h66a14 14 0 0 1 0 28h-8l2 10-12-10H60a14 14 0 0 1 0-28z" />
      <text className="fill-navy bubble-text" x="93" y="77" textAnchor="middle" fontSize="16">
        Saan?
      </text>
    </svg>
  );
}
