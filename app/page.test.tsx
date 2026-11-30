import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage (REQ-HOME-001)', () => {
  it('renders Mercy Welfare Trust and details correctly without UK addresses/postcodes or PII', () => {
    render(<HomePage />);

    // Check for organization name and mission overview
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');
    expect(screen.getByText(/Supporting charitable welfare initiatives/i)).toBeInTheDocument();

    // Check canonical domain and contact email
    expect(screen.getByText('https://mercywelfaretrust.com')).toBeInTheDocument();
    expect(screen.getByText('info@mercywelfaretrust.com')).toBeInTheDocument();

    // Check temporary checking preview note for Google Sites
    expect(
      screen.getByText(/Temporary checking preview target: Google Sites \(sites\.google\.com via Google for Nonprofits\)\./i)
    ).toBeInTheDocument();

    // Verify absence of forbidden PII / UK address / UK postcode markers
    const pageHtml = document.body.innerHTML;
    expect(pageHtml).not.toMatch(/\b(postcode|street|road|avenue|lane|drive)\b/i);
    expect(pageHtml).not.toMatch(/[A-Z]{1,2}[0-9RVTW0-9][0-9]?\s?[0-9][A-Z]{2}/i); // UK Postcode regex check
    expect(pageHtml).not.toMatch(/0[1-9]\d{8,9}/); // UK telephone number check
  });
});


