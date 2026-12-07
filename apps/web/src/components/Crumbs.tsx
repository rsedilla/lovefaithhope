import Link from 'next/link';
import type { ReactNode } from 'react';

export interface Crumb {
  readonly label: string;
  readonly href?: string;
}

/** Breadcrumb trail. The last item is the current page. */
export function Crumbs({ items }: { items: readonly Crumb[] }) {
  const all: readonly Crumb[] = [{ label: 'Home', href: '/' }, ...items];
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        {all.map((c, i) => (
          <li key={c.label}>
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            {c.href && i < all.length - 1 ? (
              <Link href={c.href}>{c.label}</Link>
            ) : (
              <span aria-current={i === all.length - 1 ? 'page' : undefined}>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PageHead({
  crumbs,
  title,
  lede,
  children,
}: {
  crumbs: readonly Crumb[];
  title: string;
  lede?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="wrap page-head">
      <Crumbs items={crumbs} />
      <h1 tabIndex={-1}>{title}</h1>
      {lede ? <p className="lede">{lede}</p> : null}
      {children}
    </div>
  );
}

