import Link from 'next/link';
import Tbd from '@/components/Tbd';
import { type Fund, fundPath } from '@/lib/content/catalog';

export default function FundCard({ fund }: { fund: Fund }) {
  return (
    <article className="card" aria-labelledby={`fund-${fund.slug}`}>
      <h2 id={`fund-${fund.slug}`}>
        <Link href={fundPath(fund.slug)}>{fund.name}</Link>
      </h2>
      {fund.amountRule ? <p>{fund.amountRule}</p> : <p>Amount: <Tbd /></p>}
      <p>{fund.availability === 'seasonal' ? 'Seasonal appeal' : 'Ongoing'}</p>
      {fund.summary ? <p>{fund.summary}</p> : <p>Details: <Tbd /></p>}
    </article>
  );
}
