'use client';
// Main navigation with "Projects" and "Giving guides" dropdowns and a mobile menu.
// Disclosure pattern (buttons with aria-expanded, plain links inside), not an ARIA menu.
// Closes on Escape, on a click outside, and after navigating to another page.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

export type NavLink = { href: string; label: string };
export type NavGroup = { label: string; links: NavLink[]; all?: NavLink };
export type NavItem = NavLink | NavGroup;

const isGroup = (item: NavItem): item is NavGroup => 'links' in item;

export default function SiteNav({ items, donate }: { items: NavItem[]; donate: NavLink }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const id = useId();

  // Close everything after a page change ("adjust state while rendering" pattern).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setMenuOpen(false);
    setOpenGroup(null);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      // Closing hides the focused link, so move focus to the button that opened what is closing: the menu
      // button on small screens, otherwise the dropdown's button (WCAG 2.4.3, 2.4.7).
      const nav = navRef.current;
      const active = document.activeElement;
      if (nav && active && nav.contains(active)) {
        const owner = [...nav.querySelectorAll<HTMLButtonElement>('button[aria-expanded="true"]')].find((button) =>
          document.getElementById(button.getAttribute('aria-controls') ?? '')?.contains(active),
        );
        owner?.focus();
      }
      setOpenGroup(null);
      setMenuOpen(false);
    }
    function onClick(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenGroup(null);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, []);

  const isCurrent = (href: string) => pathname === href || pathname === href.replace(/\/$/, '');

  return (
    <nav aria-label="Main" className="site-nav" ref={navRef}>
      <button
        type="button"
        className="site-nav__toggle"
        aria-expanded={menuOpen}
        aria-controls={`${id}-menu`}
        onClick={() => setMenuOpen((v) => !v)}
      >
        <span className="site-nav__toggle-icon" aria-hidden="true" />
        Menu
      </button>
      <ul id={`${id}-menu`} className="site-nav__list" data-open={menuOpen ? 'true' : 'false'}>
        {items.map((item) =>
          isGroup(item) ? (
            <li key={item.label} className="site-nav__group">
              <button
                type="button"
                className="site-nav__link site-nav__trigger"
                aria-expanded={openGroup === item.label}
                aria-controls={`${id}-${item.label}`}
                onClick={() => setOpenGroup((g) => (g === item.label ? null : item.label))}
              >
                {item.label}
                <span className="site-nav__chevron" aria-hidden="true" />
              </button>
              <div id={`${id}-${item.label}`} className="site-nav__panel" hidden={openGroup !== item.label}>
                <ul className="site-nav__sublist">
                  {item.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} aria-current={isCurrent(link.href) ? 'page' : undefined}>
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
                {item.all ? (
                  <Link href={item.all.href} className="site-nav__all">
                    {item.all.label} <span aria-hidden="true">→</span>
                  </Link>
                ) : null}
              </div>
            </li>
          ) : (
            <li key={item.href}>
              <Link href={item.href} className="site-nav__link" aria-current={isCurrent(item.href) ? 'page' : undefined}>
                {item.label}
              </Link>
            </li>
          ),
        )}
        <li className="site-nav__cta">
          <Link href={donate.href} className="button button--gold">
            {donate.label}
          </Link>
        </li>
      </ul>
    </nav>
  );
}
