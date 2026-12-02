import Image from 'next/image';
import { SITE_PHOTOS } from '@/lib/content/sitePhotos';
import Link from 'next/link';
import { pageMetadata } from '@/lib/seo/metadata';
import { CHARITY_NUMBER, CONTACT_EMAIL, LOGO_PATH, logoSize } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'About us',
  description:
    'Since 2011, Mercy Welfare Trust (UK Registered Charity No. 1147907) has worked with grassroots partners and local volunteers to deliver food, healthcare, education and emergency relief.',
  path: '/about-us',
});

export default function AboutPage() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <section className="hero about-hero" aria-labelledby="about-heading">
          <Image src={LOGO_PATH} alt="Mercy Welfare Trust logo" {...logoSize(120)} className="about-hero__logo" />
          <div>
            <h1 id="about-heading">About us</h1>
            <p className="tagline">Serving the needy since 2011</p>
          </div>
          <div className="about-hero__photo">
            <Image
              src={SITE_PHOTOS.about.src}
              alt={SITE_PHOTOS.about.alt}
              fill
              priority
              sizes="(max-width: 640px) 160px, 280px"
              style={{ objectPosition: SITE_PHOTOS.about.focus }}
            />
          </div>
        </section>

        <section aria-labelledby="story-heading">
          <h2 id="story-heading">Our story</h2>
          <p>
            Mercy Welfare Trust (UK Registered Charity No. {CHARITY_NUMBER}) has been active since 2011. We
            are dedicated to helping the poor and needy through food distribution, healthcare, education and emergency relief.
          </p>
          <p>
            We combine short-term aid with sustainable development, so that support today also builds a better tomorrow for the
            communities we serve.
          </p>
          <p>
            <strong>Where we work:</strong> Pakistan (including Layyah in Punjab, and Azad Kashmir), Madinah in Saudi Arabia,
            The Gambia, India and Algeria.
          </p>
        </section>

        <section aria-labelledby="delivery-heading">
          <h2 id="delivery-heading">How we deliver to those in need</h2>
          <p>
            We work hand in hand with local organisations, community leaders and volunteers in impoverished regions. Working at
            grassroots level means help reaches people directly, with dignity, and in ways that make sense for their community.
          </p>
          <p>
            Our teams on the ground listen to each community, so our help meets real needs and builds local skills.
          </p>
          <p>Together, we bring hope, dignity and lasting change through:</p>
          <ul>
            <li>mobile medical clinics and healthcare</li>
            <li>nutritious meals and food distribution</li>
            <li>classrooms and vocational training</li>
            <li>clean water</li>
            <li>shelter, disaster response and support for families displaced by conflict</li>
          </ul>
        </section>

        <section aria-labelledby="values-heading">
          <h2 id="values-heading">Our values</h2>
          <p>
            Our work is guided by humanity, dignity and respect. We want a world where everyone’s basic needs are met and every
            person can thrive.
          </p>
        </section>

        <section aria-labelledby="transparency-heading">
          <h2 id="transparency-heading">Transparency and our 100% donation commitment</h2>
          <p>
            100% of your donation goes to the cause you choose. Our low administration costs are met from our general fund and
            from Gift Aid reclaimed from HMRC. Read our <Link href="/100-donation-policy/">100% Donation Policy</Link> and how{' '}
            <Link href="/gift-aid-form/">Gift Aid</Link> works.
          </p>
        </section>

        <section aria-labelledby="about-contact-heading">
          <h2 id="about-contact-heading">Get in touch</h2>
          <p>
            Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>, or use our{' '}
            <Link href="/contact-us/">contact form</Link>.
          </p>
          <p>
            <Link href="/donate/" className="button">
              Donate now
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
