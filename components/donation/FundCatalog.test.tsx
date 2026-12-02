import { fireEvent, render, screen, within } from '@testing-library/react';
import FundCatalog, { filterAndSortFunds } from './FundCatalog';
import { FUNDS } from '@/lib/content/catalog';

const names = () => within(screen.getByRole('list', { name: 'Funds' })).getAllByRole('heading').map((h) => h.textContent);

describe('FundCatalog', () => {
  it('lists every canonical fund, A to Z by default', () => {
    render(<FundCatalog funds={FUNDS} />);
    expect(names()).toHaveLength(FUNDS.length);
    expect(names()[0]).toBe('Ahlul Bayt Fund');
    expect(screen.getByRole('status')).toHaveTextContent(`Showing ${FUNDS.length} of ${FUNDS.length} funds`);
  });

  it('sorts Z to A', () => {
    render(<FundCatalog funds={FUNDS} />);
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'name-desc' } });
    expect(names()[0]).toBe('Zakat');
  });

  it('filters by search text and by confirmed Zakat eligibility', () => {
    render(<FundCatalog funds={FUNDS} />);
    fireEvent.change(screen.getByLabelText('Search funds'), { target: { value: 'fidya' } });
    expect(names()).toEqual(['Fidyah']);
    fireEvent.change(screen.getByLabelText('Search funds'), { target: { value: '' } });
    fireEvent.click(screen.getByLabelText(/confirmed zakat-eligible funds only/i));
    const eligible = FUNDS.filter((f) => f.zakatEligible === true).map((f) => f.name).sort((x, y) => x.localeCompare(y));
    expect(eligible).toContain('Zakat');
    expect(names()).toEqual(eligible);
  });

  it('shows Fidyah at £7 per day and marks missing details as to be confirmed', () => {
    render(<FundCatalog funds={FUNDS} />);
    expect(screen.getByText('£7 per day (£210 for 30 days)')).toBeInTheDocument();
    expect(screen.getAllByText('[To be confirmed]').length).toBeGreaterThan(0);
  });

  it('filterAndSortFunds does not mutate the catalogue', () => {
    const before = FUNDS.map((f) => f.slug);
    filterAndSortFunds(FUNDS, '', false, 'name-desc');
    expect(FUNDS.map((f) => f.slug)).toEqual(before);
  });
});
