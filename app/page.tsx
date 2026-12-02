import Image from 'next/image';
import Link from 'next/link';
import { FUNDS, PROJECT_FUNDS, fundPath } from '@/lib/content/catalog';
import { homeVideos } from '@/lib/content/videos';
import { recentWork } from '@/lib/content/recentWork';
import VideoTestimonial from '@/components/media/VideoTestimonial';
import { pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL } from '@/lib/site';
import Illustration from '@/components/illustrations/Illustration';
import { fundIllustration, PAGE_ILLUSTRATIONS } from '@/lib/illustrations';

export const metadata = pageMetadata({
  title: 'Serving the needy since 2011',
  description:
    'Mercy Welfare Trust (UK Registered Charity 1147907) supports vulnerable communities through food distribution, healthcare, education and emergency relief.',
  path: '/',
});

const FEATURED = ['madinah-project', 'ramadan-2027', 'ahlul-bayth-fund'];

export default function HomePage() {
  const videos = homeVideos();
  const recent = recentWork();
  const featured = FEATURED.map((slug) => PROJECT_FUNDS.find((f) => f.slug === slug)).filter((f) => f?.summary);

  return (
    <main id="main" className="site-main site-main--flush">
      <section className="home-hero" aria-labelledby="home-heading">
        <div className="container home-hero__inner">
          <Illustration name={PAGE_ILLUSTRATIONS['/']} className="home-hero__art" />
          <p className="eyebrow">UK Registered Charity 1147907</p>
          <h1 id="home-heading">Mercy Welfare Trust</h1>
          <p className="tagline">Serving the needy since 2011</p>
          <p className="home-hero__lead">
            Providing food, healthcare, education and emergency relief for families in need, since 2011.
          </p>
          <div className="button-row">
            <Link href="/donate/" className="button button--gold button--large">
              Donate now
            </Link>
            <Link href="/our-projects/" className="button button--ghost button--large">
              Our projects
            </Link>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="mission-heading">
        <div className="container split">
          <div>
            <p className="eyebrow">Who we are</p>
            <h2 id="mission-heading">Our mission</h2>
          </div>
          <div>
            <p className="lead">
              We provide essential support to vulnerable communities through food distribution, healthcare, education and
              emergency relief, combining short-term aid with sustainable development.
            </p>
            <p>
              Working with local partners and volunteers, we fund ambulances in remote areas, provide meals, clean water
              and shelter. We also respond to disasters and conflict.
            </p>
            <p>
              <Link href="/about-us/">Read our story</Link>
            </p>
          </div>
        </div>
      </section>

      {featured.length ? (
        <section className="section section--tint" aria-labelledby="projects-heading">
          <div className="container">
            <p className="eyebrow">Where your gift goes</p>
            <h2 id="projects-heading">Featured projects</h2>
            <ul className="feature-grid">
              {featured.map((f) =>
                f ? (
                  <li key={f.slug} className="feature-card">
                    <div className={f.image ? 'card__media feature-card__media' : 'card__media card__media--art feature-card__media'}>
                      {f.image ? (
                        <Image src={f.image.src} alt={f.image.alt} fill sizes="(max-width: 800px) 100vw, 360px" />
                      ) : (
                        <Illustration name={fundIllustration(f.slug)} className="card__media-art" />
                      )}
                    </div>
                    <h3>
                      <Link href={fundPath(f.slug)}>{f.name}</Link>
                    </h3>
                    <p>{f.summary}</p>
                    <span className="feature-card__more" aria-hidden="true">
                      Give to this project →
                    </span>
                  </li>
                ) : null,
              )}
            </ul>
            <p>
              <Link href="/our-projects/" className="button">
                See all projects
              </Link>
            </p>
          </div>
        </section>
      ) : null}

      <section className="section" aria-labelledby="recent-heading">
        <div className="container">
          <p className="eyebrow">Your donations at work</p>
          <h2 id="recent-heading">Recent work</h2>
          <ul className="recent-work">
            {recent.map((w) => (
              <li key={w.src}>
                <Link href={w.href} className="recent-work__link">
                  <span className="fund-gallery__media">
                    <Image
                      src={w.src}
                      alt={w.alt}
                      fill
                      sizes="(max-width: 640px) 100vw, 340px"
                      style={w.focus ? { objectPosition: w.focus } : undefined}
                    />
                  </span>
                  <span className="recent-work__caption">{w.caption}</span>
                  <span className="recent-work__fund">{w.fundName} →</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Quotes from the previous website, without names (CEO decision 2026-12-02; specs/02 §2). */}
      <section className="section section--tint" aria-labelledby="voices-heading">
        <div className="container">
          <p className="eyebrow">In their words</p>
          <h2 id="voices-heading">Hear from people we have supported</h2>
          <div className={videos.length ? 'voices voices--with-video' : 'voices'}>
            {videos.map((v) => (
              <VideoTestimonial key={v.id} video={v} />
            ))}
            <ul className="testimonials">
              <li>
                <figure>
                  <blockquote>
                    <p>
                      Mercy Welfare Trust helped our community in Gambia by building a mosque and giving us daily essentials
                      during the month of Ramadan.
                    </p>
                  </blockquote>
                  <figcaption>A community supported in The Gambia</figcaption>
                </figure>
              </li>
              <li>
                <figure>
                  <blockquote>
                    <p>
                      Mercy Welfare Trust fed me and my children during the peak of COVID-19. It was difficult as a widow with
                      everything becoming too expensive.
                    </p>
                  </blockquote>
                  <figcaption>A widow supported during COVID-19</figcaption>
                </figure>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="give-heading">
        <div className="container">
          <p className="eyebrow">Make a difference</p>
          <h2 id="give-heading">Ways to give</h2>
          <ul className="give-grid">
            <li className="give-card">
              <h3>Choose a fund</h3>
              <p>
                <Link href="/donate/">Choose from our {FUNDS.length} funds</Link>, including Zakat, Sadaqah, Fidyah and the Ramadan 2027
                appeal.
              </p>
            </li>
            <li className="give-card">
              <h3>Bank transfer</h3>
              <p>
                Give by <Link href="/bank-transfer/">bank transfer or monthly standing order</Link> from a UK bank account.
              </p>
            </li>
            <li className="give-card">
              <h3>Gift Aid</h3>
              <p>
                UK taxpayer? <Link href="/gift-aid-form/">Gift Aid</Link> adds 25p to every £1 you give, at no cost to you.
              </p>
            </li>
          </ul>
        </div>
      </section>


      <section className="section section--primary" aria-labelledby="contact-heading">
        <div className="container cta-band">
          <div>
            <h2 id="contact-heading">Questions for Mercy Welfare Trust?</h2>
            <p>
              Email us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.{' '}
              <Link href="/100-donation-policy/">100% of your donation goes to the cause you choose.</Link>
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
