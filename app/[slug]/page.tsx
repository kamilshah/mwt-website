// Editor-managed pages: one per content/pages/<slug>.md (edited in the CMS at /admin/).
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import JsonLd, { breadcrumbJsonLd } from '@/components/seo/JsonLd';
import { contentPagePath, getPage, listPages } from '@/lib/content/pages';
import { imageSize } from '@/lib/images/dimensions';
import { pageMetadata } from '@/lib/seo/metadata';
import PageBanner from '@/components/illustrations/PageBanner';
import { guideIllustration } from '@/lib/illustrations';

export const dynamicParams = false;

export function generateStaticParams() {
  return listPages().map((p) => ({ slug: p.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = getPage((await params).slug);
  if (!page) return {};
  return pageMetadata({ title: page.title, description: page.description, path: contentPagePath(page.slug) });
}

export default async function ContentPageRoute({ params }: Props) {
  const page = getPage((await params).slug);
  if (!page) notFound();
  const hero = page.hero ? { ...page.hero, ...(await imageSize(page.hero.image)) } : null;

  return (
    <main id="main" className="site-main">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: page.title, path: contentPagePath(page.slug) },
        ])}
      />
      <article className="container content-page">
        {hero ? <h1>{page.title}</h1> : <PageBanner title={page.title} illustration={guideIllustration(page.slug)} />}
        {hero ? (
          <Image
            src={hero.image}
            alt={hero.alt}
            width={hero.width}
            height={hero.height}
            sizes="(max-width: 992px) 100vw, 960px"
            priority
            className="content-page__hero"
          />
        ) : null}
        <ReactMarkdown
          skipHtml
          disallowedElements={['img']}
          components={{
            // The page title is the only h1.
            h1: ({ children }) => <h2>{children}</h2>,
            a: ({ href = '', children }) =>
              href.startsWith('/') || href.startsWith('#') || href.startsWith('mailto:') ? (
                <Link href={href}>{children}</Link>
              ) : (
                <a href={href} rel="noopener noreferrer" target="_blank">
                  {children}
                </a>
              ),
          }}
        >
          {page.body}
        </ReactMarkdown>
      </article>
    </main>
  );
}
