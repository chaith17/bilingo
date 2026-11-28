import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBill, normalizeDescription } from './billChecker';
import type { ExtractedBill } from '../types';

function makeBaseBill(overrides: Partial<ExtractedBill> = {}): ExtractedBill {
  return {
    is_bill: true,
    bill_type: 'mobile',
    provider: 'IndiTel Mobile Postpaid',
    customer_state: 'Maharashtra',
    billing_period: '01 Oct 2026 - 31 Oct 2026',
    bill_date: '02 Nov 2026',
    due_date: '18 Nov 2026',
    currency: 'INR',
    line_items: [
      { description: 'Monthly Postpaid Plan 499', amount: 499, category: 'plan' },
      { description: 'CGST (9%)', amount: 44.91, category: 'tax' },
      { description: 'SGST (9%)', amount: 44.91, category: 'tax' },
    ],
    subtotal: 499,
    taxes_total: 89.82,
    stated_total: 588.82,
    confidence: 0.97,
    ...overrides,
  };
}

test('normalizeDescription normalizes whitespace, case, and punctuation', () => {
  assert.equal(normalizeDescription('  Music   Pack! '), 'music pack');
  assert.equal(normalizeDescription('Caller-Tune (VAS)'), 'caller tune vas');
});

test('clean bill produces zero flags and marks all items OK', () => {
  const result = checkBill(makeBaseBill());
  assert.equal(result.flags.length, 0);
  assert.equal(result.flaggedLineIndices.length, 0);
  assert.equal(result.computedSum, 588.82);
});

test('sample bill scenario catches TOTAL_MISMATCH, DUPLICATE_CHARGE, and ADDON_CHARGE', () => {
  const sample = makeBaseBill({
    line_items: [
      { description: 'Monthly Postpaid Plan 499', amount: 499, category: 'plan' },
      { description: 'Extra Data Usage (2.5 GB)', amount: 125, category: 'usage' },
      { description: 'Music Pack', amount: 49, category: 'addon' },
      { description: 'Music Pack', amount: 49, category: 'addon' },
      { description: 'CGST (9%)', amount: 64.98, category: 'tax' },
      { description: 'SGST (9%)', amount: 64.98, category: 'tax' },
    ],
    subtotal: 722,
    taxes_total: 129.96,
    stated_total: 900.96, // 49 higher than 851.96
  });

  const result = checkBill(sample);
  assert.equal(result.computedSum, 851.96);

  const types = result.flags.map((f) => f.type);
  assert.ok(types.includes('TOTAL_MISMATCH'));
  assert.ok(types.includes('DUPLICATE_CHARGE'));
  assert.ok(types.includes('ADDON_CHARGE'));

  const mismatch = result.flags.find((f) => f.type === 'TOTAL_MISMATCH')!;
  assert.equal(mismatch.severity, 'high');
  assert.equal(mismatch.amount, 49);

  const duplicate = result.flags.find((f) => f.type === 'DUPLICATE_CHARGE')!;
  assert.equal(duplicate.severity, 'high');
  assert.equal(duplicate.amount, 49);
  assert.deepEqual(duplicate.lineItemIndices, [2, 3]);

  assert.deepEqual(result.flaggedLineIndices, [2, 3]);
});

test('TOTAL_MISMATCH allows rounding tolerance up to ₹1 and flags differences above ₹1', () => {
  const withinTolerance = makeBaseBill({ stated_total: 589.82 }); // +1.00 exact
  assert.equal(
    checkBill(withinTolerance).flags.some((f) => f.type === 'TOTAL_MISMATCH'),
    false,
  );

  const overTolerance = makeBaseBill({ stated_total: 590.0 }); // +1.18
  const flags = checkBill(overTolerance).flags;
  assert.equal(
    flags.some((f) => f.type === 'TOTAL_MISMATCH'),
    true,
  );
});

test('LATE_FEE detects both category late_fee and description keywords', () => {
  const bill = makeBaseBill({
    line_items: [
      { description: 'Monthly Plan', amount: 500, category: 'plan' },
      { description: 'Delayed Payment Surcharge', amount: 100, category: 'other' },
      { description: 'Penalty Fee', amount: 50, category: 'late_fee' },
    ],
    stated_total: 650,
  });

  const result = checkBill(bill);
  const lateFlags = result.flags.filter((f) => f.type === 'LATE_FEE');
  assert.equal(lateFlags.length, 2);
  assert.deepEqual(result.flaggedLineIndices, [1, 2]);
});

test('ADDON_CHARGE detects VAS, caller tune, OTT, subscription keywords even when categorized as other', () => {
  const bill = makeBaseBill({
    line_items: [
      { description: 'Base Broadband Plan', amount: 799, category: 'plan' },
      { description: 'Caller Tune Monthly VAS', amount: 39, category: 'other' },
      { description: 'OTT Streaming Subscription', amount: 99, category: 'other' },
    ],
    stated_total: 937,
  });

  const result = checkBill(bill);
  const addonFlags = result.flags.filter((f) => f.type === 'ADDON_CHARGE');
  assert.equal(addonFlags.length, 2);
});

test('SPIKE triggers only when stated_total exceeds previous bill by more than 30%', () => {
  const previous = makeBaseBill({ stated_total: 1000 });

  const mildIncrease = makeBaseBill({
    line_items: [{ description: 'Electricity Units', amount: 1300, category: 'usage' }],
    stated_total: 1300, // exactly 30% -> not > 30%
  });
  assert.equal(
    checkBill(mildIncrease, previous).flags.some((f) => f.type === 'SPIKE'),
    false,
  );

  const sharpSpike = makeBaseBill({
    line_items: [{ description: 'Electricity Units', amount: 1450, category: 'usage' }],
    stated_total: 1450, // +45%
  });
  const spikeFlag = checkBill(sharpSpike, previous).flags.find((f) => f.type === 'SPIKE');
  assert.ok(spikeFlag);
  assert.equal(spikeFlag.severity, 'high');
  assert.equal(spikeFlag.amount, 450);
});
