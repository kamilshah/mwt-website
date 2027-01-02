// Which photos a fund page shows (specs/07 §6): the banner is a different photo from the fund's card on
// /donate/ when the fund has another published landscape photo (owner, 2026-12-02), so a donor who opens a
// fund sees something new. A photo that names a section of the description stays beside it (T-130). Portrait photos crop badly in the 21:9 banner, so they stay in the gallery.
// Without such a photo the banner falls back to the card photo. The gallery never repeats the banner.
import type { Fund } from './fund';
import { GALLERY_MAX } from './gallery';

export type FundGalleryPhoto = NonNullable<Fund['gallery']>[number];
export type FundBanner = { src: string; alt: string; focus?: string };

export function pickFundPhotos(
  fund: Pick<Fund, 'image' | 'gallery'>,
  isLandscape: (src: string) => boolean,
): { banner: FundBanner | null; gallery: FundGalleryPhoto[] } {
  // Hidden photos (published: false) are kept for later use and never shown.
  const published = (fund.gallery ?? []).filter((g) => g.published !== false);
  const other = published.find((g) => g.src !== fund.image?.src && !g.section && isLandscape(g.src));
  const pick = other ?? fund.image;
  const banner = pick ? { src: pick.src, alt: pick.alt, ...(pick.focus ? { focus: pick.focus } : {}) } : null;
  const gallery = published.filter((g) => g.src !== banner?.src).slice(0, GALLERY_MAX);
  return { banner, gallery };
}
