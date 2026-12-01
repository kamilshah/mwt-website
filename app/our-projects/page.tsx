import Link from 'next/link';
import FundCard from '@/components/donation/FundCard';
import JsonLd, { breadcrumbJsonLd } from '@/components/seo/JsonLd';
import { FUNDS } from '@/lib/content/catalog';
import { pageMetadata } from '@/lib/seo/metadata';
import { DONATION_CATEGORY_SLUGS } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Our Projects',
  description: 'Mercy Welfare Trust projects you can support, including orphans and needy children, education, Madinah Project and the Ahlul Bayth Fund.',
  path: '/our-projects',
});

const PROJECTS = FUNDS.filter((f) => !(DONATION_CATEGORY_SLUGS as readonly string[]).includes(f.slug));

export default function OurProjectsPage() {
  return (
    <main id="main" className="site-main">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: 'Our Projects', path: '/our-projects' },
        ])}
      />
      <div className="container">
        <h1>Our Projects</h1>
        <p>
          Mercy Welfare Trust helps Needy Children and Orphans around the world. Please donate generously to help us achieve
          our cause.
        </p>
        <p>
          You can also give <Link href="/product/zakat/">Zakat</Link> or <Link href="/product/sadaqah/">Sadaqah</Link>, or see
          all funds on the <Link href="/donate/">donate page</Link>.
        </p>
        <ul className="fund-grid" aria-label="Projects">
          {PROJECTS.map((fund) => (
            <li key={fund.slug}>
              <FundCard fund={fund} />
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
