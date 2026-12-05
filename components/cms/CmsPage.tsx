// CMS page rendering (REQ-CMS-001, T-062): turns a validated page (lib/cms) into the main content of a page.
// Server-only and framework-neutral: no next/link, next/image, hooks or 'use client', and only relative imports,
// so a Pages Function can render it with react-dom/server (T-063) and the charity platform's public site can reuse
// it unchanged. It adds no visible text of its own; every word comes from the page. Styling reuses the site's
// token-based classes in app/globals.css.
import type { ReactNode } from 'react';
import type { Block, Image, Inline, PageContent, RichNode } from '../../lib/cms/index.ts';

/** Where a media item is served from. Returns undefined for an unknown item, which is then left out. */
export type MediaResolver = (mediaId: string) => { readonly src: string; readonly width: number; readonly height: number } | undefined;

const SAFE_SRC = /^(\/(?![/\\])|https:\/\/)/;

function Img({ image, media, className, eager = false }: { image: Image; media: MediaResolver; className?: string; eager?: boolean }) {
  const found = media(image.mediaId);
  if (!found || !SAFE_SRC.test(found.src)) return null;
  return (
    // A plain img on purpose: next/image needs the Next.js runtime, which a Pages Function or the platform's
    // public site doesn't have. Width and height are always set, so the layout doesn't shift.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={found.src}
      width={found.width}
      height={found.height}
      alt={image.decorative ? '' : image.alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className={className}
    />
  );
}

function Inlines({ content }: { content: readonly Inline[] }) {
  return content.map((span, i) => {
    const text: ReactNode = span.strong ? <strong>{span.text}</strong> : span.text;
    return span.href ? (
      <a key={i} href={span.href}>
        {text}
      </a>
    ) : (
      <span key={i}>{text}</span>
    );
  });
}

function Rich({ node }: { node: RichNode }) {
  if (node.kind === 'heading') return node.level === 2 ? <h2>{node.text}</h2> : <h3>{node.text}</h3>;
  if (node.kind === 'paragraph') return <p><Inlines content={node.content} /></p>;
  const items = node.items.map((item, i) => (
    <li key={i}>
      <Inlines content={item} />
    </li>
  ));
  return node.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
}

function BlockView({ block, id, media, first }: { block: Block; id: string; media: MediaResolver; first: boolean }) {
  switch (block.type) {
    case 'hero':
      return (
        <section className="hero" aria-labelledby={id}>
          <h2 id={id}>{block.heading}</h2>
          {block.text ? <p className="lead">{block.text}</p> : null}
          {block.image ? <Img image={block.image} media={media} className="content-page__hero" eager={first} /> : null}
          {block.action ? (
            <p>
              <a className="button" href={block.action.href}>
                {block.action.label}
              </a>
            </p>
          ) : null}
        </section>
      );
    case 'richText':
      return (
        <div className="cms-rich-text">
          {block.content.map((node, i) => (
            <Rich key={i} node={node} />
          ))}
        </div>
      );
    case 'cardList': {
      // Card titles sit one level below the list's heading; without a heading they are section headings.
      const Title = block.heading ? 'h3' : 'h2';
      return (
        <section className="section" {...(block.heading ? { 'aria-labelledby': id } : {})}>
          {block.heading ? <h2 id={id}>{block.heading}</h2> : null}
          <ul className="fund-grid">
            {block.cards.map((card, i) => (
              <li key={i} className="card">
                {card.image ? <Img image={card.image} media={media} /> : null}
                <Title>
                  <a href={card.href}>{card.title}</a>
                </Title>
                <p>{card.text}</p>
              </li>
            ))}
          </ul>
        </section>
      );
    }
    case 'gallery':
      return (
        <section className="fund-gallery" {...(block.heading ? { 'aria-labelledby': id } : {})}>
          {block.heading ? <h2 id={id}>{block.heading}</h2> : null}
          <ul>
            {block.images.map((image, i) => (
              <li key={i}>
                <figure>
                  <div className="fund-gallery__media">
                    <Img image={image} media={media} />
                  </div>
                  {image.caption ? <figcaption>{image.caption}</figcaption> : null}
                </figure>
              </li>
            ))}
          </ul>
        </section>
      );
    case 'callToAction':
      return (
        <section className="section section--tint cta-band" aria-labelledby={id}>
          <div>
            <h2 id={id}>{block.heading}</h2>
            {block.text ? <p>{block.text}</p> : null}
          </div>
          <a className="button button--large" href={block.action.href}>
            {block.action.label}
          </a>
        </section>
      );
    case 'faq':
      return (
        <section className="section" {...(block.heading ? { 'aria-labelledby': id } : {})}>
          {block.heading ? <h2 id={id}>{block.heading}</h2> : null}
          {block.items.map((item, i) => (
            <details key={i}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
      );
  }
}

/** The main content of a CMS page: its title as the only h1, then its blocks in order. */
export default function CmsPage({ page, media }: { page: PageContent; media: MediaResolver }) {
  return (
    <article className="container content-page">
      <h1>{page.title}</h1>
      {page.blocks.map((block, i) => (
        <BlockView key={i} block={block} id={`cms-block-${i}`} media={media} first={i === 0} />
      ))}
    </article>
  );
}
