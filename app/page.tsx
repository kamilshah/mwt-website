import type { Metadata } from 'next';
import { CONTACT_EMAIL } from '@/lib/site';

export const metadata: Metadata = {
  title: { absolute: 'Mercy Welfare Trust | Helping Humanity' },
  description:
    'Mercy Welfare Trust (UK Registered Charity 1147907) supports vulnerable communities through food distribution, healthcare, education and emergency relief.',
  alternates: { canonical: '/' },
};

export default function HomePage() {
  return (
    <main className="site-main">
      <div className="container">
        <section className="hero" aria-labelledby="home-heading">
          <h1 id="home-heading">Mercy Welfare Trust</h1>
          <p className="tagline">Helping Humanity</p>
        </section>

        <section aria-labelledby="mission-heading">
          <h2 id="mission-heading">Our mission</h2>
          <p>
            We provide essential support to vulnerable communities through food distribution,
            healthcare, education and emergency relief, combining short-term aid with sustainable
            development.
          </p>
          <p>
            Through grassroots partnerships and local volunteers, we fund mobile medical clinics,
            nutritious meals, classrooms, vocational training, clean water, and shelter and relief
            in times of disaster and conflict, bringing hope, dignity and lasting change.
          </p>
        </section>

        <section aria-labelledby="contact-heading">
          <h2 id="contact-heading">Contact us</h2>
          <p>
            Email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </section>
      </div>
    </main>
  );
}
