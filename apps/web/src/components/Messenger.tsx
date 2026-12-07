import type { ReactNode } from 'react';
import { CLINIC } from '@/content/clinic';

/** A link to the clinic's Facebook Messenger chat (FR-08). The m.me address is NEEDS CLINIC APPROVAL. */
export function MessengerLink({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <a className={className} href={CLINIC.messengerUrl} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
