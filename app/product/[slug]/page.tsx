import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Tbd from '@/components/Tbd';
import FidyaCalculator from '@/components/calculators/FidyaCalculator';
import JsonLd, { breadcrumbJsonLd } from '@/components/seo/JsonLd';
import { FUNDS, fundPath, getFund } from '@/lib/content/catalog';
import { getFundCopy } from '@/lib/content/fundCopy';
import { guideForFund } from '@/lib/content/guides';
import { formatAsOf } from '@/lib/content/nisab';
import ReactMarkdown from 'react-markdown';
import { fitDescription, pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL } from '@/lib/site';
import Illustration from '@/components/illustrations/Illustration';
import { fundIllustration } from '@/lib/illustrations';
import VideoTestimonial from '@/components/media/VideoTestimonial';
import { GALLERY_MAX } from '@/lib/content/gallery';
import { videosForFund } from '@/lib/content/videos';

export const dynamicParams = false;

export function generateStaticParams() {
  return FUNDS.map((f) => ({ slug: f.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const fund = getFund((await params).slug);
  if (!fund) return {};
  return pageMetadata({
    title: fund.name,
    description: fitDescription(
      fund.summary
        ? [
            `${fund.name}: ${fund.summary}`,
            `Donate to ${fund.name} with Mercy Welfare Trust. ${fund.summary}`,
            `Donate to ${fund.name} with Mercy Welfare Trust, UK Registered Charity 1147907. ${fund.summary}`,
          ]
        : [`Donate to ${fund.name} with Mercy Welfare Trust, UK Registered Charity 1147907.`],
    ),
    path: fundPath(fund.slug),
  });
}

function zakatLabel(value: boolean | null) {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return <Tbd />;
}

export default async function FundPage({ params }: Props) {
  const fund = getFund((await params).slug);
  if (!fund) notFound();
  const guide = guideForFund(fund.slug);
  const copy = getFundCopy(fund.slug);
  // Hidden photos (published: false) are kept for later use; at most GALLERY_MAX are shown (specs/07).
  const gallery = (fund.gallery ?? []).filter((g) => g.published !== false && g.src !== fund.image?.src).slice(0, GALLERY_MAX);
  const videos = videosForFund(fund.slug);

  return (
    <main id="main" className="site-main">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: 'Donate', path: '/donate' },
          { name: fund.name, path: fundPath(fund.slug) },
        ])}
      />
      <div className="container">
        <nav aria-label="Breadcrumb">
          <Link href="/">Home</Link> › <Link href="/donate/">Donate</Link> › {fund.name}
        </nav>
        <h1>{fund.name}</h1>
        {fund.image ? (
          <div className="fund-hero">
            <Image
              src={fund.image.src}
              alt={fund.image.alt}
              fill
              priority
              sizes="(max-width: 1120px) 100vw, 1072px"
              style={fund.image.focus ? { objectPosition: fund.image.focus } : undefined}
            />
          </div>
        ) : (
          <div className="fund-hero fund-hero--art">
            <Illustration name={fundIllustration(fund.slug)} />
          </div>
        )}
        {fund.summary ? <p className="lead">{fund.summary}</p> : <p>Details: <Tbd /></p>}
        {copy ? (
          <div className="fund-copy">
            <ReactMarkdown skipHtml disallowedElements={['img', 'h1']}>
              {copy}
            </ReactMarkdown>
          </div>
        ) : null}
        {gallery.length || videos.length ? (
          <section className="fund-gallery" aria-labelledby="fund-gallery-heading">
            <h2 id="fund-gallery-heading">Your donations at work</h2>
            {gallery.length ? (
              <ul>
                {gallery.map((g) => (
                  <li key={g.src}>
                    <figure>
                      <div className="fund-gallery__media">
                        <Image
                          src={g.src}
                          alt={g.alt}
                          fill
                          sizes="(max-width: 640px) 50vw, 340px"
                          style={g.focus ? { objectPosition: g.focus } : undefined}
                        />
                      </div>
                      <figcaption>{g.caption}</figcaption>
                    </figure>
                  </li>
                ))}
              </ul>
            ) : null}
            {videos.map((v) => (
              <VideoTestimonial key={v.id} video={v} />
            ))}
          </section>
        ) : null}
        {guide ? (
          <p>
            <Link href={guide.path}>Read our guide: {guide.title}</Link>
          </p>
        ) : null}
        <dl className="fund-facts">
          <dt>Amount</dt>
          <dd>{fund.amountRule ?? <Tbd />}</dd>
          <dt>Availability</dt>
          <dd>
            {fund.availability === 'seasonal' ? (
              <>
                Seasonal appeal (dates <Tbd />)
              </>
            ) : (
              'Ongoing'
            )}
          </dd>
          <dt>Zakat-eligible</dt>
          <dd>{zakatLabel(fund.zakatEligible)}</dd>
        </dl>

        {fund.nisab ? (
          <section className="note" aria-labelledby="nisab-heading">
            <h2 id="nisab-heading">Nisab</h2>
            <p>
              Silver nisab: {fund.nisab.silverGrams}g of silver, about £{fund.nisab.approxGbp.toFixed(2)} as of{' '}
              {formatAsOf(fund.nisab.asOf)} (about £{fund.nisab.silverGbpPerGram.toFixed(3)} per gram). Gold nisab:{' '}
              {fund.nisab.goldGrams}g of gold.
            </p>
            <p>{fund.nisab.note}</p>
          </section>
        ) : null}

        {fund.dailyRateGbp ? <FidyaCalculator /> : null}

        <p className="note">
          Online checkout: <Tbd>coming soon</Tbd>. You can give now by{' '}
          <Link href="/bank-transfer/">bank transfer or standing order</Link> (reference: {fund.name}). For help with giving,
          email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
        <p>
          <Link href="/donate/">Back to all funds</Link> · <Link href="/100-donation-policy/">100% Donation Policy</Link>
        </p>
      </div>
    </main>
  );
}
