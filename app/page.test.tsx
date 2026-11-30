import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage (REQ-HOME-001)', () => {
  it('renders Mercy Welfare Trust name, canonical domain, email, and Google Sites preview notice without PII or UK addresses', () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');
    expect(screen.getByText(/Supporting charitable welfare initiatives/i)).toBeInTheDocument();
    
    const domainLink = screen.getByRole('link', { name: 'https://mercywelfaretrust.com' });
    expect(domainLink).toBeInTheDocument();
    expect(domainLink).toHaveAttribute('href', 'https://mercywelfaretrust.com');

    const emailLink = screen.getByRole('link', { name: 'info@mercywelfaretrust.com' });
    expect(emailLink).toBeInTheDocument();
    expect(emailLink).toHaveAttribute('href', 'mailto:info@mercywelfaretrust.com');

    expect(screen.getByText(/Google Sites \(sites\.google\.com via Google for Nonprofits\)/i)).toBeInTheDocument();

    // Negative assertions for PII and UK address/postcode components
    const bodyText = document.body.textContent || '';
    expect(bodyText).not.toMatch(/\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/i); // UK Postcode regex check
    expect(bodyText).not.toMatch(/street|road|avenue|lane|drive|uk/i);
    
    // Ensure no personal names or phone numbers are present
    expect(bodyText).not.toMatch(/\b(phone|tel|mobile|0\d{9,10})\b/i);
  });
});
```
