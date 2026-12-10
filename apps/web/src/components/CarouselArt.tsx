// The four hero carousel placeholder drawings (design/emc-style/notes.md "Hero carousel", spec F4). No real
// photos and no stock people posing as the clinic: each drawing stays until the clinic supplies its photo
// (NEEDS CLINIC APPROVAL). Colours are @theme tokens through fill-* utilities; the art-* tints are
// illustration-only. Each drawing carries its own alt text (role="img").

export function ArtRoom() {
  return (
    <svg viewBox="0 0 520 390" role="img" aria-label="Placeholder drawing of a therapy room: a small table, two small chairs and a shelf of toys. A photo of the clinic room will replace it.">
      <rect className="fill-art-bg" width="520" height="390" />
      <rect className="fill-white" x="300" y="56" width="170" height="124" rx="12" opacity=".75" />
      <path className="stroke-art-house" d="M385 56v124M300 118h170" strokeWidth="6" />
      <rect className="fill-art-floor" x="0" y="318" width="520" height="72" />
      <rect className="fill-art-house" x="44" y="104" width="176" height="214" rx="12" />
      <path className="stroke-white" d="M44 174h176M44 244h176" strokeWidth="6" opacity=".7" />
      <rect className="fill-peach" x="62" y="134" width="34" height="34" rx="6" />
      <rect className="fill-sage" x="104" y="140" width="28" height="28" rx="6" />
      <circle className="fill-blush" cx="166" cy="152" r="17" />
      <rect className="fill-art-blue" x="62" y="206" width="56" height="34" rx="6" />
      <path className="fill-peach" d="M140 240l20-34 20 34z" />
      <rect className="fill-blush" x="70" y="272" width="44" height="42" rx="6" />
      <rect className="fill-sage" x="128" y="282" width="70" height="32" rx="6" />
      <rect className="fill-sage" x="250" y="252" width="200" height="16" rx="8" />
      <rect className="fill-sage" x="266" y="266" width="10" height="56" />
      <rect className="fill-sage" x="424" y="266" width="10" height="56" />
      <rect className="fill-navy" x="226" y="276" width="44" height="10" rx="5" />
      <rect className="fill-navy" x="232" y="286" width="8" height="34" />
      <rect className="fill-navy" x="256" y="286" width="8" height="34" />
      <rect className="fill-navy" x="430" y="276" width="44" height="10" rx="5" />
      <rect className="fill-navy" x="436" y="286" width="8" height="34" />
      <rect className="fill-navy" x="460" y="286" width="8" height="34" />
      <circle className="fill-art-ball" cx="330" cy="240" r="12" />
      <rect className="fill-peach" x="360" y="230" width="40" height="22" rx="4" />
    </svg>
  );
}

