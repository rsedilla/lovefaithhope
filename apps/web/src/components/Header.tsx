'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { HeaderLogo } from './Logo';
import { ABOUT_LINKS, DESK_LINKS, MENU_HELP, MENU_SERVICES, cleanPath, isCurrent, type NavLink } from './nav';

function MenuList({ links, path }: { links: readonly NavLink[]; path: string }) {
  return (
    <ul>
      {links.map((l) => (
        <li key={l.href}>
          <Link href={l.href} aria-current={l.href === path ? 'page' : undefined}>
            {l.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Header() {
  const path = cleanPath(usePathname());
  const offline = path === '/offline';
  const [menuOpen, setMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const aboutBtn = useRef<HTMLButtonElement>(null);
  const aboutMenu = useRef<HTMLUListElement>(null);
  const aboutWrap = useRef<HTMLDivElement>(null);

  // Close both menus on navigation (state adjusted during render, not in an effect).
  const [shownPath, setShownPath] = useState(path);
  if (shownPath !== path) {
    setShownPath(path);
    setMenuOpen(false);
    setAboutOpen(false);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (aboutOpen) {
        setAboutOpen(false);
        aboutBtn.current?.focus();
      }
      if (menuOpen) {
        setMenuOpen(false);
        menuBtn.current?.focus();
      }
    }
    function onClick(e: MouseEvent) {
      if (aboutOpen && aboutWrap.current && !aboutWrap.current.contains(e.target as Node)) {
        setAboutOpen(false);
      }
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, [aboutOpen, menuOpen]);

  useEffect(() => {
    if (aboutOpen) aboutMenu.current?.querySelector('a')?.focus();
  }, [aboutOpen]);

  const aboutCurrent = ABOUT_LINKS.some((l) => l.href === path);

  return (
    <header className="topbar">
      <div className="wrap bar">
        <HeaderLogo />
        {offline ? null : (
          <>
            <nav className="nav-desk" aria-label="Main">
              <Link href="/services" aria-current={isCurrent('/services', path) ? 'page' : undefined}>
                Services
              </Link>
              <div className="dd" ref={aboutWrap}>
                <button
                  ref={aboutBtn}
                  className={`dd-btn${aboutCurrent ? ' current' : ''}`}
                  type="button"
                  aria-expanded={aboutOpen}
                  aria-controls="dd-about"
                  onClick={() => setAboutOpen((o) => !o)}
                >
                  About us
                  <Icon name="chev" />
                </button>
                <ul className="dd-menu" id="dd-about" ref={aboutMenu} hidden={!aboutOpen}>
                  {ABOUT_LINKS.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} aria-current={l.href === path ? 'page' : undefined}>
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
              {DESK_LINKS.map((l) => (
                <Link key={l.href} href={l.href} aria-current={isCurrent(l.href, path) ? 'page' : undefined}>
                  {l.label}
                </Link>
              ))}
              <Link className="btn btn-primary" href="/request">
                Request an assessment
              </Link>
            </nav>
            <button
              ref={menuBtn}
              className="icon-btn menu-btn"
              type="button"
              aria-expanded={menuOpen}
              aria-controls="m-menu"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon name={menuOpen ? 'x' : 'menu'} />
              <span>{menuOpen ? 'Close' : 'Menu'}</span>
            </button>
          </>
        )}
      </div>
      {offline ? null : (
        <nav className="m-menu" id="m-menu" aria-label="Main" hidden={!menuOpen}>
          <div className="wrap">
            <h2>Services</h2>
            <MenuList links={MENU_SERVICES} path={path} />
            <h2>About us</h2>
            <MenuList links={ABOUT_LINKS} path={path} />
            <h2>Help</h2>
            <MenuList links={MENU_HELP} path={path} />
            <Link className="btn btn-primary btn-block" href="/request">
              Request an assessment
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
