import Link from 'next/link';

/** The clinic's official logo file (design/brand/logo-original.png), cropped to the house mark in the header. */
export function HeaderLogo() {
  return (
    <Link className="logo" href="/" aria-label="Love Faith Hope Speech Therapy e-Clinic, home">
      <span className="logo-mark" aria-hidden="true">
        <img src="/images/logo.png" alt="" width={389} height={315} />
      </span>
      <span className="logo-word" aria-hidden="true">
        <b>
          <span className="w1">Love</span> <span className="w2">Faith</span> <span className="w3">Hope</span>
        </b>
        <span className="tl">Speech Therapy e-Clinic</span>
      </span>
    </Link>
  );
}

export function FooterLogo() {
  return (
    <Link className="logo-full" href="/" aria-label="Love Faith Hope Speech Therapy e-Clinic, home">
      <img src="/images/logo.png" alt="" width={389} height={315} />
    </Link>
  );
}
