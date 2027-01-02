import Link from 'next/link';
import FundCard from '@/components/donation/FundCard';
import JsonLd, { breadcrumbJsonLd } from '@/components/seo/JsonLd';
import { PROJECT_FUNDS } from '@/lib/content/catalog';
import { pageMetadata } from '@/lib/seo/metadata';
import PageBanner from '@/components/illustrations/PageBanner';
import { PAGE_ILLUSTRATIONS } from '@/lib/illustrations';

export const metadata = pageMetadata({
  title: 'Our Projects',
  description: 'Mercy Welfare Trust projects you can support, including orphans and needy children, education, Madinah Project and the Ahlul Bayt Fund.',
  path: '/our-projects',
});

const PROJECTS = PROJECT_FUNDS;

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
        <PageBanner title="Our Projects" illustration={PAGE_ILLUSTRATIONS['/our-projects/']} />
        <p>
          Choose a project to support. 100% of your donation goes to the project you choose.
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
        <p>
          You can also read about the <Link href="/our-projects/past/">past projects</Link> our donors have made possible.
        </p>
      </div>
    </main>
  );
}
