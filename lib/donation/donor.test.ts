import { describe, expect, it } from 'vitest';
import { FORM_POSTCODE } from '../../tests/helpers/privacy-samples.mjs';
import { EMPTY_DONOR, normaliseDonor, normalisePhone, phoneError, UK, validateDonor } from './donor';

// Plain tokens only: no names, streets or real postcodes, even made-up ones (AGENTS.md §3).
const EMAIL = ['donor', 'example.org'].join('@');
const UK_DONOR = {
  ...EMPTY_DONOR,
  firstName: 'Token-Alpha',
  surname: 'Token-Bravo',
  email: EMAIL,
  houseNameOrNumber: 'Token-Charlie',
  street: 'Token-Delta',
  town: 'Token-Echo',
  postcode: FORM_POSTCODE.toLowerCase().replace(' ', ''),
};
const OVERSEAS = { ...UK_DONOR, country: 'Example Country', postcode: 'TOKEN 00' };

describe('validateDonor (owner, 2026-12-02: address required for every donor)', () => {
  it('requires name, email and home address even without Gift Aid', () => {
    const errors = validateDonor(normaliseDonor(EMPTY_DONOR), { giftAid: false, declared: false });
    expect(Object.keys(errors).sort()).toEqual(['email', 'firstName', 'houseNameOrNumber', 'postcode', 'street', 'surname', 'town']);
  });

  it('accepts a complete UK donor and normalises the postcode', () => {
    const v = normaliseDonor(UK_DONOR);
    expect(v.postcode).toBe(FORM_POSTCODE);
    expect(validateDonor(v, { giftAid: false, declared: false })).toEqual({});
  });

  it('accepts an overseas address with its own postal code format, or none', () => {
    expect(validateDonor(normaliseDonor(OVERSEAS), { giftAid: false, declared: false })).toEqual({});
    expect(validateDonor(normaliseDonor({ ...OVERSEAS, postcode: '' }), { giftAid: false, declared: false })).toEqual({});
    expect(validateDonor(normaliseDonor({ ...OVERSEAS, country: ' ' }), { giftAid: false, declared: false }).country).toBe('Enter your country.');
  });

  it('Gift Aid needs the declaration and a UK home address', () => {
    expect(validateDonor(normaliseDonor(UK_DONOR), { giftAid: true, declared: false }).declaration).toMatch(/Tick the box/);
    expect(validateDonor(normaliseDonor(UK_DONOR), { giftAid: true, declared: true })).toEqual({});
    expect(validateDonor(normaliseDonor(OVERSEAS), { giftAid: true, declared: true }).country).toMatch(/UK home address/);
    expect(UK).toBe('United Kingdom');
  });
});

describe('phone (T-097, #189): optional', () => {
  it('accepts blank, UK and overseas numbers, and tidies spaces', () => {
    expect(normalisePhone('  00000   000000 ')).toBe('00000 000000');
    for (const ok of ['', '00000 000000', '+00 0000 000000', '(00000) 000-000 x12']) expect(phoneError(ok)).toBeUndefined();
  });

  it('refuses words, too few digits and more than 30 characters, without repeating them', () => {
    for (const bad of ['call me', '12345', '0'.repeat(31)]) {
      expect(phoneError(bad)).toMatch(/phone number/);
      expect(phoneError(bad)).not.toContain(bad);
    }
  });
});
