import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage - Mercy Welfare Trust (REQ-HOME-001)', () => {
  it('renders trust name, mission, canonical domain, contact email, and preview note without PII or UK addresses/postcodes', () => {
    render(<HomePage />);

    // Verify Trust Name and Mission
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');
    expect(screen.getByText(/Supporting charitable welfare initiatives/i)).toBeInTheDocument();

    // Verify Domain & Contact
    expect(screen.getByText('https://mercywelfaretrust.com')).toBeInTheDocument();
    expect(screen.getByText('info@mercywelfaretrust.com')).toBeInTheDocument();

    // Verify Google Sites preview note
    expect(screen.getByText(/sites\.google\.com via Google for Nonprofits/i)).toBeInTheDocument();

    // Verify absence of forbidden PII / UK postcodes / UK street addresses
    const pageHtml = document.body.innerHTML;
    
    // Basic UK postcode regex check (e.g. SW1A 1AA, M1 1AA, etc.)
    const ukPostcodeRegex = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
    expect(ukPostcodeRegex.test(pageHtml)).toBe(false);

    // Ensure no phone numbers or other sensitive PII strings
    expect(pageHtml).not.toMatch(/(\+44|07\d{9}|telephone|street|road|avenue)/i);
  });
});
```
