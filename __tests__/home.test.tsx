import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from '../app/page';

describe('REQ-HOME-002: Homepage validation', () => {
  const ukPostcodeRegex = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
  // Simple heuristic check for typical UK street patterns (e.g. "123 High Street", "Road", "Lane", "St")
  const ukStreetRegex = /\d+\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\s+(Street|Road|Lane|Avenue|Drive|Close|Way|Square)/i;

  it('renders Mercy Welfare Trust heading and mission', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { name: /mercy welfare trust/i })).toBeInTheDocument();
    expect(screen.getByText(/supporting charitable welfare initiatives/i)).toBeInTheDocument();
  });

  it('displays links for https://mercywelfaretrust.com and mailto:info@mercywelfaretrust.com', () => {
    render(<HomePage />);
    
    const domainLink = screen.getByRole('link', { name: 'https://mercywelfaretrust.com' });
    expect(domainLink).toBeInTheDocument();
    expect(domainLink).toHaveAttribute('href', 'https://mercywelfaretrust.com');

    const emailLink = screen.getByRole('link', { name: 'info@mercywelfaretrust.com' });
    expect(emailLink).toBeInTheDocument();
    expect(emailLink).toHaveAttribute('href', 'mailto:info@mercywelfaretrust.com');
  });

  it('includes the temporary checking preview note for Google Sites', () => {
    render(<HomePage />);
    expect(
      screen.getByText(/temporary checking preview target: google sites/i)
    ).toBeInTheDocument();
  });

  it('contains no UK street address, UK postcode, or PII', () => {
    render(<HomePage />);
    const pageText = document.body.textContent || '';

    // Check postcodes
    expect(ukPostcodeRegex.test(pageText)).toBe(false);

    // Check street addresses
    expect(ukStreetRegex.test(pageText)).toBe(false);

    // Check common PII indicators (like phone numbers starting with +44 or 07, or explicit names)
    const phoneRegex = /(\+44|0)\d{9,10}/;
    expect(phoneRegex.test(pageText)).toBe(false);

    // Verify allowed elements contain strictly trust identity and preview notice
    expect(pageText).toContain('Mercy Welfare Trust');
    expect(pageText).toContain('https://mercywelfaretrust.com');
    expect(pageText).toContain('info@mercywelfaretrust.com');
    expect(pageText).toContain('sites.google.com');
  });
});

