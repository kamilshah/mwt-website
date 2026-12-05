// T-047, T-049 (specs/05-gift-aid.md §5, §6): Gift Aid golden cases. Runs every case in
// tests/fixtures/giftaid-golden-cases.json through the real integrations/google-sheet/GiftAid.gs and checks the
// outcome. The fixture is the portable record of today's behaviour (matching, claim eligibility, HMRC schedule
// rows, the retention review flag); cases marked "current-behaviour-pending-approval" are not approved rules.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { loadGiftAidScript } from '../helpers/giftaid-apps-script.mjs';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

const FIXTURE = JSON.parse(readFileSync('tests/fixtures/giftaid-golden-cases.json', 'utf8'));
const AREAS = ['matching', 'claim', 'review'];
const STATUSES = Object.keys(FIXTURE.statuses);

/** Replaces a whole-value placeholder ({postcode}, {email:a}, ...) with its synthetic value. */
function resolve(value) {
  if (typeof value !== 'string' || !/^\{.+\}$/.test(value)) return value;
  if (value === '{postcode}') return SAMPLE_POSTCODE;
  if (value === '{postcode:lower}') return SAMPLE_POSTCODE.toLowerCase();
  if (value === '{postcode:compact-lower}') return SAMPLE_POSTCODE.toLowerCase().replace(/\s+/g, '');
  const email = /^\{email:([a-z0-9]+)(:upper)?\}$/.exec(value);
  if (email) {
    const address = [`donor-${email[1]}`, 'example.org'].join('@');
    return email[2] ? address.toUpperCase() : address;
  }
  throw new Error(`unknown placeholder ${value}`);
}

const date = (v) => (v ? new Date(v) : '');

const declarationRow = (d) => [date(d.received), d.ref, d.title, d.firstName, d.surname, d.house, 'Street', 'Town', resolve(d.postcode), resolve(d.email), 'v', date(d.lastDonation), d.status, ''];
const donationRows = (donations) =>
  donations.flatMap((g) => {
    const row = [date(g.date), g.amount, 'General', 'Bank transfer', resolve(g.email), resolve(g.surname), resolve(g.postcode), g.giftAid, g.matched, '', g.claimed];
    return Array.from({ length: g.repeat ?? 1 }, () => [...row]);
  });

function load(c) {
  return loadGiftAidScript({
    secret: 'golden-case-secret',
    now: Date.parse(c.now),
    rows: c.declarations.map(declarationRow),
    donations: c.area === 'review' ? null : donationRows(c.donations),
  });
}

const cell = (v) => (v instanceof Date ? v.toISOString() : v);
const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj[k]]));

const run = {
  matching(c, gs) {
    assert.deepEqual({ ...gs.context.matchDonations() }, c.expect.result);
    const d = gs.sheets.Donations.data;
    assert.deepEqual(c.expect.donations.map((_, i) => ({ matched: d[i + 1][8] })), c.expect.donations);
    assert.deepEqual(
      c.expect.declarations.map((_, j) => ({ lastDonation: cell(gs.sheetRows[j + 1][11]), status: gs.sheetRows[j + 1][12] })),
      c.expect.declarations,
    );
    assert.equal(gs.sent.length, 0, 'matching sends nothing');
  },
  claim(c, gs) {
    const { expect } = c;
    assert.deepEqual({ ...gs.context.exportGiftAidClaim() }, expect.result);
    const tab = expect.result.tab ? gs.sheets[expect.result.tab].data : null;
    if (tab) assert.equal(tab.length - 1, expect.result.rows, 'one schedule row per claimed donation');
    if (expect.schedule) assert.deepEqual(tab.slice(1).map((r) => [...r]), expect.schedule.map((r) => r.map(resolve)));
    const d = gs.sheets.Donations.data;
    if (expect.claimedIn) assert.deepEqual(expect.claimedIn.map((_, i) => d[i + 1][10]), expect.claimedIn);
    for (const key of ['secondRun', 'thirdRun']) {
      if (!expect[key]) continue;
      const again = gs.context.exportGiftAidClaim();
      assert.deepEqual(pick(again, Object.keys(expect[key])), expect[key], key);
    }
    assert.equal(gs.sent.length, 0, 'the export sends nothing');
    assert.ok(!JSON.stringify(gs.context.exportGiftAidClaim()).includes(SAMPLE_POSTCODE), 'the result carries counts only');
  },
  review(c, gs) {
    assert.equal(gs.context.flagForReview(), c.expect.flagged);
    assert.deepEqual(c.expect.declarations.map((_, j) => ({ status: gs.sheetRows[j + 1][12] })), c.expect.declarations);
    assert.deepEqual(gs.highlighted, c.expect.highlightedRows);
    assert.equal(gs.sent.length, c.expect.emails);
    for (const m of gs.sent) for (const d of c.declarations) assert.ok(!m.body.includes(d.ref), 'review emails carry counts only');
    assert.equal(gs.sheetRows.length, c.declarations.length + 1, 'nothing is deleted');
  },
};

describe('Gift Aid golden cases (tests/fixtures/giftaid-golden-cases.json)', () => {
  it('every case is well formed, uses synthetic placeholders and says whether it is approved', () => {
    assert.equal(FIXTURE.source, 'integrations/google-sheet/GiftAid.gs');
    assert.ok(FIXTURE.cases.length > 0);
    const ids = FIXTURE.cases.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, 'ids are unique');
    for (const c of FIXTURE.cases) {
      assert.ok(AREAS.includes(c.area), `${c.id}: area`);
      assert.ok(STATUSES.includes(c.status), `${c.id}: status`);
      if (c.status === 'current-behaviour-pending-approval') assert.ok(c.approval?.length, `${c.id}: says who must approve`);
      assert.ok(!Number.isNaN(Date.parse(c.now)), `${c.id}: now`);
    }
    const raw = readFileSync('tests/fixtures/giftaid-golden-cases.json', 'utf8');
    assert.ok(!raw.toUpperCase().includes(SAMPLE_POSTCODE.replace(' ', '')), 'no literal postcode');
    assert.ok(!raw.includes('@'), 'no literal email address');
  });

  it('keeps claim eligibility separate from evidence retention', () => {
    assert.ok(FIXTURE.concepts.claimEligibility && FIXTURE.concepts.evidenceRetention && FIXTURE.concepts.claimTimeLimit);
    for (const c of FIXTURE.cases.filter((x) => x.area === 'review')) {
      assert.equal(c.status, 'current-behaviour-pending-approval', `${c.id}: the retention period is not yet approved`);
    }
  });

  for (const area of AREAS) {
    describe(area, () => {
      for (const c of FIXTURE.cases.filter((x) => x.area === area)) {
        it(`${c.id}: ${c.rule}`, () => run[area](c, load(c)));
      }
    });
  }
});
