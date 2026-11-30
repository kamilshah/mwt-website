import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('REQ-HOME-001: Mercy Welfare Trust Homepage', () => {
  it('renders trust name, mission, canonical domain, contact email, and preview note without PII or UK postcodes', () => {
    render(<HomePage />);

    // Trust name and mission
    expect(screen.getByRole('heading', { name: /mercy welfare trust/i })).toBeInTheDocument();
    expect(screen.getByText(/supporting charitable welfare initiatives/i)).toBeInTheDocument();

    // Domain and email
    expect(screen.getByText('https://mercywelfaretrust.com')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'info@mercywelfaretrust.com' })).toBeInTheDocument();

    // Google Sites temporary preview check
    expect(screen.getByText(/sites\.google\.com/i)).toBeInTheDocument();

    // Verification of absence of forbidden strings (UK postcodes, addresses, PII)
    const bodyText = document.body.textContent || '';
    const ukPostcodeRegex = /[A-Z]{1,2}[0-9R][0-9A-Z]?\s?[0-9][A-Z]{2}/i;
    expect(ukPostcodeRegex.test(bodyText)).toBe(false);

    // Check that common UK street keywords are not present
    expect(bodyText).not.toMatch(/street|road|avenue|lane|drive|square|close|unitary|borough/i);

    // Registered charity number check (Charity 1147907 representation or absence of random PII)
    expect(bodyText).not.toMatch(/phone:|mobile:|direct dial:/i);
  });
});
