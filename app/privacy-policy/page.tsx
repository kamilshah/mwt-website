import Tbd from '@/components/Tbd';
import { pageMetadata } from '@/lib/seo/metadata';
import { CHARITY_NUMBER, CONTACT_EMAIL, SITE_URL } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Privacy Policy',
  description: 'How Mercy Welfare Trust collects, uses and protects your information.',
  path: '/privacy-policy',
});

export default function PrivacyPolicyPage() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <h1>Privacy Policy</h1>

        <h2>Who we are</h2>
        <p>
          Mercy Welfare Trust, UK Registered Charity No. {CHARITY_NUMBER}, <a href={SITE_URL}>{SITE_URL}</a>. Contact for data
          requests, complaints and queries: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>

        <h2>What we collect</h2>
        <p>
          When you use our contact form, your title, name, email address, subject and message are sent to our inbox through
          our email provider (Google Workspace) so we can reply; this website does not store or log them. We
          use the details you send us (for example your name and email address and, for Gift Aid only, your home address) to
          reply to you, process donations and claim Gift Aid. Technical data such as IP address, pages visited and cookies:{' '}
          <Tbd />.
        </p>

        <h2>Who we share it with</h2>
        <p>
          Our payment provider, to process your payment (<Tbd>provider to be confirmed</Tbd>), and HMRC, the minimum needed to
          claim Gift Aid. We do not sell your data.
        </p>

        <h2>Analytics</h2>
        <p>
          Only with your consent, and no personal details are sent to analytics. This website does not currently use
          analytics (<Tbd>analytics setup to be confirmed</Tbd>).
        </p>

        <h2>Where it is stored</h2>
        <p>
          Messages you send through our contact form are emailed to us through Google Workspace. Gift Aid declarations you
          make on our website are kept in a private Google Sheet in Mercy Welfare Trust’s Google Workspace, which only our
          Treasurer can open; we email a confirmation with your details to you and to our Gift Aid team. Our website is
          hosted on Cloudflare and does not keep a copy of what you type.
        </p>

        <h2>How long we keep it</h2>
        <p>
          Gift Aid records are kept for 4 years from your last donation. Other enquiries: <Tbd />.
        </p>

        <h2>Your rights</h2>
        <p>
          You can ask to access, correct or delete your data, or make a complaint, by emailing{' '}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </div>
    </main>
  );
}
