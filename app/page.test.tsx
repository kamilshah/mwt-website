import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage (REQ-HOME-001)', () => {
  it('renders Mercy Welfare Trust and official details without PII or UK addresses', () => {
    render(<HomePage />);

    // Check Trust name and mission overview
    expect(screen.getByRole('heading', { level: 1, name: /Mercy Welfare Trust/i })).toBeInTheDocument();
    expect(screen.getByText(/Supporting charitable welfare initiatives/i)).toBeInTheDocument();

    // Check canonical domain and sole email
    const domainLink = screen.getByRole('link', { name: /https:\/\/mercywelfaretrust\.com/i });
    expect(domainLink).toHaveAttribute('href', 'https://mercywelfaretrust.com');

    const emailLink = screen.getByRole('link', { name: /info@mercywelfaretrust\.com/i });
    expect(emailLink).toHaveAttribute('href', 'mailto:info@mercywelfaretrust.com');

    // Check temporary Google Sites checking preview note
    expect(screen.getByText(/sites\.google\.com via Google for Nonprofits/i)).toBeInTheDocument();

    // Ensure absence of UK street addresses, UK postcodes, or PII
    const bodyText = document.body.textContent || '';
    // Basic checks for UK postcode pattern (e.g. SW1A 1AA, M1 1AE) or common street terms
    expect(bodyText).not.toMatch(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i);
    expect(bodyText).not.toMatch(/street|road|avenue|lane|drive/i);
    expect(bodyText).not.toMatch(/phone|telephone|mobile|0\d{10}/i);
  });
});
```
