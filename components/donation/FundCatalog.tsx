'use client';

import { useMemo, useState } from 'react';
import FundCard from '@/components/donation/FundCard';
import type { Fund } from '@/lib/content/catalog';

type Sort = 'name-asc' | 'name-desc';

export function filterAndSortFunds(funds: readonly Fund[], query: string, zakatOnly: boolean, sort: Sort): Fund[] {
  const q = query.trim().toLowerCase();
  return funds
    .filter((f) => (zakatOnly ? f.zakatEligible === true : true))
    .filter((f) => (q ? `${f.name} ${f.summary ?? ''}`.toLowerCase().includes(q) : true))
    .sort((a, b) => (sort === 'name-asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
}

export default function FundCatalog({ funds }: { funds: readonly Fund[] }) {
  const [query, setQuery] = useState('');
  const [zakatOnly, setZakatOnly] = useState(false);
  const [sort, setSort] = useState<Sort>('name-asc');
  const shown = useMemo(() => filterAndSortFunds(funds, query, zakatOnly, sort), [funds, query, zakatOnly, sort]);

  return (
    <section aria-labelledby="catalogue-heading">
      <h2 id="catalogue-heading" className="visually-hidden">
        Funds
      </h2>
      <div className="controls">
        <div className="field">
          <label htmlFor="fund-search">Search funds</label>
          <input id="fund-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="fund-sort">Sort by</label>
          <select id="fund-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="name-asc">Name (A to Z)</option>
            <option value="name-desc">Name (Z to A)</option>
          </select>
        </div>
        <label>
          <input type="checkbox" checked={zakatOnly} onChange={(e) => setZakatOnly(e.target.checked)} /> Confirmed
          Zakat-eligible funds only
        </label>
      </div>
      <p role="status" aria-live="polite">
        Showing {shown.length} of {funds.length} funds
      </p>
      <ul className="fund-grid" aria-label="Funds">
        {shown.map((fund) => (
          <li key={fund.slug}>
            <FundCard fund={fund} />
          </li>
        ))}
      </ul>
    </section>
  );
}
