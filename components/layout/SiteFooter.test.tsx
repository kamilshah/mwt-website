import { render, screen } from '@testing-library/react';
import SiteFooter from './SiteFooter';

describe('SiteFooter - REQ-HOME-001', () => {
  it('shows the charity number, canonical domain and contact email', () => {
    render(<SiteFooter />);

    expect(screen.getByText(/uk registered charity 1147907/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'mercywelfaretrust.com' })).toHaveAttribute(
      'href',
      'https://mercywelfaretrust.com',
    );
    expect(screen.getByRole('link', { name: 'info@mercywelfaretrust.com' })).toHaveAttribute(
      'href',
      'mailto:info@mercywelfaretrust.com',
    );
  });

  // T-136: the live site gets the link when its staff pages are set up.
  it('links to the staff sign-in on test addresses only', async () => {
    const { unmount } = render(<SiteFooter />);
    expect(screen.queryByRole('link', { name: 'Staff sign in' })).toBeNull();
    unmount();
    vi.stubGlobal('location', { ...window.location, hostname: 'mwt-website-test.pages.dev' });
    render(<SiteFooter />);
    expect(await screen.findByRole('link', { name: 'Staff sign in' })).toHaveAttribute('href', '/staff/');
    vi.unstubAllGlobals();
  });

  it('contains no UK postcode, street address or phone number', () => {
    render(<SiteFooter />);
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i);
    expect(text).not.toMatch(/\d{1,4}\s+\w+(\s+\w+)?\s+(street|road|lane|avenue)\b/i);
    expect(text).not.toMatch(/\b(phone|telephone|mobile)\s*:/i);
  });
});
