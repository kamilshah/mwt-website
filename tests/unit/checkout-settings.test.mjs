// T-051 (REQ-PAY-001): checkout settings are Treasurer-owned. Until the Treasurer supplies them they stay
// null (no invented amounts, minimum or fee rate), and online payment stays off until T-052 to T-058.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import settings from '../../content/checkout.json' with { type: 'json' };

describe('checkout settings (content/checkout.json)', () => {
  it('has exactly the documented keys', () => {
    assert.deepEqual(Object.keys(settings).sort(), ['_source', 'minimumGiftGbp', 'onlinePayment', 'processingFee', 'suggestedAmountsGbp']);
  });

  it('holds no figures the Treasurer has not supplied, and online payment is off', () => {
    assert.equal(settings.suggestedAmountsGbp, null, 'suggested amounts are [TBD – Treasurer]');
    assert.equal(settings.minimumGiftGbp, null, 'minimum gift is [TBD – Treasurer]');
    assert.equal(settings.processingFee, null, 'processing-fee rate is [TBD – Treasurer]');
    assert.equal(settings.onlinePayment, false, 'online payment stays off until T-052 to T-058');
  });
});
