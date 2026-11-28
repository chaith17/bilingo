import type {
  ApiErrorCode,
  BillExplanation,
  BillFlag,
  BillIntakeDecision,
  BillType,
  ComplaintDraft,
  EscalationInfo,
  ExtractedBill,
  LanguageCode,
  ScamAnalysis,
} from '../types';

export class ApiError extends Error {
  status: number;
  code: ApiErrorCode;
  retryable: boolean;
  retryAfterSeconds?: number;

  constructor(params: {
    message: string;
    status: number;
    code: ApiErrorCode;
    retryable: boolean;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.retryable = params.retryable;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

function inferErrorCode(status: number, rawCode: unknown): ApiErrorCode {
  const validCodes: ReadonlySet<string> = new Set([
    'RATE_LIMITED',
    'QUOTA_EXHAUSTED',
    'SEARCH_QUOTA_EXHAUSTED',
    'AUTH_ERROR',
    'SERVICE_UNAVAILABLE',
    'BAD_REQUEST',
    'INTERNAL_ERROR',
  ]);
  if (typeof rawCode === 'string' && validCodes.has(rawCode)) {
    return rawCode as ApiErrorCode;
  }
  if (status === 429) return 'RATE_LIMITED';
  if (status === 401 || status === 403) return 'AUTH_ERROR';
  if (status === 503) return 'SERVICE_UNAVAILABLE';
  if (status === 400) return 'BAD_REQUEST';
  return 'INTERNAL_ERROR';
}

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError({
      message:
        'Could not connect to the Bilingo server. Please check your connection and try again.',
      status: 0,
      code: 'SERVICE_UNAVAILABLE',
      retryable: true,
    });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response fallback
  }

  if (!response.ok) {
    const code = inferErrorCode(response.status, payload.code);
    const retryAfterHeader = response.headers.get('Retry-After');
    const parsedHeaderSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    const retryAfterSeconds =
      typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0
        ? payload.retryAfterSeconds
        : Number.isFinite(parsedHeaderSec) && parsedHeaderSec > 0
          ? parsedHeaderSec
          : undefined;
    const retryable =
      typeof payload.retryable === 'boolean'
        ? payload.retryable
        : response.status === 429 || response.status >= 500;
    const message =
      typeof payload.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}. Please try again.`;
    throw new ApiError({
      message,
      status: response.status,
      code,
      retryable,
      retryAfterSeconds,
    });
  }

  return payload as unknown as T;
}

export async function triageBillApi(params: {
  fileBase64: string;
  mimeType: string;
}): Promise<{ decision: BillIntakeDecision }> {
  return postJson('/api/bill/triage', params);
}

export async function extractBillApi(params: {
  fileBase64: string;
  mimeType: string;
  previousFileBase64?: string | null;
  previousMimeType?: string | null;
}): Promise<{ bill: ExtractedBill; previousBill: ExtractedBill | null }> {
  return postJson('/api/bill/extract', params);
}

export async function explainBillApi(params: {
  bill: ExtractedBill;
  flags: BillFlag[];
  language: LanguageCode;
  previousTotal?: number | null;
}): Promise<BillExplanation> {
  return postJson('/api/bill/explain', params);
}

export async function synthesizeSpeechApi(params: {
  text: string;
  language: LanguageCode;
}): Promise<{ audioBase64: string; sampleRate: number; format: string }> {
  return postJson('/api/bill/tts', params);
}

export async function draftComplaintApi(params: {
  bill: ExtractedBill;
  flags: BillFlag[];
}): Promise<ComplaintDraft> {
  return postJson('/api/bill/complaint', params);
}

export async function fetchEscalationApi(params: {
  provider: string;
  billType: BillType;
  customerState: string | null;
}): Promise<EscalationInfo> {
  return postJson('/api/bill/escalate', params);
}

export async function checkScamApi(params: {
  message?: string;
  fileBase64?: string | null;
  mimeType?: string | null;
  language: LanguageCode;
}): Promise<ScamAnalysis> {
  return postJson('/api/scam/check', params);
}
