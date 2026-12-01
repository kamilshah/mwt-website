// Rules for editor-managed pages in content/pages/<slug>.md (specs/06). Shared by the site build,
// the CI check (scripts/check-content.mjs) and tests. No imports, so Node can run it directly.

export type PageImage = {
  image: string;
  alt: string;
  shows_people?: boolean;
  consent_ref?: string;
};

export type PageFrontmatter = {
  title?: unknown;
  description?: unknown;
  published?: unknown;
  hero?: unknown;
  /** The text names or describes identifiable real people (beneficiaries). */
  names_real_people?: unknown;
  /** Reference of the signed consent record(s), kept outside the website (constitution R6). */
  consent_ref?: unknown;
};

/** Paths that already belong to the app and cannot be used as page names. */
export const RESERVED_SLUGS = new Set([
  'about',
  'about-us',
  'admin',
  'api',
  'bank-transfer',
  'contact',
  'contact-us',
  'donate',
  'gift-aid-form',
  'img',
  'images',
  'our-projects',
  'privacy-policy',
  '100-donation-policy',
  'product',
  'product-category',
  'robots.txt',
  'sitemap.xml',
  '_next',
  '404',
]);

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UPLOAD_RE = /^\/images\/[a-z0-9/_-]+\.(jpg|jpeg|png|webp)$/;

function checkImage(img: unknown, label: string, imageExists: (src: string) => boolean): string[] {
  const errors: string[] = [];
  if (!img || typeof img !== 'object') return [`${label}: missing image details`];
  const { image, alt, shows_people, consent_ref } = img as Record<string, unknown>;
  if (typeof image !== 'string' || !UPLOAD_RE.test(image)) {
    errors.push(`${label}: image must be a JPG, PNG or WebP under /images/ with a lowercase-hyphen name`);
  } else if (!imageExists(image)) {
    errors.push(`${label}: image file ${image} was not found`);
  }
  if (typeof alt !== 'string' || alt.trim().length < 5) errors.push(`${label}: add alt text describing the image (at least 5 characters)`);
  else if (alt.trim().length > 150) errors.push(`${label}: alt text must be 150 characters or fewer`);
  else if (/^(image|photo|picture|img)\b/i.test(alt.trim()) || /\.(jpe?g|png|webp)$/i.test(alt.trim()))
    errors.push(`${label}: alt text should describe what the image shows, not "image" or a file name`);
  if (shows_people === true && (typeof consent_ref !== 'string' || !consent_ref.trim()))
    errors.push(`${label}: photos of people need a consent reference (constitution R6)`);
  return errors;
}

/** Returns a list of plain-English problems; empty means the page is valid. */
export function validatePage(
  slug: string,
  data: PageFrontmatter,
  body: string,
  imageExists: (src: string) => boolean = () => true,
): string[] {
  const errors: string[] = [];
  if (!SLUG_RE.test(slug)) errors.push('Page name (file name) must use lowercase letters, numbers and hyphens only');
  if (RESERVED_SLUGS.has(slug)) errors.push(`Page name "${slug}" is already used by the website; choose another`);

  const title = typeof data.title === 'string' ? data.title.trim() : '';
  if (title.length < 3 || title.length > 60) errors.push('Title must be between 3 and 60 characters');

  const description = typeof data.description === 'string' ? data.description.trim() : '';
  if (description.length < 50 || description.length > 160)
    errors.push('Summary (used by search engines) must be between 50 and 160 characters');

  if (data.published !== undefined && typeof data.published !== 'boolean') errors.push('Published must be yes or no');
  if (data.hero !== undefined && data.hero !== null) errors.push(...checkImage(data.hero, 'Main image', imageExists));

  if (data.names_real_people !== undefined && typeof data.names_real_people !== 'boolean')
    errors.push('"Names real people" must be yes or no');
  const consent = typeof data.consent_ref === 'string' ? data.consent_ref.trim() : '';
  if (data.names_real_people === true && data.published !== false && !consent)
    errors.push('This page names real people: add the consent reference before publishing (constitution R6)');

  const text = body.trim();
  if (text.length < 50) errors.push('Page text must be at least 50 characters');
  if (/<\/?[a-z!][^>]*>/i.test(text)) errors.push('Page text cannot contain HTML code; use the editor formatting buttons');
  if (/!\[[^\]]*\]\(/.test(text)) errors.push('Images inside the page text are not supported; use the main image field');
  return errors;
}
