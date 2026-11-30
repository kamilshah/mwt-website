import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import HomePage from './page';

describe('HomePage (REQ-HOME-001)', () => {
  it('renders Mercy Welfare Trust and official contact details correctly without PII or UK addresses/postcodes', () => {
    render(<HomePage />);

    // Check charity name and mission overview
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');
    expect(screen.getByText(/Supporting charitable welfare initiatives/i)).toBeInTheDocument();

    // Check canonical domain and contact email
    expect(screen.getByText('https://mercywelfaretrust.com')).toBeInTheDocument();
    expect(screen.getByText('info@mercywelfaretrust.com')).toBeInTheDocument();

    // Check temporary Google Sites checking preview mention
    expect(screen.getByText(/sites\.google\.com via Google for Nonprofits/i)).toBeInTheDocument();

    // Ensure no UK postcodes (e.g. standard UK postcode regex) or typical PII indicators are present
    const bodyText = document.body.textContent || '';
    const ukPostcodeRegex = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
    expect(ukPostcodeRegex.test(bodyText)).toBe(false);

    // Check specific prohibited words (street addresses)
    expect(bodyText).not.toMatch(/street|road|avenue|lane|drive|suite \d+/i);
  });
});
```
