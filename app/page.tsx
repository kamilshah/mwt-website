import type { Metadata } from 'next';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

export default function HomePage() {
  return (
    <main>
      <h1>Mercy Welfare Trust</h1>
      <p>Supporting charitable welfare initiatives with clarity, accountability, and care.</p>
      <section aria-labelledby="contact-heading">
        <h2 id="contact-heading">Contact</h2>
        <p>
          Email: <a href="mailto:info@mercywelfaretrust.com">info@mercywelfaretrust.com</a>
        </p>
      </section>
      <footer>
        <p>UK Registered Charity 1147907</p>
      </footer>
    </main>
  );
}
