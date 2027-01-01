import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { MessengerLink } from '@/components/Messenger';
import { AgeScale, ModeTags } from '@/components/ServiceCard';
import { pageMetadata } from '@/content/seo';
import { SERVICES, serviceBySlug } from '@/content/services';

// One page per service, built from one data file (content/services.tsx). Removed services
// (the group services, SKILL.md §5.30) get no page, so their old addresses show the 404 page.
export const dynamicParams = false;

export function generateStaticParams() {
  return SERVICES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return pageMetadata(`/services/${slug}`);
}

export default async function ServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const service = serviceBySlug(slug);
  if (!service) notFound();
  const clinicOnly = service.modes.includes('clinic-only');
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Services', href: '/services' }, { label: service.name }]}
        title={service.name}
        lede={
          <>
            {service.lede} <Flag kind="slp" />
          </>
        }
      >
        <ModeTags service={service} />
      </PageHead>
      <div className="wrap page-body cols2">
        <div className="prose">{service.body}</div>
        <aside className="aside-card" aria-labelledby="glance-h">
          <h2 id="glance-h">At a glance</h2>
          <dl>
            <div>
              <dt>Ages</dt>
              <dd>
                {service.ages} <Flag kind="slp" note="ages and modes" />
              </dd>
              <AgeScale service={service} className="mt-2" />
            </div>
            <div>
              <dt>Where</dt>
              <dd>{clinicOnly ? 'Face-to-face in Binondo only' : 'Online (Zoom) or face-to-face in Binondo'}</dd>
            </div>
            <div>
              <dt>Session length</dt>
              <dd>
                60 minutes <Flag kind="slp" />
              </dd>
            </div>
            <div>
              <dt>First step</dt>
              <dd>
                {service.first} <Flag kind="slp" />
              </dd>
            </div>
            <div>
              <dt>Fees</dt>
              <dd>
                <Link href="/fees">Emailed to you after you send a request</Link> <Flag kind="clinic" />
              </dd>
            </div>
          </dl>
          <Link className="btn btn-primary btn-block" href={`/request?service=${service.key}`}>
            {service.cta}
          </Link>
          <MessengerLink className="alt">Ask a question on Messenger</MessengerLink>
        </aside>
      </div>
    </>
  );
}
