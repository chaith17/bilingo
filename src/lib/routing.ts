import type {
  BillIntakeDecision,
  BillType,
  ScamDecisionSignal,
  ScamVerdict,
} from '../types';

export interface RawBillTriageSignals {
  isUtilityBillProb: number;
  isUtilityBillConfidence: number;
  isLegibleProb: number;
  isLegibleConfidence: number;
  billCategoryChoice: BillType;
  billCategoryConfidence: number;
  intakeQualityScore: number; // 0..3
  intakeQualityNormalized: number; // 0..1
}

/**
 * Deterministic confidence-based router over calibrated Decisions API outputs
 * (`gemini-decision-1`). Never fabricates probabilities; routes strictly on
 * thresholds inside (0.01, 0.99).
 */
export function routeBillIntake(signals: RawBillTriageSignals): BillIntakeDecision {
  const {
    isUtilityBillProb,
    isUtilityBillConfidence,
    isLegibleProb,
    isLegibleConfidence,
    billCategoryChoice,
    billCategoryConfidence,
    intakeQualityScore,
    intakeQualityNormalized,
  } = signals;

  if (isUtilityBillProb < 0.5) {
    return {
      route: 'reject_non_bill',
      isUtilityBillProb,
      isLegibleProb,
      predictedCategory: billCategoryChoice,
      categoryConfidence: billCategoryConfidence,
      qualityScore: intakeQualityNormalized,
      overallConfidence: isUtilityBillConfidence,
      reason:
        'This file does not appear to be an Indian utility or telecom bill. Please upload a clear photo or PDF of an electricity, mobile, broadband, or DTH bill.',
    };
  }

  if (isLegibleProb < 0.55 || intakeQualityScore < 1.1) {
    return {
      route: 'request_retake',
      isUtilityBillProb,
      isLegibleProb,
      predictedCategory: billCategoryChoice,
      categoryConfidence: billCategoryConfidence,
      qualityScore: intakeQualityNormalized,
      overallConfidence: isLegibleConfidence,
      reason:
        'The image looks blurry, dark, or cropped. Please upload a sharper, well-lit photo showing all line items and the total payable.',
    };
  }

  const combinedConfidence = Math.min(
    isUtilityBillConfidence,
    isLegibleConfidence,
  );

  if (combinedConfidence < 0.8 || intakeQualityNormalized < 0.65) {
    return {
      route: 'proceed_review_recommended',
      isUtilityBillProb,
      isLegibleProb,
      predictedCategory: billCategoryChoice,
      categoryConfidence: billCategoryConfidence,
      qualityScore: intakeQualityNormalized,
      overallConfidence: combinedConfidence,
      reason:
        'Bill accepted with moderate visual clarity — verify extracted amounts carefully against your original bill.',
    };
  }

  return {
    route: 'proceed_extract',
    isUtilityBillProb,
    isLegibleProb,
    predictedCategory: billCategoryChoice,
    categoryConfidence: billCategoryConfidence,
    qualityScore: intakeQualityNormalized,
    overallConfidence: combinedConfidence,
    reason: 'High-confidence bill verified for full Gemini 4 extraction.',
  };
}

export interface RawScamDecisionSignals {
  scamProb: number;
  scamConfidence: number;
  riskChoice: 'likely_scam' | 'suspicious' | 'looks_genuine';
  riskChoiceConfidence: number;
  urgencyScoreNormalized: number; // 0..1
}

/**
 * Calibrated confidence-based routing for Scam Shield.
 * Routes uncertain/borderline cases conservatively to "suspicious" so
 * consumers are never falsely reassured on ambiguous messages.
 */
export function routeScamDecision(
  signals: RawScamDecisionSignals,
): ScamDecisionSignal {
  const {
    scamProb,
    scamConfidence,
    riskChoice,
    riskChoiceConfidence,
    urgencyScoreNormalized,
  } = signals;

  let verdict: ScamVerdict;
  if (scamProb >= 0.72 || (riskChoice === 'likely_scam' && riskChoiceConfidence >= 0.7)) {
    verdict = 'likely_scam';
  } else if (
    scamProb <= 0.25 &&
    riskChoice === 'looks_genuine' &&
    riskChoiceConfidence >= 0.72 &&
    urgencyScoreNormalized < 0.4
  ) {
    verdict = 'looks_genuine';
  } else {
    verdict = 'suspicious';
  }

  return {
    routedVerdict: verdict,
    scamProbability: scamProb,
    confidence: Math.max(scamConfidence, riskChoiceConfidence),
    urgencyScore: urgencyScoreNormalized,
  };
}

export function findUnfilledPlaceholders(text: string): string[] {
  const matches = text.match(/\[[^\]\n]{2,60}\]/g) ?? [];
  return Array.from(new Set(matches));
}
