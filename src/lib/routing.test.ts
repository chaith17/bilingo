import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findUnfilledPlaceholders,
  routeBillIntake,
  routeScamDecision,
} from './routing';

test('routeBillIntake rejects non-bills with low utility bill probability', () => {
  const decision = routeBillIntake({
    isUtilityBillProb: 0.08,
    isUtilityBillConfidence: 0.92,
    isLegibleProb: 0.95,
    isLegibleConfidence: 0.95,
    billCategoryChoice: 'other',
    billCategoryConfidence: 0.9,
    intakeQualityScore: 2.5,
    intakeQualityNormalized: 0.83,
  });
  assert.equal(decision.route, 'reject_non_bill');
});

test('routeBillIntake requests retake when legibility or rubric quality is low', () => {
  const decision = routeBillIntake({
    isUtilityBillProb: 0.91,
    isUtilityBillConfidence: 0.91,
    isLegibleProb: 0.42,
    isLegibleConfidence: 0.58,
    billCategoryChoice: 'electricity',
    billCategoryConfidence: 0.8,
    intakeQualityScore: 0.8,
    intakeQualityNormalized: 0.27,
  });
  assert.equal(decision.route, 'request_retake');
});

test('routeBillIntake routes moderate confidence bills to proceed_review_recommended', () => {
  const decision = routeBillIntake({
    isUtilityBillProb: 0.86,
    isUtilityBillConfidence: 0.86,
    isLegibleProb: 0.72,
    isLegibleConfidence: 0.72,
    billCategoryChoice: 'mobile',
    billCategoryConfidence: 0.88,
    intakeQualityScore: 1.9,
    intakeQualityNormalized: 0.63,
  });
  assert.equal(decision.route, 'proceed_review_recommended');
});

test('routeBillIntake approves crisp bills for proceed_extract', () => {
  const decision = routeBillIntake({
    isUtilityBillProb: 0.98,
    isUtilityBillConfidence: 0.98,
    isLegibleProb: 0.96,
    isLegibleConfidence: 0.96,
    billCategoryChoice: 'mobile',
    billCategoryConfidence: 0.97,
    intakeQualityScore: 2.9,
    intakeQualityNormalized: 0.97,
  });
  assert.equal(decision.route, 'proceed_extract');
});

test('routeScamDecision routes high probability to likely_scam and ambiguous inputs to suspicious', () => {
  const scam = routeScamDecision({
    scamProb: 0.94,
    scamConfidence: 0.94,
    riskChoice: 'likely_scam',
    riskChoiceConfidence: 0.91,
    urgencyScoreNormalized: 0.95,
  });
  assert.equal(scam.routedVerdict, 'likely_scam');

  const borderline = routeScamDecision({
    scamProb: 0.45,
    scamConfidence: 0.55,
    riskChoice: 'looks_genuine',
    riskChoiceConfidence: 0.52,
    urgencyScoreNormalized: 0.5,
  });
  assert.equal(borderline.routedVerdict, 'suspicious');

  const genuine = routeScamDecision({
    scamProb: 0.09,
    scamConfidence: 0.91,
    riskChoice: 'looks_genuine',
    riskChoiceConfidence: 0.89,
    urgencyScoreNormalized: 0.1,
  });
  assert.equal(genuine.routedVerdict, 'looks_genuine');
});

test('findUnfilledPlaceholders detects bracketed placeholders cleanly', () => {
  const found = findUnfilledPlaceholders(
    'Dear Team, my account is [Your Account / Consumer Number] and name is [Your Full Name].',
  );
  assert.deepEqual(found, [
    '[Your Account / Consumer Number]',
    '[Your Full Name]',
  ]);
  assert.deepEqual(findUnfilledPlaceholders('All filled in!'), []);
});
