// Home hero illustration (concept v3), ported from the mockup. Colours are @theme tokens
// via fill-*/stroke-* utilities; the skin, hair and ball colours are illustration-only tokens.
export function HeroArt() {
  return (
    <div className="hero-art">
      <div className="mat" aria-hidden="true" />
      <svg
        viewBox="0 0 360 190"
        preserveAspectRatio="xMidYMax meet"
        role="img"
        aria-label="Illustration: a lola, a child and a parent sit together on a woven banig mat inside a soft house shape. The child points at a ball and says Bola! (Ball!). The parent answers Malaking pulang bola! (A big red ball!)."
      >
        <path className="fill-mist" opacity=".7" d="M14 152V98Q14 92 19 89L174 22Q180 19 186 22L341 89Q346 92 346 98V152Z" />
        <path className="fill-peach" d="M60 64s-9-5.5-9-11a4.6 4.6 0 0 1 9-2 4.6 4.6 0 0 1 9 2c0 5.5-9 11-9 11z" />
        <path className="fill-sage" d="M30 178v-34a30 30 0 0 1 60 0v34z" />
        <circle className="fill-art-skin-1" cx="60" cy="98" r="16" />
        <path className="fill-art-grey" d="M44 96a16 16 0 0 1 32 0c-4-5-10-7-16-7s-12 2-16 7z" />
        <circle className="fill-art-grey" cx="60" cy="80" r="7" />
        <circle className="stroke-art-line" cx="54" cy="98" r="4" fill="none" strokeWidth="1.6" />
        <circle className="stroke-art-line" cx="66" cy="98" r="4" fill="none" strokeWidth="1.6" />
        <path className="stroke-art-line" d="M58 98h4M55 106q5 4 10 0" fill="none" strokeWidth="1.8" strokeLinecap="round" />
        <circle className="fill-art-skin-1" cx="54" cy="142" r="6" />
        <circle className="fill-art-skin-1" cx="65" cy="139" r="6" />
        <path className="fill-peach" d="M126 178v-18a20 20 0 0 1 40 0v18z" />
        <path className="stroke-art-skin-2" d="M162 158l16 8" strokeWidth="7" strokeLinecap="round" />
        <circle className="fill-art-skin-2" cx="146" cy="126" r="14" />
        <path className="fill-art-hair" d="M132 124a14 14 0 0 1 28 0c-5-4-9-5-14-5s-9 1-14 5z" />
        <path className="stroke-art-line" d="M141 131q5 4 10 0" fill="none" strokeWidth="1.8" strokeLinecap="round" />
        <circle className="fill-art-ball" cx="192" cy="167" r="11" />
        <path className="stroke-white" d="M184 162a11 11 0 0 1 14-3" fill="none" strokeWidth="2.5" strokeLinecap="round" opacity=".75" />
        <path className="stroke-art-skin-3" d="M240 150l-26 12" strokeWidth="8" strokeLinecap="round" />
        <path className="fill-navy" d="M238 178v-38a32 32 0 0 1 64 0v38z" />
        <rect className="fill-art-hair" x="250" y="84" width="7" height="24" rx="3.5" />
        <rect className="fill-art-hair" x="283" y="84" width="7" height="24" rx="3.5" />
        <circle className="fill-art-skin-3" cx="270" cy="88" r="19" />
        <path className="fill-art-hair" d="M251 88a19 19 0 0 1 38 0c-6-6-13-8-19-8s-13 2-19 8z" />
        <path className="stroke-art-line" d="M264 95q6 5 12 0" fill="none" strokeWidth="1.8" strokeLinecap="round" />
        <path className="fill-blush" d="M122 62h48a18 18 0 0 1 0 36h-12l-4 12-9-12h-23a18 18 0 0 1 0-36z" />
        <text className="fill-navy bubble-text" x="146" y="86" textAnchor="middle" fontSize="19" lang="fil">
          Bola!
        </text>
        <path className="fill-peach" d="M137 10h170a19 19 0 0 1 0 38h-38l-10 11-3-11h-119a19 19 0 0 1 0-38z" />
        <text className="fill-navy bubble-text" x="222" y="34" textAnchor="middle" fontSize="16" lang="fil">
          Malaking pulang bola!
        </text>
      </svg>
    </div>
  );
}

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
