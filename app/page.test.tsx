import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import HomePage from './page';

describe('HomePage - REQ-HOME-001', () => {
  it('renders Mercy Welfare Trust name, canonical domain, contact email, and preview note without PII or UK addresses', () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { level: 1, name: /mercy welfare trust/i })).toBeInTheDocument();
    expect(screen.getByText(/supporting charitable welfare initiatives/i)).toBeInTheDocument();
    
    const domainLink = screen.getByRole('link', { name: /https:\/\/mercywelfaretrust\.com/i });
    expect(domainLink).toBeInTheDocument();
    expect(domainLink).toHaveAttribute('href', 'https://mercywelfaretrust.com');

    const emailLink = screen.getByRole('link', { name: /info@mercywelfaretrust\.com/i });
    expect(emailLink).toBeInTheDocument();
    expect(emailLink).toHaveAttribute('href', 'mailto:info@mercywelfaretrust.com');

    expect(screen.getByText(/sites\.google\.com via google for nonprofits/i)).toBeInTheDocument();

    // Assert absence of common UK postcodes, street address terms, or PII
    const pageText = document.body.textContent || '';
    expect(pageText).not.toMatch(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i); // UK Postcode regex
    expect(pageText).not.toMatch(/street|road|avenue|lane|drive|st\.|rd\.|ave\./i);
    expect(pageText).not.toMatch(/phone:|telephone:|mobile:/i);
  });
});


