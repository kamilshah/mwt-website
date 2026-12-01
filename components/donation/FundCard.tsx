import Link from 'next/link';
import Tbd from '@/components/Tbd';
import { type Fund, fundPath } from '@/lib/content/catalog';

export default function FundCard({ fund }: { fund: Fund }) {
  return (
    <article className="card" aria-labelledby={`fund-${fund.slug}`}>
      <h2 id={`fund-${fund.slug}`}>
        <Link href={fundPath(fund.slug)}>{fund.name}</Link>
      </h2>
      <p className="card__tags">
        <span className="tag">{fund.amountRule ? fund.amountRule : <>Amount: <Tbd /></>}</span>
        <span className={fund.availability === 'seasonal' ? 'tag tag--gold' : 'tag'}>
          {fund.availability === 'seasonal' ? 'Seasonal appeal' : 'Ongoing'}
        </span>
      </p>
      {fund.summary ? <p>{fund.summary}</p> : <p>Details: <Tbd /></p>}
    </article>
  );
}
