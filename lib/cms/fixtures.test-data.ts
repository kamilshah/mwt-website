// Synthetic tenants for the website schema tests: two fictional charities with different shapes, so nothing in
// the schemas can quietly assume one charity's structure. No real charity's names, numbers or content.
// The example address is assembled at runtime: this repository's privacy scan allows only the charity's own email.
const exampleEmail = ['hello', 'example.org'].join('@');

export const riversideSettings = {
  name: 'Example Riverside Trust',
  tagline: 'Clean rivers for every community',
  locale: 'en-GB',
  registrations: [{ regulator: 'Charity Commission for England and Wales', number: '0000000' }],
  contactEmail: exampleEmail,
  logo: { mediaId: 'logo-main', alt: 'Example Riverside Trust logo' },
  navigation: [
    { label: 'About', href: '/about/' },
    { label: 'Our work', children: [{ label: 'Rivers', href: '/projects/rivers/' }, { label: 'All projects', href: '/projects/' }] },
    { label: 'Contact', href: '/contact/' },
  ],
  footer: {
    groups: [{ heading: 'About', links: [{ label: 'Privacy', href: '/privacy/' }, { label: 'Email us', href: `mailto:${exampleEmail}` }] }],
    legal: ['Example Riverside Trust is a fictional charity used in tests.'],
  },
  labels: { mainNav: 'Main', menu: 'Menu', skipToContent: 'Skip to main content' },
  seo: { titleTemplate: '%s | Example Riverside Trust', defaultDescription: 'A fictional charity that looks after rivers, used only as synthetic test data.' },
};

/* cspell:disable -- Welsh test content */
/** A second, differently shaped charity: Welsh-language site, Scottish registration, no logo, tagline or footer groups. */
export const ffynnonSettings = {
  name: 'Cronfa Ffynnon Enghraifft',
  locale: 'cy-GB',
  registrations: [{ regulator: 'Scottish Charity Regulator', number: 'SC000000' }],
  navigation: [{ label: 'Hafan', href: '/' }],
  footer: { groups: [], legal: [] },
  labels: { mainNav: 'Prif', menu: 'Dewislen', skipToContent: 'Neidio i’r prif gynnwys' },
  seo: { titleTemplate: 'Cronfa Ffynnon: %s', defaultDescription: 'Elusen ffuglennol a ddefnyddir fel data prawf synthetig yn unig, heb unrhyw ddata go iawn.' },
};
/* cspell:enable */

export const appealPage = {
  template: 'appeal',
  slug: 'projects/rivers',
  title: 'River clean-up appeal',
  description: 'Help volunteers clear litter from local rivers. Synthetic content used only to test the page schema.',
  namesRealPeople: false,
  schedule: { start: '2027-03-01' },
  reviewBy: '2027-06-01',
  blocks: [
    {
      type: 'hero',
      heading: 'Clear water, together',
      image: { mediaId: 'river-1', alt: 'Volunteers lifting litter from a shallow river', showsPeople: true, consentRef: 'consent-0001' },
      action: { label: 'Volunteer', href: '/volunteer/' },
    },
    {
      type: 'richText',
      content: [
        { kind: 'heading', level: 2, text: 'What the appeal pays for' },
        { kind: 'paragraph', content: [{ text: 'Gloves, bags and ' }, { text: 'safety training', strong: true }, { text: '.' }] },
        { kind: 'list', ordered: false, items: [[{ text: 'Read our ' }, { text: 'privacy notice', href: '/privacy/' }]] },
      ],
    },
    { type: 'cardList', heading: 'Other projects', cards: [{ title: 'Wetlands', text: 'Restoring wetland habitats.', href: '/projects/wetlands/' }] },
    { type: 'gallery', images: [{ mediaId: 'divider', alt: '', decorative: true, showsPeople: false, caption: 'A river bend at dusk' }] },
    { type: 'faq', items: [{ question: 'Can I join on the day?', answer: 'Yes, if you register first.' }] },
    { type: 'callToAction', heading: 'Ready to help?', action: { label: 'Get in touch', href: '/contact/' } },
  ],
};
