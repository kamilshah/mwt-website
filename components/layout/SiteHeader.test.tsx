import { fireEvent, render, screen, within } from '@testing-library/react';
import SiteHeader from './SiteHeader';
import { PROJECT_FUNDS } from '@/lib/content/catalog';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

describe('SiteHeader', () => {
  it('shows the local logo linking home, and the main navigation', () => {
    render(<SiteHeader />);
    const logo = screen.getByRole('img', { name: 'Mercy Welfare Trust logo' });
    expect(logo.getAttribute('src')).toContain('mwt-logo.png');
    expect(logo.closest('a')).toHaveAttribute('href', '/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    for (const name of ['About us', 'Gift Aid', 'Contact us', 'Donate']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
  });

  it('lists every project in a Projects dropdown, closed until opened', () => {
    render(<SiteHeader />);
    const trigger = screen.getByRole('button', { name: 'Projects' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    const panel = document.getElementById(trigger.getAttribute('aria-controls')!)!;
    expect(panel).not.toBeVisible();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toBeVisible();
    expect(within(panel).getByRole('link', { name: 'Madinah Project' })).toHaveAttribute('href', expect.stringMatching(/^\/product\/madinah-project\/?$/));
    expect(within(panel).getByRole('link', { name: /All projects/ })).toHaveAttribute('href', expect.stringMatching(/^\/our-projects\/?$/));
    expect(within(panel).queryByRole('link', { name: 'Zakat' })).toBeNull();
    expect(within(panel).getAllByRole('link')).toHaveLength(PROJECT_FUNDS.length + 1); // every project + "All projects"

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('only one dropdown is open at a time', () => {
    render(<SiteHeader />);
    const projects = screen.getByRole('button', { name: 'Projects' });
    const guides = screen.getByRole('button', { name: 'Giving guides' });
    fireEvent.click(projects);
    fireEvent.click(guides);
    expect(projects).toHaveAttribute('aria-expanded', 'false');
    expect(guides).toHaveAttribute('aria-expanded', 'true');
  });

  it('Escape returns focus to the dropdown button instead of leaving it on a hidden link', () => {
    render(<SiteHeader />);
    const trigger = screen.getByRole('button', { name: 'Projects' });
    fireEvent.click(trigger);
    const panel = document.getElementById(trigger.getAttribute('aria-controls')!)!;
    const link = within(panel).getAllByRole('link')[0]!;
    link.focus();
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('Escape in the open small-screen menu closes it and returns focus to the Menu button', () => {
    render(<SiteHeader />);
    const menu = screen.getByRole('button', { name: 'Menu' });
    fireEvent.click(menu);
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    const link = screen.getByRole('link', { name: /All projects/ });
    link.focus();
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
  });

  it('Escape outside the navigation closes it without moving focus', () => {
    render(
      <>
        <SiteHeader />
        <input aria-label="Elsewhere" />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    const elsewhere = screen.getByRole('textbox', { name: 'Elsewhere' });
    elsewhere.focus();
    fireEvent.keyDown(elsewhere, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Projects' })).toHaveAttribute('aria-expanded', 'false');
    expect(elsewhere).toHaveFocus();
  });

  it('has a menu button for small screens', () => {
    render(<SiteHeader />);
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
  });
});
