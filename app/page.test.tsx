import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage (Mercy Welfare Trust)', () => {
  it('renders the trust name and mission', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');
    expect(screen.getByText(/supporting charitable welfare initiatives/i)).toBeInTheDocument();
  });

  it('displays the correct canonical domain and contact email', () => {
    render(<HomePage />);
    const domainLink = screen.getByRole('link', { name: 'https://mercywelfaretrust.com' });
    expect(domainLink).toHaveAttribute('href', 'https://mercywelfaretrust.com');

    const emailLink = screen.getByRole('link', { name: 'info@mercywelfaretrust.com' });
    expect(emailLink).toHaveAttribute('href', 'mailto:info@mercywelfaretrust.com');
  });

  it('includes mention of temporary Google Sites preview target via Google for Nonprofits', () => {
    render(<HomePage />);
    expect(screen.getByText(/sites\.google\.com via google for nonprofits/i)).toBeInTheDocument();
  });

  it('does not contain any UK street addresses, UK postcodes, or PII', () => {
    const { container } = render(<HomePage />);
    const textContent = container.textContent || '';

    // Regex patterns for UK postcodes and common street address indicators
    const ukPostcodeRegex = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
    const streetKeywords = /\b(street|road|avenue|lane|drive|close|way|square)\b/i;

    expect(ukPostcodeRegex.test(textContent)).toBe(false);
    expect(streetKeywords.test(textContent)).toBe(false);

    // Ensure no personal names or phone numbers / PII are present
    const phoneRegex = /\b(?:\+44|0)\d{9,10}\b/;
    expect(phoneRegex.test(textContent)).toBe(false);
  });
});
