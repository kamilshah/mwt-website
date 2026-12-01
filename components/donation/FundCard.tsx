import Image from 'next/image';
import Link from 'next/link';
import Tbd from '@/components/Tbd';
import { type Fund, fundPath } from '@/lib/content/catalog';

export default function FundCard({ fund }: { fund: Fund }) {
  return (
    <article className="card card--media" aria-labelledby={`fund-${fund.slug}`}>
      <div className="card__media">
        {fund.image ? (
          <Image src={fund.image.src} alt={fund.image.alt} fill sizes="(max-width: 640px) 100vw, 360px" />
        ) : (
          <span className="card__media-fallback" aria-hidden="true">
            {fund.name.charAt(0)}
          </span>
        )}
      </div>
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
