import { CLINIC, SITE_URL } from '@/content/clinic';
import { scriptJson } from '@/lib/script-json';

// LocalBusiness structured data (PRD FR-15) with facts from the Brief only: no hours, no
// prices, no ratings or reviews, no email (its public use is NEEDS CLINIC APPROVAL).
// Rendered as JSON in a <script type="application/ld+json">; the post-build CSP step hashes
// inline scripts, and JSON-LD is data, not executed.
export function ClinicJsonLd() {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'MedicalClinic',
    name: CLINIC.name,
    url: SITE_URL,
    telephone: CLINIC.phoneE164,
    image: `${SITE_URL}/images/og-default.png`,
    logo: `${SITE_URL}/icons/icon-512.png`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: CLINIC.streetAddress,
      addressLocality: 'Binondo, Manila',
      addressRegion: 'Metro Manila',
      addressCountry: 'PH',
    },
    medicalSpecialty: 'SpeechPathology',
    sameAs: [CLINIC.facebookUrl],
  };
  return (
    <script
      type="application/ld+json"
      // Built from constants above; no user input. scriptJson escapes < > & so the JSON can't close the tag.
      dangerouslySetInnerHTML={{ __html: scriptJson(data) }}
    />
  );
}
