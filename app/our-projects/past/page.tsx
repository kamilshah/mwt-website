import Image from 'next/image';
import Link from 'next/link';
import JsonLd, { breadcrumbJsonLd } from '@/components/seo/JsonLd';
import Illustration, { type IllustrationName } from '@/components/illustrations/Illustration';
import PageBanner from '@/components/illustrations/PageBanner';
import content from '@/content/past-projects.json';
import { PAGE_ILLUSTRATIONS } from '@/lib/illustrations';
import { pageMetadata } from '@/lib/seo/metadata';

type PastProject = {
  id: string;
  title: string;
  place: string;
  years: string;
  text: string;
  source: string;
  image?: { src: string; alt: string; caption: string; source: string; focus?: string; showsPeople?: boolean; consentRef?: string };
  illustration?: string;
};
const PROJECTS: PastProject[] = content.projects;

export const metadata = pageMetadata({
  title: 'Past Projects',
  description:
    'Work Mercy Welfare Trust donors have already made possible, including new homes after the Pakistan floods, earthquake support in Türkiye, ambulances and a mosque.',
  path: '/our-projects/past',
});

export default function PastProjectsPage() {
  return (
    <main id="main" className="site-main">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: 'Our Projects', path: '/our-projects' },
          { name: 'Past Projects', path: '/our-projects/past' },
        ])}
      />
      <div className="container">
        <PageBanner title="Past Projects" illustration={PAGE_ILLUSTRATIONS['/our-projects/past/']} />
        <p>Here is some of the work our donors have already made possible. Thank you to everyone who gave.</p>
        <p>
          To support our work today, see <Link href="/our-projects/">our current projects</Link>.
        </p>
        <ul className="fund-grid" aria-label="Past projects">
          {PROJECTS.map((project) => (
            <li key={project.id}>
              <article className="card card--media card--static">
                {project.image ? (
                  <figure className="card__figure">
                    <div className="card__media">
                      <Image
                        src={project.image.src}
                        alt={project.image.alt}
                        fill
                        sizes="(max-width: 640px) 100vw, 360px"
                        style={{ objectPosition: project.image.focus ?? 'center' }}
                      />
                    </div>
                    <figcaption>{project.image.caption}</figcaption>
                  </figure>
                ) : (
                  <div className="card__media card__media--art">
                    <Illustration name={project.illustration as IllustrationName} className="card__media-art" />
                  </div>
                )}
                <h2>{project.title}</h2>
                <p>
                  <strong>{project.place}</strong>
                  <br />
                  {project.years}
                </p>
                <p>{project.text}</p>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
