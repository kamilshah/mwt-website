import Illustration, { type IllustrationName } from '@/components/illustrations/Illustration';

/** T-048: page heading with its illustration beside it (stacked above the heading on narrow screens). */
export default function PageBanner({ title, illustration, id }: { title: string; illustration: IllustrationName; id?: string }) {
  return (
    <div className="page-banner">
      <h1 id={id}>{title}</h1>
      <Illustration name={illustration} className="page-banner__art" />
    </div>
  );
}
