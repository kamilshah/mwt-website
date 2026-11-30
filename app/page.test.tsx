import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import HomePage from './page';

describe('Mercy Welfare Trust HomePage', () => {
  it('renders the charity name and mission overview', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mercy Welfare Trust');
    expect(screen.getByText(/Supporting charitable welfare initiatives/i)).toBeInTheDocument();
  });

  it('displays the canonical domain and sole public email', () => {
    render(<HomePage />);
    expect(screen.getByText('https://mercywelfaretrust.com')).toBeInTheDocument();
    expect(screen.getByText('info@mercywelfaretrust.com')).toBeInTheDocument();
  });

  it('notes temporary checking previews on Google Sites', () => {
    render(<HomePage />);
    expect(screen.getByText(/sites\.google\.com/i)).toBeInTheDocument();
  });

  it('contains no UK street addresses, UK postcodes, or PII', () => {
    const { container } = render(<HomePage />);
    const text = container.textContent || '';

    // Common UK postcode regex pattern
    const ukPostcodeRegex = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
    expect(ukPostcodeRegex.test(text)).toBe(false);

    // Check for common street address indicators
    expect(text).not.toMatch(/\b(Street|Road|Lane|Drive|Avenue|Close|Way|Square)\b/i);

    // Ensure phone numbers are absent
    const phoneRegex = /\b(\+44|0)\d{9,10}\b/;
    expect(phoneRegex.test(text)).toBe(false);

    expect(text).not.toContain('Charity 1147907'); // No specific PII/internal registration if prohibited, though charity number is allowed, ensure no personal names.
  });
});