export function ArtOnline() {
  return (
    <svg viewBox="0 0 520 390" role="img" aria-label="Placeholder drawing of a laptop showing a video call with two people. A photo of an online session will replace it.">
      <rect className="fill-art-bg" width="520" height="390" />
      <rect className="fill-art-floor" x="0" y="318" width="520" height="72" />
      <rect className="fill-navy" x="100" y="70" width="320" height="210" rx="16" />
      <rect className="fill-cream" x="116" y="86" width="288" height="178" rx="8" />
      <rect className="fill-art-house" x="128" y="98" width="128" height="154" rx="10" />
      <circle className="fill-art-skin-4" cx="192" cy="160" r="24" />
      <path className="fill-art-hair" d="M168 156a24 24 0 0 1 48 0z" />
      <path className="fill-sage" d="M150 252c0-38 18-58 42-58s42 20 42 58z" />
      <rect className="fill-art-floor" x="264" y="98" width="128" height="154" rx="10" />
      <circle className="fill-art-skin-5" cx="328" cy="164" r="22" />
      <path className="fill-art-hair" d="M306 160a22 22 0 0 1 44 0z" />
      <path className="fill-peach" d="M290 252c0-36 17-56 38-56s38 20 38 56z" />
      <path className="fill-sage" d="M70 280h380l26 30H44z" />
      <circle className="fill-peach" cx="430" cy="110" r="30" />
      <path className="stroke-navy" d="M418 110l8 8 16-16" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ArtCoaching() {
  return (
    <svg viewBox="0 0 520 390" role="img" aria-label="Placeholder drawing: a grandparent, a child and a parent talking about a ball at home. A consented photo of Parent Coaching may replace it.">
      <rect className="fill-art-bg" width="520" height="390" />
      <path className="fill-art-house" d="M50 210 L260 78 L470 210 V390 H50Z" />
      <rect className="fill-art-floor" x="0" y="340" width="520" height="50" />
      <circle className="fill-art-skin-4" cx="140" cy="232" r="28" />
      <path className="fill-art-grey" d="M112 226a28 28 0 0 1 56 0z" />
      <path className="fill-sage" d="M88 360c0-52 22-84 52-84s52 32 52 84z" />
      <circle className="fill-art-skin-5" cx="262" cy="270" r="21" />
      <path className="fill-art-hair" d="M241 266a21 21 0 0 1 42 0z" />
      <path className="fill-peach" d="M228 362c0-40 15-64 34-64s34 24 34 64z" />
      <circle className="fill-art-ball" cx="316" cy="346" r="15" />
      <circle className="fill-art-skin-4" cx="384" cy="216" r="28" />
      <path className="fill-art-hair" d="M356 214a28 28 0 0 1 56 0z" />
      <path className="fill-navy" d="M330 362c0-62 24-98 54-98s54 36 54 98z" />
      <rect className="fill-peach" x="296" y="56" width="200" height="56" rx="28" />
      <path className="fill-peach" d="M372 110l10 20 8-20z" />
      <text className="fill-navy bubble-text" x="396" y="92" textAnchor="middle" fontSize="22" lang="fil">
        Malaking bola!
      </text>
      <rect className="fill-blush" x="200" y="150" width="112" height="52" rx="26" />
      <path className="fill-blush" d="M248 200l8 18 8-18z" />
      <text className="fill-navy bubble-text" x="256" y="184" textAnchor="middle" fontSize="22" lang="fil">
        Bola!
      </text>
    </svg>
  );
}

export function ArtAac() {
  return (
    <svg viewBox="0 0 520 390" role="img" aria-label="Placeholder drawing of a tablet showing a grid of picture buttons for communication. A photo of an AAC device will replace it.">
      <rect className="fill-art-bg" width="520" height="390" />
      <rect className="fill-art-floor" x="0" y="318" width="520" height="72" />
      <rect className="fill-navy" x="136" y="40" width="248" height="300" rx="24" />
      <rect className="fill-cream" x="152" y="58" width="216" height="252" rx="10" />
      <rect className="fill-mist" x="164" y="70" width="92" height="70" rx="10" />
      <circle className="fill-art-blue" cx="210" cy="105" r="20" />
      <rect className="fill-blush" x="264" y="70" width="92" height="70" rx="10" />
      <path className="fill-art-ball" d="M310 122s-22-13-22-29a12 12 0 0 1 22-7 12 12 0 0 1 22 7c0 16-22 29-22 29z" />
      <rect className="fill-blush" x="164" y="148" width="92" height="70" rx="10" />
      <path className="fill-peach" d="M186 204l24-40 24 40z" />
      <rect className="fill-mist" x="264" y="148" width="92" height="70" rx="10" />
      <path className="fill-sage" d="M286 188l24-20 24 20v18h-48z" />
      <rect className="fill-mist" x="164" y="226" width="92" height="70" rx="10" />
      <rect className="fill-sage" x="190" y="244" width="40" height="34" rx="6" />
      <rect className="fill-blush" x="264" y="226" width="92" height="70" rx="10" />
      <circle className="fill-peach" cx="310" cy="261" r="18" />
      <circle className="fill-cream" cx="260" cy="326" r="6" />
    </svg>
  );
}
