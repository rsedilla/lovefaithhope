import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { MessengerLink } from '@/components/Messenger';
import { ServiceCard } from '@/components/ServiceCard';
import { pageMetadata } from '@/content/seo';
import { SERVICES } from '@/content/services';

export const metadata = pageMetadata('/services');

// Services overview, option A "cards" (owner's choice 2026-12-05).
export default function ServicesPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Services' }]}
        title="Our services"
        lede={
          <>
            Three services for children, teens and adults. Most new clients start with an Initial Assessment, so the
            therapist can help you choose. For AAC, an AAC screening comes first. <Flag kind="slp" />
          </>
        }
      />
      <div className="wrap page-body">
        <div className="callout info">
          <Icon name="info" />
          <div>
            <p>
              <b>Not sure which one?</b> That&apos;s normal. Pick &quot;Not sure yet&quot; on the request form, or{' '}
              <Link href="/#who-h">use the picker on the home page</Link>.
            </p>
          </div>
        </div>
        <div className="services">
          {SERVICES.map((s) => (
            <ServiceCard key={s.key} service={s} detail />
          ))}
        </div>
        <p className="svc-flag">
          <Flag kind="slp" note="ages and modes" />
        </p>
        <div className="callout info mt-5">
          <Icon name="info" />
          <div>
            <p>
              <b>For adults:</b> right now, our service for adults is AAC, which starts with a screening. If
              you&apos;re asking about something else, <MessengerLink>message us</MessengerLink> and we&apos;ll tell you
              if we can help. <Flag kind="slp" />
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
