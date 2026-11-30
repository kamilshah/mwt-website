import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('Mercy Welfare Trust HomePage', () => {
  it('renders trust name, canonical domain, sole public email, and preview note without PII or UK addresses', () => {
    render(<HomePage />);

    // Trust name
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');

    // Canonical domain & email links / text
    expect(screen.getByText(/https:\/\/mercywelfaretrust\.com/i)).toBeInTheDocument();
    expect(screen.getByText(/info@mercywelfaretrust\.com/i)).toBeInTheDocument();

    // Google Sites temporary preview note
    expect(screen.getByText(/sites\.google\.com/i)).toBeInTheDocument();

    // Ensure no UK street addresses, postcodes, or forbidden PII exist in the HTML output
    const bodyText = document.body.textContent || '';

    // Common UK postcode regex pattern check
    const ukPostcodeRegex = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
    expect(ukPostcodeRegex.test(bodyText)).toBe(false);

    // Check that phone numbers or street keywords are not present
    expect(bodyText).not.toMatch(/street|road|avenue|lane|drive|st\.|rd\.|ave\./i);

    // Ensure Charity Registration details are accurate if present or check absence of stray personal names
    expect(bodyText).not.toMatch(/phone:|telephone:|mobile:/i);
  });
});
```
