'use client';

// T-095: the "Basket (N)" link in the site header, on every page while the basket has something in it.
// N is the number of funds. It hangs below the header instead of sitting in it, so it never moves the header.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useBasket } from './useBasket';

export default function BasketLink({ knownSlugs }: { knownSlugs: readonly string[] }) {
  const { lines } = useBasket(knownSlugs);
  const onBasketPage = usePathname()?.replace(/\/$/, '') === '/donate/basket';
  if (!lines.length) return null;
  return (
    <div className="container basket-link">
      <Link href="/donate/basket/" className="basket-link__tab" aria-current={onBasketPage ? 'page' : undefined}>
        Basket ({lines.length})
      </Link>
    </div>
  );
}
