// T-128: shows a published page at /pages/<slug>/. The page is drawn by the site's CMS renderer and placed into
// a built copy of the site's own layout (app/page-shell), so it has the same header, footer, styles and headers.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CmsPage from '../../components/cms/CmsPage.tsx';
import { checkPage } from '../cms/page.ts';
import { SITE_URL, TITLE_TEMPLATE } from '../site.ts';
import type { Bucket } from './api.ts';
import { isLiveHost } from './liveHost.ts';
import { SHELL } from './shell.ts';
import * as store from './store.ts';

export type PublicEnv = { STAFF_DB?: store.Db; STAFF_PHOTOS?: Bucket; ASSETS: { fetch(request: Request): Promise<Response> } };

export const SLOT = '<div id="page-maker-slot"></div>';
const escape = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

/**
 * Swaps the layout's metadata for the page's, both in the head and in the copy Next.js keeps in its scripts
 * (which would otherwise put the layout's words back once the page loads). Characters that could end a string in
 * either place are replaced first. The page's own content is never touched.
 */
function fill(source: string, swaps: Record<string, string>): string {
  const [before = '', content = '', after = ''] = source.split(/(<div id="page-maker-slot">[\s\S]*?<\/main>)/);
  const swap = (part: string) =>
    part
      .split(/(<script\b[^>]*>[\s\S]*?<\/script>)/)
      .map((chunk, i) =>
        Object.entries(swaps).reduce((out, [from, to]) => {
          const safe = to.replace(/[\\\u0000-\u001f\u2028\u2029]/g, ' ').replace(/"/g, '”').replace(/</g, '‹').replace(/>/g, '›');
          return out.split(from).join(i % 2 ? safe : escape(safe));
        }, chunk),
      )
      .join('');
  return swap(before) + content + swap(after);
}

export async function handlePublic(request: Request, env: PublicEnv): Promise<Response> {
  const missing = async () => {
    const page = await env.ASSETS.fetch(new Request(new URL('/404.html', request.url)));
    return new Response(page.body, { status: 404, headers: page.headers });
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  const url = new URL(request.url);
  // Only the live site may be indexed (REQ-SEC-001). `_headers` rules don't reach a Function's own answers, so it is set here.
  const live = isLiveHost(url.hostname);
  const unlisted: Record<string, string> = live ? {} : { 'X-Robots-Tag': 'noindex' };
  const db = env.STAFF_DB;
  if (!db || !env.STAFF_PHOTOS) return missing();

  const photo = /^\/pages\/media\/(ph_[a-f0-9]{32})\.jpg$/.exec(url.pathname);
  if (photo) {
    const object = (await store.photoIsLive(db, photo[1]!)) ? await env.STAFF_PHOTOS.get(photo[1]!) : null;
    return object
      ? new Response(await object.arrayBuffer(), { headers: { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=300', ...unlisted } })
      : missing();
  }

  const slug = /^\/pages\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(url.pathname)?.[1];
  if (!slug) return missing();
  if (!url.pathname.endsWith('/')) return Response.redirect(new URL(`/pages/${slug}/`, url).toString(), 308);
  const stored = await store.livePage(db, slug);
  const page = stored ? checkPage(JSON.parse(stored.content)) : null;
  if (!page?.ok) return missing();

  const sizes = new Map<string, { width: number; height: number }>();
  for (const block of page.value.blocks) {
    if (block.type !== 'gallery') continue;
    for (const image of block.images) {
      const size = await store.getPhoto(db, image.mediaId);
      if (size) sizes.set(image.mediaId, size);
    }
  }
  const html = renderToStaticMarkup(
    createElement(CmsPage, { page: page.value, media: (id: string) => (sizes.has(id) ? { src: `/pages/media/${id}.jpg`, ...sizes.get(id)! } : undefined) }),
  );

  const shell = await env.ASSETS.fetch(new Request(new URL('/page-shell/', request.url)));
  const source = await shell.text();
  if (!shell.ok || !source.includes(SLOT)) return new Response('This page can’t be shown just now.', { status: 500 });
  const body = fill(source.replace(SLOT, () => `<div id="page-maker-slot">${html}</div>`), {
    [TITLE_TEMPLATE.replace('%s', () => SHELL.title)]: TITLE_TEMPLATE.replace('%s', () => page.value.title),
    [SHELL.description]: page.value.description,
    [`${SITE_URL}${SHELL.path}`]: `${SITE_URL}/pages/${slug}/`,
    // The empty layout is kept out of search; a page published on the live site is not.
    ...(live ? { 'noindex, nofollow': 'index, follow' } : {}),
  });
  const headers = new Headers(shell.headers);
  headers.delete('ETag');
  headers.delete('Content-Length');
  for (const [name, value] of Object.entries(unlisted)) headers.set(name, value);
  headers.set('Cache-Control', 'no-cache');
  return new Response(request.method === 'HEAD' ? null : body, { headers });
}
