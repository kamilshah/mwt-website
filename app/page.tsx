import Image from 'next/image';
import Link from 'next/link';
import { FUNDS, PROJECT_FUNDS, fundPath } from '@/lib/content/catalog';
import { homeVideos } from '@/lib/content/videos';
import { recentWork } from '@/lib/content/recentWork';
import { SITE_PHOTOS } from '@/lib/content/sitePhotos';
import { TESTIMONIALS } from '@/lib/content/testimonials';
import VideoTestimonial from '@/components/media/VideoTestimonial';
import { pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL } from '@/lib/site';
import Illustration from '@/components/illustrations/Illustration';
import { fundIllustration } from '@/lib/illustrations';

export const metadata = pageMetadata({
  title: 'Serving the needy since 2011',
  description:
    'Mercy Welfare Trust (UK Registered Charity 1147907) supports vulnerable communities through food distribution, healthcare, education and emergency relief.',
  path: '/',
});

const FEATURED = ['madinah-project', 'ramadan-2027', 'ahlul-bayth-fund'];

export default function HomePage() {
  const videos = homeVideos();
  // The current seasonal appeal (T-130): its name and summary come from the fund, so next season's appeal replaces it.
  const appeal = FUNDS.find((f) => f.availability === 'seasonal' && f.summary);
  const featured = FEATURED.map((slug) => PROJECT_FUNDS.find((f) => f.slug === slug)).filter((f) => f?.summary);
  // No picture appears twice on the page: recent work skips the banner and featured-card photos.
  const recent = recentWork([SITE_PHOTOS.homeHero.src, ...featured.flatMap((f) => (f?.image ? [f.image.src] : []))]);

  return (
    <main id="main" className="site-main site-main--flush">
      {appeal ? (
        <section className="appeal-banner" aria-label={`${appeal.name} appeal`}>
          <div className="container appeal-banner__inner">
            <Illustration name={fundIllustration(appeal.slug)} className="appeal-banner__art" />
            <div className="appeal-banner__text">
              <p className="appeal-banner__title">{appeal.name} appeal</p>
              <p>{appeal.summary}</p>
            </div>
            <Link href={fundPath(appeal.slug)} className="button button--large">
              Support the appeal
            </Link>
          </div>
        </section>
      ) : null}

      <section className="home-hero" aria-labelledby="home-heading">
        <div className="container home-hero__inner">
          <div className="home-hero__photo">
            <Image
              src={SITE_PHOTOS.homeHero.src}
              alt={SITE_PHOTOS.homeHero.alt}
              fill
              priority
              sizes="340px"
              style={{ objectPosition: SITE_PHOTOS.homeHero.focus }}
            />
          </div>
          <p className="eyebrow">UK Registered Charity 1147907</p>
          <h1 id="home-heading">Mercy Welfare Trust</h1>
          <p className="tagline">Serving the needy since 2011</p>
          <p className="home-hero__lead">
            Essential support for vulnerable communities through food distribution, healthcare, education and emergency
            relief.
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
              Through grassroots partnerships and local volunteers, we fund mobile medical clinics, nutritious meals,
              classrooms, vocational training, clean water, shelter, and relief during disasters and conflict,
              bringing hope, dignity and lasting change.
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
                        <Image
                          src={f.image.src}
                          alt={f.image.alt}
                          fill
                          sizes="(max-width: 800px) 100vw, 360px"
                          style={f.image.focus ? { objectPosition: f.image.focus } : undefined}
                        />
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
              {TESTIMONIALS.map((t) => (
                <li key={t.caption}>
                  <figure className={t.photo ? 'testimonial--with-photo' : undefined}>
                    {t.photo ? (
                      <div className="testimonial__photo">
                        <Image
                          src={t.photo.src}
                          alt={t.photo.alt}
                          fill
                          sizes="(max-width: 480px) 100vw, 160px"
                          style={t.photo.focus ? { objectPosition: t.photo.focus } : undefined}
                        />
                      </div>
                    ) : null}
                    {t.quote ? (
                      <blockquote>
                        <p>{t.quote}</p>
                      </blockquote>
                    ) : null}
                    <figcaption>{t.caption}</figcaption>
                  </figure>
                </li>
              ))}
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
                <Link href="/gift-aid-form/">Add Gift Aid</Link>: 25p extra for every £1 if you are a UK taxpayer.
              </p>
            </li>
          </ul>
        </div>
      </section>


      <section className="section section--primary" aria-labelledby="contact-heading">
        <div className="container cta-band">
          <div>
            <h2 id="contact-heading">Contact us</h2>
            <p>
              100% of your donation goes to the cause you choose. Read our{' '}
              <Link href="/100-donation-policy/">100% Donation Policy</Link>.
            </p>
          </div>
          <p>
            Email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </div>
      </section>
    </main>
  );
}
