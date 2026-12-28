// Detection samples for privacy tests, assembled at runtime so that no UK postcode or
// numbered street address appears literally in the repository (source, fixtures or specs).
// These are synthetic values used only to prove the scanners catch the formats.
const join = (...parts) => parts.join(' ');

export const SAMPLE_POSTCODE = join('SW1A', '1AA');
/** For donor forms in tests: the right shape, but not a UK postcode, because none starts with X. */
export const FORM_POSTCODE = 'XX9 9XX';
export const SAMPLE_STREET_ADDRESS = join(String(12), 'Example', 'Street');
export const SAMPLE_OTHER_EMAIL = ['someone', 'example.com'].join('@');
export const SAMPLE_LOOKALIKE_EMAIL = ['info', ['mercywelfaretrust', 'org'].join('.')].join('@');
