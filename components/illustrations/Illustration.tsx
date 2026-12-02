// T-048: original flat illustrations for page banners and fund cards, drawn as inline SVG so they use the
// design tokens (specs/07-design-system.md §2) through CSS variables: no hard-coded colours, no image files,
// no people's faces. Decorative: each one sits beside a heading that already names the topic, so the SVG
// is hidden from screen readers. Themes echo the old site's imagery (lantern, mosque at sunset, coins,
// housing) without reusing its photos. Which page or fund uses which scene: lib/illustrations.ts.

import type { ReactNode } from 'react';

const C = {
  primary: 'var(--color-primary)',
  deep: 'var(--color-primary-deep)',
  accent: 'var(--color-accent)',
  gold: 'var(--color-gold)',
  goldSoft: 'var(--color-gold-soft)',
  tint: 'var(--color-surface-tint)',
  warm: 'var(--color-surface-warm)',
  white: 'var(--color-surface)',
  border: 'var(--color-border)',
};

const heart = (x: number, y: number, s: number, fill: string) => (
  <path
    transform={`translate(${x} ${y}) scale(${s})`}
    d="M0 -6C0 -11 -7 -13 -10 -9C-13 -5 -9 0 0 7C9 0 13 -5 10 -9C7 -13 0 -11 0 -6Z"
    fill={fill}
  />
);

const sparkle = (x: number, y: number, s = 1) => (
  <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 -6L1.6 -1.6L6 0L1.6 1.6L0 6L-1.6 1.6L-6 0L-1.6 -1.6Z" fill={C.gold} />
);

const coin = (x: number, y: number, r = 9) => (
  <g>
    <circle cx={x} cy={y} r={r} fill={C.gold} />
    <circle cx={x} cy={y} r={r * 0.62} fill="none" stroke={C.goldSoft} strokeWidth={1.6} />
  </g>
);

const ground = <rect x="36" y="128" width="168" height="6" rx="3" fill={C.accent} opacity="0.25" />;

