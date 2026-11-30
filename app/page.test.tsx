import { render, screen } from '@testing-library/react';
import HomePage from './page';
import '@testing-library/jest-dom';

describe('REQ-HOME-001: Simple homepage for Mercy Welfare Trust', () => {
  it('renders Mercy Welfare Trust name, mission, canonical domain, contact email, and google sites preview note', () => {
    render(<HomePage />);

    // Check name and mission
    expect(screen.getByRole('heading', { level: 1, name: /mercy welfare trust/i })).toBeInTheDocument();
    expect(screen.getByText(/supporting charitable welfare initiatives/i)).toBeInTheDocument();

    // Check canonical domain and contact email
    expect(screen.getByText(/https:\/\/mercywelfaretrust\.com/i)).toBeInTheDocument();
    expect(screen.getByText(/info@mercywelfaretrust\.com/i)).toBeInTheDocument();

    // Check temporary checking preview note for Google Sites
    expect(screen.getByText(/sites\.google\.com via google for nonprofits/i)).toBeInTheDocument();
  });

  it('contains no UK street addresses, UK postcodes, or PII', () => {
    const { container } = render(<HomePage />);
    const text = container.textContent || '';

    // Basic assertion against UK postcodes (e.g. SW1A, M1, etc.) or typical UK street address keywords
    const ukPostcodeRegex = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
    expect(ukPostcodeRegex.test(text)).toBe(false);
    expect(text).not.toMatch(/street|road|avenue|lane|drive|postcode/i);
  });
});
```
