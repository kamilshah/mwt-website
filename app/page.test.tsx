import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage (Mercy Welfare Trust)', () => {
  const forbiddenRegexps = [
    /\b[A-Z]{1,2}[0-9RW][0-9A-Z]?\s?[0-9][A-Z]{2}\b/i, // UK Postcode regex heuristic
    /UK Street/i,
    /personal data/i,
    /PII/i,
  ];

  it('renders trust name, mission, canonical domain, contact email, and google sites preview note', () => {
    render(<HomePage />);

    // Check name and mission
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');
    expect(screen.getByText(/Supporting charitable welfare initiatives/i)).toBeInTheDocument();

    // Check domain and contact
    expect(screen.getByText('https://mercywelfaretrust.com')).toBeInTheDocument();
    expect(screen.getByText('info@mercywelfaretrust.com')).toBeInTheDocument();

    // Check Google Sites temporary preview note
    expect(screen.getByText(/sites\.google\.com via Google for Nonprofits/i)).toBeInTheDocument();
  });

  it('contains no UK street addresses, UK postcodes, or PII', () => {
    const { container } = render(<HomePage />);
    const textContent = container.textContent || '';

    // Ensure canonical domain and official email are present
    expect(textContent).toContain('https://mercywelfaretrust.com');
    expect(textContent).toContain('info@mercywelfaretrust.com');

    // Verify absence of forbidden patterns
    forbiddenRegexps.forEach((pattern) => {
      expect(textContent).not.toMatch(pattern);
    });
  });
});
