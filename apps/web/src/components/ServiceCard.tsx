import Link from 'next/link';
import type { Service } from '@/content/services';
import { Icon } from './Icon';

export function ModeTags({ service }: { service: Service }) {
  return (
    <div className="tags">
      {service.modes.map((m) =>
        m === 'online' ? (
          <span key={m} className="tag tag-online">
            <Icon name="video" />
            Online
          </span>
        ) : (
          <span key={m} className="tag tag-clinic">
            <Icon name="home" />
            {m === 'clinic-only' ? 'In clinic only' : 'In clinic'}
          </span>
        ),
      )}
      {service.note ? <span className="tag tag-note">{service.note}</span> : null}
    </div>
  );
}

/** Decorative age bar; the ages are also written as text next to it. */
export function AgeScale({ service, className }: { service: Service; className?: string }) {
  return (
    <div className={`scale${className ? ` ${className}` : ''}`} aria-hidden="true">
      <div className="scale-track">
        <div className={`scale-fill ${service.fillClass}`} />
      </div>
      <div className="scale-labels">
        <span>0</span>
        <span>5</span>
        <span>10</span>
        <span>15</span>
        <span>Adult</span>
      </div>
    </div>
  );
}

export function ServiceCard({
  service,
  hidden,
  match,
}: {
  service: Service;
  hidden?: boolean;
  match?: boolean;
}) {
  const href = `/services/${service.slug}`;
  return (
    <article className={`svc${match ? ' match' : ''}`} data-svc={service.key} hidden={hidden}>
      <h3>
        <Link href={href}>{service.name}</Link>
      </h3>
      <div className="ages">{service.ages}</div>
      <AgeScale service={service} />
      <p>{service.short}</p>
      <ModeTags service={service} />
      <Link className="more" href={href}>
        About {service.shortName}
      </Link>
    </article>
  );
}
