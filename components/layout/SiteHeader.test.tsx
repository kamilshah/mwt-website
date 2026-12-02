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

  it('has a menu button for small screens', () => {
    render(<SiteHeader />);
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
  });
});
