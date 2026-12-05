// CMS claims check (REQ-CMS-001, T-067). Made-up facts and text; no real charity's figures.
import { describe, expect, it } from 'vitest';
import { checkClaims, currentFacts, findClaims, unsupportedClaims, type ApprovedFact } from './claims.ts';

const kinds = (text: string) => findClaims(text).map((c) => [c.kind, c.text]);
const facts: ApprovedFact[] = [
  { id: 'f1', text: 'Volunteers cleared 1,200 bags of litter in 2026.' },
  { id: 'f2', text: 'A family pack costs £40.' },
  { id: 'f3', text: 'The river project started on 3 March 2025.', reviewBy: '2027-01-01' },
  { id: 'f4', text: '“Clean water changed our village,” said a resident.' },
];
const today = '2026-12-05';

describe('findClaims', () => {
  it('finds amounts, percentages, dates, figures, quotations and titled names, each once', () => {
    expect(kinds('We raised £12,500 (95% of the target) by 14 May 2026, helping 300 families.')).toEqual([
      ['money', '£12,500'], ['percentage', '95%'], ['date', '14 May 2026'], ['number', '300'],
    ]);
    expect(kinds('Gifts of 25 pounds, £2.5m in total, 10 per cent more since March 2024.')).toEqual([
      ['money', '25 pounds'], ['money', '£2.5m'], ['percentage', '10 per cent'], ['date', 'March 2024'],
    ]);
    expect(kinds('“It saved my life,” said Mrs Example Person on 2025-06-01.')).toEqual([
      ['quotation', '“It saved my life,”'], ['person', 'Mrs Example Person'], ['date', '2025-06-01'],
    ]);
    expect(kinds('Since 2011 we have worked with Dr Sample.')).toEqual([['date', '2011'], ['person', 'Dr Sample']]);
  });

  it('finds nothing in plain prose', () => {
    expect(findClaims('Help volunteers keep local rivers clean.')).toEqual([]);
  });
});

describe('unsupportedClaims', () => {
  it('accepts claims an approved fact states, ignoring thousands separators, case and quote style', () => {
    expect(unsupportedClaims('Our volunteers cleared 1200 bags in 2026.', facts, today)).toEqual([]);
    expect(unsupportedClaims('A family pack costs £40.', facts, today)).toEqual([]);
    expect(unsupportedClaims('"Clean water changed our village," one resident told us.', facts, today)).toEqual([]);
  });

  it('flags invented figures, amounts, quotes and names, matching whole figures only', () => {
    expect(unsupportedClaims('A pack costs £4 and lasts 6 days.', facts, today).map((c) => c.text)).toEqual(['£4', '6']);
    const text = 'A family pack costs £45 and feeds 6 people. “Best charity ever,” said Mr Invented.';
    expect(unsupportedClaims(text, facts, today).map((c) => c.text)).toEqual(['£45', '6', '“Best charity ever,”', 'Mr Invented']);
  });

  it('stops trusting a fact after its review date', () => {
    expect(unsupportedClaims('The project started on 3 March 2025.', facts, today)).toEqual([]);
    expect(unsupportedClaims('The project started on 3 March 2025.', facts, '2027-01-02').map((c) => c.text)).toEqual(['3 March 2025']);
    expect(currentFacts(facts, '2027-01-02').map((f) => f.id)).toEqual(['f1', 'f2', 'f4']);
  });
});

describe('checkClaims', () => {
  it('walks every prose field of a draft and reports paths, skipping links, references and settings', () => {
    const draft = {
      template: 'appeal',
      slug: 'projects/2026',
      schedule: { start: '2027-03-01' },
      blocks: [
        { type: 'hero', heading: 'Clear 1,200 bags in 2026', action: { label: 'Give £40', href: '/give/2026/' } },
        { type: 'faq', items: [{ question: 'How much?', answer: 'About £45 per family.' }] },
        { type: 'gallery', images: [{ mediaId: 'img-2026', alt: 'Volunteers', showsPeople: true, consentRef: 'c-0001' }] },
      ],
    };
    expect(checkClaims(draft, facts, today)).toEqual([{ kind: 'money', text: '£45', index: 6, path: 'blocks[1].items[0].answer' }]);
  });
});
