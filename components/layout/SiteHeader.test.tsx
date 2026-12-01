import { render, screen } from '@testing-library/react';
import SiteHeader from './SiteHeader';

describe('SiteHeader', () => {
  it('shows the local logo linking home, and the main navigation', () => {
    render(<SiteHeader />);
    const logo = screen.getByRole('img', { name: 'Mercy Welfare Trust logo' });
    expect(logo.getAttribute('src')).toContain('mwt-logo.png');
    expect(logo.closest('a')).toHaveAttribute('href', '/');
    for (const name of ['About us', 'Donate', 'Gift Aid', 'Contact us']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
  });
});
