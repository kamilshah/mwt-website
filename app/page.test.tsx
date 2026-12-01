import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage - REQ-HOME-001', () => {
  it('renders the charity name, mission, contact email and charity number', () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { level: 1, name: /mercy welfare trust/i })).toBeInTheDocument();
    expect(screen.getByText(/supporting charitable welfare initiatives/i)).toBeInTheDocument();

    const emailLink = screen.getByRole('link', { name: /info@mercywelfaretrust\.com/i });
    expect(emailLink).toHaveAttribute('href', 'mailto:info@mercywelfaretrust.com');

    expect(screen.getByText(/uk registered charity 1147907/i)).toBeInTheDocument();
  });

  it('contains no UK postcode, street address, phone number or internal preview notes', () => {
    render(<HomePage />);
    const pageText = document.body.textContent ?? '';

    expect(pageText).not.toMatch(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i);
    expect(pageText).not.toMatch(/\d{1,4}\s+\w+(\s+\w+)?\s+(street|road|lane|avenue)\b/i);
    expect(pageText).not.toMatch(/\b(phone|telephone|mobile)\s*:/i);
    expect(pageText).not.toMatch(/sites\.google\.com|preview/i);
  });
});
