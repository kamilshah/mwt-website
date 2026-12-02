import { fitDescription, MAX_DESCRIPTION } from './metadata';

describe('fitDescription', () => {
  it('uses the longest option that fits, and trims the last at a word when none fits', () => {
    expect(fitDescription(['Short one.', 'A somewhat longer option that still fits.'])).toBe('A somewhat longer option that still fits.');
    const long = 'word '.repeat(60).trim();
    const out = fitDescription([long]);
    expect(out.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
    expect(out.endsWith('word…')).toBe(true);
  });
});
