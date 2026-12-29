// T-051 (REQ-PAY-001): checkout settings are Treasurer-owned. A figure the Treasurer hasn't supplied stays
// null, so none is invented, and online payment stays off until the owner switches it on.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import settings from '../../content/checkout.json' with { type: 'json' };

describe('checkout settings (content/checkout.json)', () => {
  it('has exactly the documented keys', () => {
    assert.deepEqual(Object.keys(settings).sort(), ['_source', 'donorContributionPercent', 'minimumGiftGbp', 'onlinePayment', 'suggestedAmountsGbp']);
  });

  it('holds no figures the Treasurer has not supplied, and online payment is off', () => {
    assert.equal(settings.suggestedAmountsGbp, null, 'suggested amounts are [TBD – Treasurer]');
    assert.equal(settings.onlinePayment, false, 'online payment stays off until the owner switches it on');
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
