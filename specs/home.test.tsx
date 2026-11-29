import { render, screen } from '@testing-library/react';
import HomePage from '../app/page';

describe('REQ-HOME-001: Homepage content', () => {
  it('renders correctly without PII', () => {
    render(<HomePage />);
    
    expect(screen.getByText(/Mercy Welfare Trust/i)).toBeInTheDocument();
    expect(screen.getByText(/https:\/\/mercywelfaretrust.com/i)).toBeInTheDocument();
    expect(screen.getByText(/info@mercywelfaretrust.com/i)).toBeInTheDocument();
    
    // Regex checks for UK postcodes (rough pattern) or specific forbidden address indicators
    const bodyText = document.body.textContent || '';
    expect(bodyText).not.toMatch(/[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}/i);
  });
});
