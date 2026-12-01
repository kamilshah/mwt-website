import ContactForm from '@/components/forms/ContactForm';
import { pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL, SITE_URL } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Contact us',
  description: 'Contact Mercy Welfare Trust by email at info@mercywelfaretrust.com.',
  path: '/contact-us',
});

export default function ContactPage() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <h1>Contact us</h1>
        <p>
          We would love to hear from you. Email us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>, or use the form
          below to start an email. You can also find us at <a href={SITE_URL}>mercywelfaretrust.com</a>.
        </p>
        <ContactForm />
      </div>
    </main>
  );
}