const SCENES = {
  /** Cupped hands holding a heart: helping humanity (home, general giving). */
  handsHeart: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      {heart(120, 66, 2.4, C.gold)}
      <path d="M58 92C80 92 96 100 120 112C144 100 160 92 182 92L176 108C158 108 144 116 120 128C96 116 82 108 64 108Z" fill={C.primary} />
      <path d="M58 92C62 84 70 82 78 86L96 98C88 96 72 94 58 92Z" fill={C.accent} />
      <path d="M182 92C178 84 170 82 162 86L144 98C152 96 168 94 182 92Z" fill={C.accent} />
      {sparkle(70, 46)}
      {sparkle(176, 52, 0.8)}
      {sparkle(160, 30, 0.6)}
    </>
  ),
  /** A house and a growing sapling: projects since 2011 (about). */
  houseSapling: (
    <>
      <circle cx="120" cy="76" r="62" fill={C.tint} />
      <circle cx="174" cy="40" r="12" fill={C.goldSoft} />
      {ground}
      <rect x="78" y="80" width="64" height="48" fill={C.white} stroke={C.primary} strokeWidth="3" />
      <path d="M70 84L110 50L150 84Z" fill={C.primary} />
      <rect x="102" y="100" width="16" height="28" fill={C.accent} />
      <rect x="86" y="92" width="12" height="12" fill={C.goldSoft} stroke={C.primary} strokeWidth="2" />
      <rect x="122" y="92" width="12" height="12" fill={C.goldSoft} stroke={C.primary} strokeWidth="2" />
      <path d="M170 128V96" stroke={C.deep} strokeWidth="3" strokeLinecap="round" />
      <path d="M170 104C160 102 154 94 156 86C166 88 171 96 170 104Z" fill={C.accent} />
      <path d="M170 112C180 110 186 102 184 94C174 96 169 104 170 112Z" fill={C.primary} />
    </>
  ),
  /** Water, schooling and homes: the project areas (our projects). */
  projects: (
    <>
      <circle cx="64" cy="82" r="34" fill={C.tint} />
      <circle cx="120" cy="70" r="34" fill={C.warm} />
      <circle cx="176" cy="82" r="34" fill={C.tint} />
      <path d="M64 58C64 58 48 78 48 88C48 97 55 104 64 104C73 104 80 97 80 88C80 78 64 58 64 58Z" fill={C.accent} />
      <path d="M57 90C57 95 60 98 64 98" stroke={C.white} strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <path d="M96 60L120 66L144 60V86L120 92L96 86Z" fill={C.primary} />
      <path d="M120 66V92" stroke={C.goldSoft} strokeWidth="2" />
      <path d="M101 64L116 68M101 70L116 74M124 68L139 64M124 74L139 70" stroke={C.goldSoft} strokeWidth="1.6" />
      <rect x="160" y="80" width="32" height="24" fill={C.white} stroke={C.primary} strokeWidth="2.5" />
      <path d="M154 82L176 62L198 82Z" fill={C.primary} />
      <rect x="171" y="90" width="10" height="14" fill={C.gold} />
      {sparkle(120, 28, 0.8)}
    </>
  ),
  /** A coin going into a donation box marked with a heart (donate). */
  donationBox: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      {ground}
      <rect x="80" y="74" width="80" height="54" rx="6" fill={C.primary} />
      <rect x="80" y="74" width="80" height="12" rx="4" fill={C.deep} />
      <rect x="104" y="78" width="32" height="4" rx="2" fill={C.tint} />
      {heart(120, 108, 1.6, C.gold)}
      {coin(120, 52, 10)}
      <path d="M120 64V70" stroke={C.gold} strokeWidth="2" strokeDasharray="2 3" />
      {sparkle(88, 44, 0.8)}
      {sparkle(156, 40)}
    </>
  ),
  /** Balanced scales with coins: fairness and purification of wealth (Zakat). */
  coinsScale: (
    <>
      <circle cx="120" cy="76" r="62" fill={C.tint} />
      {ground}
      <path d="M120 40V122" stroke={C.primary} strokeWidth="4" strokeLinecap="round" />
      <path d="M100 126H140" stroke={C.primary} strokeWidth="6" strokeLinecap="round" />
      <path d="M72 52H168" stroke={C.primary} strokeWidth="4" strokeLinecap="round" />
      <circle cx="120" cy="40" r="5" fill={C.gold} />
      <path d="M72 52L60 84M72 52L84 84M168 52L156 84M168 52L180 84" stroke={C.accent} strokeWidth="1.6" />
      <path d="M56 84H88C88 92 80 98 72 98C64 98 56 92 56 84Z" fill={C.primary} />
      <path d="M152 84H184C184 92 176 98 168 98C160 98 152 92 152 84Z" fill={C.primary} />
      <rect x="62" y="74" width="20" height="5" rx="2.5" fill={C.gold} />
      <rect x="64" y="69" width="16" height="5" rx="2.5" fill={C.goldSoft} />
      <rect x="62" y="64" width="20" height="5" rx="2.5" fill={C.gold} />
      {coin(168, 74, 8)}
    </>
  ),
  /** A crescent moon and a glowing lantern (Ramadan). */
  lantern: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.primary} />
      <path d="M76 44A20 20 0 1 0 96 70A16 16 0 1 1 76 44Z" fill={C.goldSoft} />
      <path d="M140 22V40" stroke={C.goldSoft} strokeWidth="2" />
      <circle cx="140" cy="84" r="30" fill={C.gold} opacity="0.25" />
      <path d="M130 46H150L146 52H134Z" fill={C.gold} />
      <path d="M134 52H146L156 72L146 112H134L124 72Z" fill={C.goldSoft} stroke={C.gold} strokeWidth="2" />
      <path d="M140 52V112M124 72H156" stroke={C.gold} strokeWidth="1.5" />
      <path d="M132 112H148L144 118H136Z" fill={C.gold} />
      <circle cx="140" cy="40" r="4" fill="none" stroke={C.gold} strokeWidth="2" />
      {sparkle(100, 100, 0.7)}
      {sparkle(170, 50, 0.8)}
      {sparkle(86, 120, 0.5)}
    </>
  ),
  /** Open hands with a heart and a sprouting leaf: giving freely (Sadaqah). */
  openHands: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      <path d="M62 100C62 88 70 80 82 84L112 98V126H92C76 126 62 114 62 100Z" fill={C.primary} />
      <path d="M178 100C178 88 170 80 158 84L128 98V126H148C164 126 178 114 178 100Z" fill={C.primary} />
      <path d="M68 92L82 70C86 64 92 68 90 74L84 90" fill={C.accent} />
      <path d="M172 92L158 70C154 64 148 68 150 74L156 90" fill={C.accent} />
      {heart(120, 72, 1.8, C.gold)}
      <path d="M120 60V44" stroke={C.accent} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M120 50C112 48 108 42 110 36C118 38 121 44 120 50Z" fill={C.accent} />
      <path d="M120 46C128 44 132 38 130 32C122 34 119 40 120 46Z" fill={C.primary} />
    </>
  ),
  /** A bowl of food with dates: feeding someone in need (Fidyah). */
  meal: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      {ground}
      <path d="M100 58C96 52 104 48 100 40M120 56C116 50 124 46 120 38M140 58C136 52 144 48 140 40" stroke={C.accent} strokeWidth="2.5" fill="none" strokeLinecap="round" opacity="0.7" />
      <ellipse cx="120" cy="80" rx="46" ry="8" fill={C.goldSoft} />
      <path d="M74 80H166C166 104 146 122 120 122C94 122 74 104 74 80Z" fill={C.primary} />
      <path d="M86 92H154" stroke={C.goldSoft} strokeWidth="2" opacity="0.6" />
      <ellipse cx="182" cy="118" rx="18" ry="7" fill={C.goldSoft} stroke={C.gold} strokeWidth="2" />
      <circle cx="176" cy="117" r="1.6" fill={C.gold} />
      <circle cx="184" cy="119" r="1.6" fill={C.gold} />
      <circle cx="190" cy="116" r="1.6" fill={C.gold} />
    </>
  ),
  /** Several plates of food side by side: meals for many (Kaffarah). */
  meals: (
    <>
      <circle cx="120" cy="76" r="62" fill={C.tint} />
      {[72, 120, 168].map((x, i) => (
        <g key={x}>
          <ellipse cx={x} cy={i === 1 ? 84 : 96} rx="24" ry="10" fill={C.white} stroke={C.primary} strokeWidth="2.5" />
          <ellipse cx={x} cy={i === 1 ? 82 : 94} rx="13" ry="5" fill={i === 1 ? C.gold : C.accent} />
        </g>
      ))}
      <rect x="40" y="110" width="160" height="6" rx="3" fill={C.primary} opacity="0.85" />
      <path d="M56 116V130M184 116V130" stroke={C.primary} strokeWidth="4" strokeLinecap="round" />
      {sparkle(120, 50)}
      {sparkle(76, 64, 0.6)}
      {sparkle(166, 64, 0.6)}
    </>
  ),
  /** A dome and minarets against the setting sun (Lillah, places of worship). */
  mosqueSunset: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.goldSoft} />
      <circle cx="120" cy="92" r="34" fill={C.gold} opacity="0.55" />
      <rect x="58" y="128" width="124" height="6" rx="3" fill={C.deep} />
      <path d="M92 128V96H148V128Z" fill={C.primary} />
      <path d="M96 96C96 78 108 66 120 60C132 66 144 78 144 96Z" fill={C.primary} />
      <path d="M120 60V50" stroke={C.primary} strokeWidth="2.5" />
      <path d="M116 46A5 5 0 1 0 122 52A4 4 0 1 1 116 46Z" fill={C.primary} />
      <rect x="72" y="70" width="10" height="58" fill={C.deep} />
      <path d="M70 70L77 56L84 70Z" fill={C.deep} />
      <rect x="158" y="70" width="10" height="58" fill={C.deep} />
      <path d="M156 70L163 56L170 70Z" fill={C.deep} />
      <path d="M112 128V112C112 106 128 106 128 112V128Z" fill={C.goldSoft} opacity="0.8" />
    </>
  ),
  /** Coins growing with a plus sign: Gift Aid adds to a donation. */
  giftAid: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      {ground}
      <rect x="70" y="112" width="36" height="8" rx="4" fill={C.gold} />
      <rect x="72" y="104" width="32" height="8" rx="4" fill={C.goldSoft} />
      <rect x="70" y="96" width="36" height="8" rx="4" fill={C.gold} />
      <rect x="72" y="88" width="32" height="8" rx="4" fill={C.goldSoft} />
      <circle cx="120" cy="96" r="10" fill={C.primary} />
      <path d="M120 90V102M114 96H126" stroke={C.white} strokeWidth="3" strokeLinecap="round" />
      {coin(160, 92, 16)}
      <path d="M150 62L170 42M170 42H158M170 42V54" stroke={C.accent} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {sparkle(96, 60, 0.8)}
    </>
  ),
  /** A bank building with a coin (bank transfer). */
  bank: (
    <>
      <circle cx="120" cy="76" r="62" fill={C.tint} />
      <path d="M72 66L120 38L168 66Z" fill={C.primary} />
      <rect x="76" y="66" width="88" height="8" fill={C.deep} />
      {[84, 104, 126, 146].map((x) => (
        <rect key={x} x={x} y="78" width="10" height="38" fill={C.white} stroke={C.primary} strokeWidth="2" />
      ))}
      <rect x="70" y="116" width="100" height="8" fill={C.primary} />
      <rect x="64" y="124" width="112" height="6" rx="2" fill={C.deep} />
      {coin(120, 54, 7)}
      {sparkle(176, 40, 0.8)}
    </>
  ),
  /** An envelope sealed with a heart, and a reply bubble (contact). */
  envelope: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      <rect x="66" y="58" width="96" height="64" rx="6" fill={C.white} stroke={C.primary} strokeWidth="3" />
      <path d="M68 62L114 96L160 62" stroke={C.primary} strokeWidth="3" fill="none" strokeLinejoin="round" />
      {heart(114, 98, 1.3, C.gold)}
      <path d="M150 34H190C196 34 200 38 200 44V62C200 68 196 72 190 72H170L160 82V72H150C144 72 140 68 140 62V44C140 38 144 34 150 34Z" fill={C.accent} />
      <circle cx="158" cy="53" r="3" fill={C.white} />
      <circle cx="170" cy="53" r="3" fill={C.white} />
      <circle cx="182" cy="53" r="3" fill={C.white} />
    </>
  ),
  /** Two speech bubbles and a heart: being listened to (counselling). */
  conversation: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      <path d="M62 46H130C138 46 144 52 144 60V88C144 96 138 102 130 102H96L80 116V102H62C54 102 48 96 48 88V60C48 52 54 46 62 46Z" fill={C.primary} />
      <path d="M118 74H178C186 74 192 80 192 88V110C192 118 186 124 178 124H166V136L152 124H118C110 124 104 118 104 110V88C104 80 110 74 118 74Z" fill={C.accent} />
      {heart(148, 100, 1.5, C.goldSoft)}
      <path d="M66 64H118M66 76H104" stroke={C.goldSoft} strokeWidth="3" strokeLinecap="round" opacity="0.7" />
    </>
  ),
  /** An open book with a growing leaf: education. */
  books: (
    <>
      <circle cx="120" cy="78" r="62" fill={C.tint} />
      {ground}
      <path d="M120 86C104 76 86 74 66 78V122C86 118 104 120 120 128Z" fill={C.white} stroke={C.primary} strokeWidth="3" strokeLinejoin="round" />
      <path d="M120 86C136 76 154 74 174 78V122C154 118 136 120 120 128Z" fill={C.white} stroke={C.primary} strokeWidth="3" strokeLinejoin="round" />
      <path d="M76 90C88 88 100 90 110 94M76 100C88 98 100 100 110 104M130 94C140 90 152 88 164 90M130 104C140 100 152 98 164 100" stroke={C.border} strokeWidth="2" fill="none" />
      <path d="M120 84V58" stroke={C.accent} strokeWidth="3" strokeLinecap="round" />
      <path d="M120 66C108 64 102 54 106 44C118 48 122 58 120 66Z" fill={C.accent} />
      <path d="M120 60C132 58 138 48 134 38C122 42 118 52 120 60Z" fill={C.primary} />
      {sparkle(156, 46, 0.8)}
    </>
  ),
  /** A home with a heart in the window: caring for orphans and children. */
  houseHeart: (
    <>
      <circle cx="120" cy="76" r="62" fill={C.tint} />
      {ground}
      <rect x="84" y="78" width="72" height="50" fill={C.white} stroke={C.primary} strokeWidth="3" />
      <path d="M74 82L120 44L166 82Z" fill={C.accent} />
      <rect x="138" y="52" width="10" height="18" fill={C.primary} />
      <rect x="96" y="90" width="22" height="20" rx="3" fill={C.goldSoft} stroke={C.primary} strokeWidth="2" />
      {heart(107, 101, 0.8, C.gold)}
      <path d="M128 128V102C128 96 146 96 146 102V128Z" fill={C.primary} />
      {sparkle(64, 52, 0.8)}
      {sparkle(178, 98, 0.6)}
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IllustrationName = keyof typeof SCENES;
export const ILLUSTRATION_NAMES = Object.keys(SCENES) as IllustrationName[];

export default function Illustration({ name, className }: { name: IllustrationName; className?: string }) {
  return (
    <svg className={className ? `illustration ${className}` : 'illustration'} viewBox="0 0 240 160" aria-hidden="true" focusable="false" data-illustration={name}>
      {SCENES[name]}
    </svg>
  );
}
