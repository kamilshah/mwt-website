import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Fragment } from 'react';
import Tbd from '@/components/Tbd';
import JsonLd, { breadcrumbJsonLd } from '@/components/seo/JsonLd';
import { FUNDS, fundPath, getFund } from '@/lib/content/catalog';
import { placePhotos } from '@/lib/content/copySections';
import { getFundCopy } from '@/lib/content/fundCopy';
import { guideForFund } from '@/lib/content/guides';
import { formatAsOf } from '@/lib/content/nisab';
import ReactMarkdown from 'react-markdown';
import { fitDescription, pageMetadata } from '@/lib/seo/metadata';
import { CHARITY_LABEL, CHARITY_NUMBER, CONTACT_EMAIL, SITE_NAME } from '@/lib/site';
import Illustration from '@/components/illustrations/Illustration';
import { fundIllustration } from '@/lib/illustrations';
import VideoTestimonial from '@/components/media/VideoTestimonial';
import AddToBasket from '@/components/donation/AddToBasket';
import { CHECKOUT_SETTINGS } from '@/lib/content/checkoutSettings';
import { pickFundPhotos, type FundGalleryPhoto } from '@/lib/content/fundPhotos';
import { imageSize } from '@/lib/images/dimensions';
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
            `Donate to ${fund.name} with ${SITE_NAME}. ${fund.summary}`,
            `Donate to ${fund.name} with ${SITE_NAME}, ${CHARITY_LABEL} ${CHARITY_NUMBER}. ${fund.summary}`,
          ]
        : [`Donate to ${fund.name} with ${SITE_NAME}, ${CHARITY_LABEL} ${CHARITY_NUMBER}.`],
    ),
    path: fundPath(fund.slug),
  });
}

function zakatLabel(value: boolean | null) {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return <Tbd />;
}

function FundCopy({ text }: { text: string }) {
  return (
    <ReactMarkdown skipHtml disallowedElements={['img', 'h1']}>
      {text}
    </ReactMarkdown>
  );
}

/** A captioned 4:3 photo, for use inside a <figure>. */
function FundPhoto({ photo, sizes }: { photo: FundGalleryPhoto; sizes: string }) {
  return (
    <>
      <div className="fund-gallery__media">
        <Image src={photo.src} alt={photo.alt} fill sizes={sizes} style={photo.focus ? { objectPosition: photo.focus } : undefined} />
      </div>
      <figcaption>{photo.caption}</figcaption>
    </>
  );
}

export default async function FundPage({ params }: Props) {
  const fund = getFund((await params).slug);
  if (!fund) notFound();
  const guide = guideForFund(fund.slug);
  const copy = getFundCopy(fund.slug);
  // Banner: a different photo from the fund's card where a landscape one exists; gallery: the rest (specs/07 §6).
  const landscape = new Set<string>();
  for (const g of fund.gallery ?? []) {
    const { width, height } = await imageSize(g.src);
    if (width > height) landscape.add(g.src);
  }
  const { banner, gallery: photos } = pickFundPhotos(fund, (src) => landscape.has(src));
  // Photos that name a section of the description sit beside it instead of in the gallery (T-130).
  const copyParts = copy ? placePhotos(copy, photos) : [];
  const gallery = photos.filter((g) => !copyParts.some((part) => part.photo === g));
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
        {banner ? (
          <div className="fund-hero">
            <Image
              src={banner.src}
              alt={banner.alt}
              fill
              priority
              sizes="(max-width: 1120px) 100vw, 1072px"
              style={banner.focus ? { objectPosition: banner.focus } : undefined}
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
            {copyParts.map((part) =>
              part.photo ? (
                <Fragment key={part.heading}>
                  <h2>{part.heading}</h2>
                  <div className="fund-copy__split">
                    <figure>
                      <FundPhoto photo={part.photo} sizes="(max-width: 640px) 100vw, 260px" />
                    </figure>
                    <div>
                      <FundCopy text={part.text} />
                    </div>
                  </div>
                </Fragment>
              ) : (
                <FundCopy key={part.text} text={part.text} />
              ),
            )}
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
                      <FundPhoto photo={g} sizes="(max-width: 640px) 50vw, 340px" />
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

        {/* A fund description can link here with #give (T-130). */}
        <div id="give">
          <AddToBasket
            slug={fund.slug}
            name={fund.name}
            dailyRateGbp={fund.dailyRateGbp}
            suggestedDays={fund.suggestedDays}
            knownSlugs={FUNDS.map((f) => f.slug)}
            settings={CHECKOUT_SETTINGS}
          />
        </div>
        <p className="note">
          You can also give by <Link href="/bank-transfer/">bank transfer or standing order</Link> (reference: {fund.name}). For help with giving,
          email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
        <p>
          <Link href="/donate/">Back to all funds</Link> · <Link href="/100-donation-policy/">100% Donation Policy</Link>
        </p>
      </div>
    </main>
  );
}
