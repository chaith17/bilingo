export type LanguageCode = 'en' | 'hi' | 'te' | 'ta';

export type BillType = 'electricity' | 'mobile' | 'broadband' | 'dth' | 'other';

export type LineItemCategory =
  | 'plan'
  | 'usage'
  | 'addon'
  | 'tax'
  | 'late_fee'
  | 'discount'
  | 'other';

export interface BillLineItem {
  description: string;
  amount: number;
  category: LineItemCategory;
}

export interface ExtractedBill {
  is_bill: boolean;
  bill_type: BillType;
  provider: string;
  customer_state: string | null;
  billing_period: string;
  bill_date: string | null;
  due_date: string | null;
  currency: 'INR';
  line_items: BillLineItem[];
  subtotal: number | null;
  taxes_total: number | null;
  stated_total: number;
  confidence: number;
}

export type FlagType =
  | 'TOTAL_MISMATCH'
  | 'DUPLICATE_CHARGE'
  | 'ADDON_CHARGE'
  | 'LATE_FEE'
  | 'SPIKE';

export type FlagSeverity = 'high' | 'medium' | 'low';

export interface BillFlag {
  id: string;
  type: FlagType;
  severity: FlagSeverity;
  amount: number;
  reason_en: string;
  lineItemIndices: number[];
}

export interface CheckSummary {
  flags: BillFlag[];
  computedSum: number;
  statedTotal: number;
  flaggedLineIndices: number[];
}

export interface BillExplanation {
  summary: string;
  line_explanations: Array<{
    description: string;
    meaning: string;
  }>;
  flag_explanations: Array<{
    flag_id: string;
    explanation: string;
    what_to_do: string;
  }>;
}

export interface ComplaintDraft {
  subject: string;
  body: string;
  recipientHint: string;
}

export interface EscalationSource {
  title: string;
  uri: string;
}

export interface EscalationInfo {
  customerCare: string;
  grievanceOfficer: string;
  regulatorPath: string;
  rawText: string;
  sources: EscalationSource[];
  searchQueries: string[];
}

export type BillIntakeRoute =
  | 'proceed_extract'
  | 'proceed_review_recommended'
  | 'request_retake'
  | 'reject_non_bill';

export interface BillIntakeDecision {
  route: BillIntakeRoute;
  isUtilityBillProb: number;
  isLegibleProb: number;
  predictedCategory: BillType;
  categoryConfidence: number;
  qualityScore: number;
  overallConfidence: number;
  reason: string;
}

export interface ScamDecisionSignal {
  routedVerdict: ScamVerdict;
  scamProbability: number;
  confidence: number;
  urgencyScore: number;
}

export type ScamVerdict = 'likely_scam' | 'suspicious' | 'looks_genuine';

export interface ScamAnalysis {
  verdict: ScamVerdict;
  red_flags: string[];
  safe_actions: string[];
  decision?: ScamDecisionSignal;
}

export type ProcessingStep =
  | 'idle'
  | 'triaging'
  | 'reading'
  | 'checking'
  | 'explaining'
  | 'done'
  | 'error';

export type ApiErrorCode =
  | 'RATE_LIMITED'
  | 'QUOTA_EXHAUSTED'
  | 'SEARCH_QUOTA_EXHAUSTED'
  | 'AUTH_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'BAD_REQUEST'
  | 'INTERNAL_ERROR';

export type PipelineErrorKind =
  | 'unreadable_bill'
  | 'quota_exhausted'
  | 'rate_limited'
  | 'service_error';

export interface PipelineErrorState {
  kind: PipelineErrorKind;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
}
