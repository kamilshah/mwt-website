// T-051 (REQ-PAY-001): checkout settings are Treasurer-owned. A figure the Treasurer hasn't supplied stays
// null, so none is invented. Online payment is on for the sandbox trial only (T-109, #201).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import settings from '../../content/checkout.json' with { type: 'json' };

describe('checkout settings (content/checkout.json)', () => {
  it('has exactly the documented keys', () => {
    assert.deepEqual(Object.keys(settings).sort(), ['_source', 'donorContributionPercent', 'minimumGiftGbp', 'onlinePayment', 'suggestedAmountsGbp']);
  });

  it('holds no figures the Treasurer has not supplied', () => {
    assert.equal(settings.suggestedAmountsGbp, null, 'suggested amounts are [TBD – Treasurer]');
  });

  it('has online payment on for the sandbox trial, with its source cited (T-109, #201)', () => {
    assert.equal(settings.onlinePayment, true);
    assert.match(settings._source, /onlinePayment: on for the sandbox trial only \(owner, 2026-12-29, #201; T-109\)/);
  });

  it('holds the £7 minimum gift with its source cited (owner for the Treasurer, 2026-12-28, #150)', () => {
    assert.equal(settings.minimumGiftGbp, 7);
    assert.match(settings._source, /minimumGiftGbp: owner for the Treasurer, 2026-12-28 \(#150\)/);
  });

  it('holds the owner-decided donor contribution (2%, #131 and #161) with its source cited', () => {
    assert.equal(settings.donorContributionPercent, 2);
    assert.match(settings._source, /owner decision 2026-12-06 \(#131, #161\); Treasurer to review/);
  });
});
