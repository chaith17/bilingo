import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';
import {
  ALLOWED_BILL_MIME_TYPES,
  ALLOWED_SCAM_MIME_TYPES,
  estimateBase64Bytes,
  isSafeHttpUrl,
  validateUploadMeta,
} from './src/lib/validation.ts';
import {
  routeBillIntake,
  routeScamDecision,
} from './src/lib/routing.ts';
import type {
  ApiErrorCode,
  BillFlag,
  BillType,
  ExtractedBill,
  LanguageCode,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_PRIMARY_MODEL = 'gemini-4-hydrogen';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const DEFAULT_DECISION_MODEL = 'gemini-decision-1';
const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const VISION_TEXT_MODEL =
  (process.env.GEMINI_MODEL ?? '').trim() || DEFAULT_PRIMARY_MODEL;

function resolveFallbackModel(): string | null {
  const raw = process.env.GEMINI_FALLBACK_MODEL;
  if (raw !== undefined) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed === VISION_TEXT_MODEL) {
      return null;
    }
    return trimmed;
  }
  return DEFAULT_FALLBACK_MODEL !== VISION_TEXT_MODEL
    ? DEFAULT_FALLBACK_MODEL
    : null;
}

const FALLBACK_VISION_TEXT_MODEL = resolveFallbackModel();
const DECISION_MODEL =
  (process.env.GEMINI_DECISION_MODEL ?? '').trim() || DEFAULT_DECISION_MODEL;
const TTS_MODEL =
  (process.env.GEMINI_TTS_MODEL ?? '').trim() || DEFAULT_TTS_MODEL;

const ALLOWED_LANGUAGES = new Set<LanguageCode>(['en', 'hi', 'te', 'ta']);
const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari script, everyday spoken Hindi)',
  te: 'Telugu (Telugu script, everyday spoken Telugu)',
  ta: 'Tamil (Tamil script, everyday spoken Tamil)',
};

const aiClientCache = new Map<string, GoogleGenAI>();

function getAiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new HttpError(
      503,
      'Gemini API key is not configured on the server. Please configure GEMINI_API_KEY in Settings > Secrets.',
      'AUTH_ERROR',
      false,
    );
  }
  const cacheKey = `${apiVersion ?? 'default'}:${apiKey}`;
  const existing = aiClientCache.get(cacheKey);
  if (existing) return existing;

  const client = new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  aiClientCache.set(cacheKey, client);
  return client;
}

function buildThinkingConfig(
  model: string,
): { thinkingLevel: ThinkingLevel } | undefined {
  if (model.startsWith('gemini-4-')) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  if (model === 'gemini-3.1-flash-lite') {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (model.startsWith('gemini-3')) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return undefined;
}

class HttpError extends Error {
  status: number;
  code: ApiErrorCode;
  retryable: boolean;
  retryAfterSeconds?: number;

  constructor(
    status: number,
    message: string,
    code?: ApiErrorCode,
    retryable?: boolean,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.status = status;
    this.code =
      code ??
      (status === 429
        ? 'RATE_LIMITED'
        : status === 401 || status === 403
          ? 'AUTH_ERROR'
          : status === 503
            ? 'SERVICE_UNAVAILABLE'
            : status === 400
              ? 'BAD_REQUEST'
              : 'INTERNAL_ERROR');
    this.retryable = retryable ?? (status === 429 || status >= 500);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function getErrorStatus(err: unknown): number {
  if (err instanceof HttpError) return err.status;
  const anyErr = err as { status?: number; code?: number; message?: string };
  if (typeof anyErr?.status === 'number') return anyErr.status;
  if (typeof anyErr?.code === 'number') return anyErr.code;
  const msg = String(anyErr?.message ?? '');
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('404') || msg.includes('NOT_FOUND')) return 404;
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('400') || msg.includes('API_KEY_INVALID')) return 400;
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) return 503;
  return 500;
}

function parseRetryDelayMs(err: unknown): number | null {
  const msg = String((err as { message?: string })?.message ?? '');
  const secMatch = msg.match(/retry(?:Delay| in)\s*[:"]?\s*(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    const ms = Math.ceil(Number(secMatch[1]) * 1000);
    if (Number.isFinite(ms) && ms > 0) return Math.min(ms, 15000);
  }
  return null;
}

function isHardQuotaExhausted(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? '');
  return (
    msg.includes('limit: 0') ||
    /PerDay/i.test(msg) ||
    /daily.*quota/i.test(msg) ||
    /GenerateRequestsPerDay/i.test(msg) ||
    /quota exceeded for metric.*day/i.test(msg)
  );
}

interface FriendlyErrorPayload {
  status: number;
  message: string;
  code: ApiErrorCode;
  retryable: boolean;
  retryAfterSeconds?: number;
}

function toFriendlyError(
  err: unknown,
  context: 'general' | 'search' = 'general',
): FriendlyErrorPayload {
  if (err instanceof HttpError) {
    return {
      status: err.status,
      message: err.message,
      code: err.code,
      retryable: err.retryable,
      retryAfterSeconds: err.retryAfterSeconds,
    };
  }
  const status = getErrorStatus(err);
  const rawMsg = err instanceof Error ? err.message : '';
  if (status === 429) {
    const hintedMs = parseRetryDelayMs(err);
    const retryAfterSeconds = hintedMs ? Math.max(5, Math.ceil(hintedMs / 1000)) : 20;

    if (context === 'search') {
      return {
        status: 429,
        code: 'SEARCH_QUOTA_EXHAUSTED',
        retryable: true,
        retryAfterSeconds,
        message:
          'Google Search grounding quota is reached on the current API key. Wait a moment and retry, or attach a billing-enabled Gemini API key in Settings > Secrets for live escalation lookups.',
      };
    }
    if (isHardQuotaExhausted(err)) {
      return {
        status: 429,
        code: 'QUOTA_EXHAUSTED',
        retryable: true,
        message:
          'The current Gemini API key has exhausted its quota for this period. Your bill file is still loaded — retry later or switch to a billing-enabled API key in Settings > Secrets.',
      };
    }
    return {
      status: 429,
      code: 'RATE_LIMITED',
      retryable: true,
      retryAfterSeconds,
      message: `Temporary Gemini API rate limit reached (too many requests per minute). Wait about ${retryAfterSeconds} seconds and click Retry — your file is still ready.`,
    };
  }
  if (status === 403 || rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('API key')) {
    return {
      status: status === 400 ? 400 : 403,
      code: 'AUTH_ERROR',
      retryable: false,
      message:
        'Unable to reach the Gemini API with the current server key. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (status === 503) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      retryable: true,
      retryAfterSeconds: 10,
      message:
        'The Gemini service is temporarily busy. Your file is preserved — please retry in a few seconds.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    code: status === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR',
    retryable: status >= 500,
    message: 'Something went wrong while analyzing your request. Please try again.',
  };
}

function sendErrorResponse(
  res: Response,
  err: unknown,
  context: 'general' | 'search' = 'general',
): void {
  const friendly = toFriendlyError(err, context);
  if (friendly.status === 429 && friendly.retryAfterSeconds) {
    res.setHeader('Retry-After', String(friendly.retryAfterSeconds));
  }
  res.status(friendly.status).json({
    error: friendly.message,
    code: friendly.code,
    retryable: friendly.retryable,
    ...(friendly.retryAfterSeconds
      ? { retryAfterSeconds: friendly.retryAfterSeconds }
      : {}),
  });
}

/**
 * Retry transient 429 / 503 / 500 errors with exponential backoff + jitter.
 * Skips retries immediately when the API reports a hard daily/zero quota limit.
 */
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const status = getErrorStatus(err);
      const isRetryable = status === 429 || status === 503 || status === 500;
      if (
        !isRetryable ||
        attempt >= maxRetries ||
        (status === 429 && isHardQuotaExhausted(err))
      ) {
        throw err;
      }
      const hinted = status === 429 ? parseRetryDelayMs(err) : null;
      const baseDelay =
        status === 429
          ? 2000 * Math.pow(2, attempt)
          : 1000 * Math.pow(2, attempt);
      const jitter = Math.floor(Math.random() * 450);
      const delayMs = Math.min(hinted ?? baseDelay + jitter, 12000);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Execute generateContent on the configured primary Gemini Flash model with
 * exponential backoff, automatically falling back to GEMINI_FALLBACK_MODEL
 * when the primary hits rate limits (429), temporary overload (503), or 404.
 */
async function generateContentWithFallback(
  ai: GoogleGenAI,
  buildRequest: (
    model: string,
    thinkingConfig: { thinkingLevel: ThinkingLevel } | undefined,
  ) => GenerateContentParameters,
  options?: { maxPrimaryRetries?: number; maxFallbackRetries?: number },
): Promise<GenerateContentResponse> {
  const maxPrimaryRetries = options?.maxPrimaryRetries ?? 2;
  const maxFallbackRetries = options?.maxFallbackRetries ?? 1;

  try {
    return await withRetry(
      () =>
        ai.models.generateContent(
          buildRequest(VISION_TEXT_MODEL, buildThinkingConfig(VISION_TEXT_MODEL)),
        ),
      maxPrimaryRetries,
    );
  } catch (primaryErr) {
    const status = getErrorStatus(primaryErr);
    const shouldFallback =
      Boolean(FALLBACK_VISION_TEXT_MODEL) &&
      (status === 429 || status === 503 || status === 404);

    if (!shouldFallback || !FALLBACK_VISION_TEXT_MODEL) {
      throw primaryErr;
    }

    const fallbackModel = FALLBACK_VISION_TEXT_MODEL;
    return await withRetry(
      () =>
        ai.models.generateContent(
          buildRequest(fallbackModel, buildThinkingConfig(fallbackModel)),
        ),
      maxFallbackRetries,
    );
  }
}

function verifyMagicBytes(base64: string, mimeType: string): boolean {
  const head = Buffer.from(base64.slice(0, 32), 'base64');
  if (head.length < 4) return false;
  if (mimeType === 'image/jpeg') {
    return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      head[0] === 0x89 &&
      head[1] === 0x50 &&
      head[2] === 0x4e &&
      head[3] === 0x47
    );
  }
  if (mimeType === 'application/pdf') {
    return head.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'image/webp') {
    return (
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      head.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function sanitizeBase64Payload(
  raw: unknown,
  mimeType: unknown,
  allowedSet: Set<string>,
): { base64: string; mimeType: string } {
  if (typeof raw !== 'string' || typeof mimeType !== 'string') {
    throw new HttpError(400, 'Please provide a valid file and MIME type.');
  }
  const cleanBase64 = raw.includes(',') ? raw.split(',')[1].trim() : raw.trim();
  const byteSize = estimateBase64Bytes(cleanBase64);
  const check = validateUploadMeta(mimeType, byteSize, allowedSet);
  if (!check.ok) {
    throw new HttpError(400, check.error);
  }
  if (!verifyMagicBytes(cleanBase64, mimeType)) {
    throw new HttpError(
      400,
      'The file contents do not match the declared file type. Please upload a valid JPG, PNG, or PDF.',
    );
  }
  return { base64: cleanBase64, mimeType };
}

function parseLanguage(value: unknown): LanguageCode {
  if (typeof value === 'string' && ALLOWED_LANGUAGES.has(value as LanguageCode)) {
    return value as LanguageCode;
  }
  return 'en';
}

const EXTRACT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    is_bill: {
      type: Type.BOOLEAN,
      description:
        'True only if the document is a utility, telecom, broadband, DTH, or service bill/invoice.',
    },
    bill_type: {
      type: Type.STRING,
      enum: ['electricity', 'mobile', 'broadband', 'dth', 'other'],
    },
    provider: {
      type: Type.STRING,
      description: 'Service provider or utility board name printed on the bill.',
    },
    customer_state: {
      type: Type.STRING,
      nullable: true,
      description: 'Indian state or telecom circle printed on the bill, or null if absent.',
    },
    billing_period: {
      type: Type.STRING,
      description: 'Billing period or cycle dates shown on the bill.',
    },
    bill_date: {
      type: Type.STRING,
      nullable: true,
    },
    due_date: {
      type: Type.STRING,
      nullable: true,
    },
    currency: {
      type: Type.STRING,
      enum: ['INR'],
    },
    line_items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          amount: { type: Type.NUMBER },
          category: {
            type: Type.STRING,
            enum: ['plan', 'usage', 'addon', 'tax', 'late_fee', 'discount', 'other'],
          },
        },
        required: ['description', 'amount', 'category'],
      },
    },
    subtotal: {
      type: Type.NUMBER,
      nullable: true,
    },
    taxes_total: {
      type: Type.NUMBER,
      nullable: true,
    },
    stated_total: {
      type: Type.NUMBER,
      description: 'The final total amount payable printed on the bill.',
    },
    confidence: {
      type: Type.NUMBER,
      description:
        'Confidence between 0 and 1 in the legibility and extraction accuracy of the bill.',
    },
  },
  required: [
    'is_bill',
    'bill_type',
    'provider',
    'customer_state',
    'billing_period',
    'bill_date',
    'due_date',
    'currency',
    'line_items',
    'subtotal',
    'taxes_total',
    'stated_total',
    'confidence',
  ],
};

async function extractSingleBill(
  ai: GoogleGenAI,
  base64: string,
  mimeType: string,
): Promise<ExtractedBill> {
  const prompt = [
    'You are an exact Indian utility and telecom bill reader.',
    'Inspect the attached image or PDF carefully.',
    'Rules:',
    '1. If the document is NOT a bill/invoice or is too blurry/unreadable, set is_bill=false or confidence < 0.5.',
    '2. Extract EVERY individual charge line item verbatim in line_items — including repeated/duplicate rows! Never merge or deduplicate identical line items.',
    '3. Do NOT include subtotal rows or the final "Total Amount Payable" row inside line_items. Include taxes (CGST, SGST, IGST, electricity duty, etc.) as line items with category="tax".',
    '4. Copy stated_total EXACTLY as printed on the bill, even if it does not equal the sum of line_items. Do NOT "fix" arithmetic errors on the bill.',
    '5. Discounts or credits should have negative amounts and category="discount".',
    '6. Set currency to "INR".',
  ].join('\n');

  const response = await generateContentWithFallback(ai, (model, thinkingConfig) => ({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      ...(thinkingConfig ? { thinkingConfig } : {}),
      responseMimeType: 'application/json',
      responseSchema: EXTRACT_RESPONSE_SCHEMA,
    },
  }));

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new HttpError(502, 'Could not read bill details from the document.');
  }
  const parsed = JSON.parse(rawText) as ExtractedBill;
  return parsed;
}

function parseEscalationSections(rawText: string): {
  customerCare: string;
  grievanceOfficer: string;
  regulatorPath: string;
} {
  const clean = rawText.trim();
  const extractSection = (headingPattern: RegExp, nextPatterns: RegExp[]): string => {
    const startMatch = headingPattern.exec(clean);
    if (!startMatch) return '';
    const startIdx = startMatch.index + startMatch[0].length;
    let endIdx = clean.length;
    for (const nextPat of nextPatterns) {
      const rest = clean.slice(startIdx);
      const m = nextPat.exec(rest);
      if (m && startIdx + m.index < endIdx) {
        endIdx = startIdx + m.index;
      }
    }
    return clean.slice(startIdx, endIdx).trim();
  };

  const pCare = /#{1,3}\s*Customer\s*Care[^\n]*\n?/i;
  const pGrievance = /#{1,3}\s*Grievance[^\n]*\n?/i;
  const pRegulator = /#{1,3}\s*Regulator[^\n]*\n?/i;

  const customerCare = extractSection(pCare, [pGrievance, pRegulator]);
  const grievanceOfficer = extractSection(pGrievance, [pRegulator]);
  const regulatorPath = extractSection(pRegulator, []);

  return {
    customerCare,
    grievanceOfficer,
    regulatorPath,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '28mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  // 0. CONFIDENCE-BASED INTAKE ROUTING (Decisions API — gemini-decision-1, zero output tokens)
  app.post('/api/bill/triage', async (req: Request, res: Response) => {
    try {
      const { fileBase64, mimeType } = req.body ?? {};
      const primary = sanitizeBase64Payload(
        fileBase64,
        mimeType,
        ALLOWED_BILL_MIME_TYPES,
      );

      const mediaBlock =
        primary.mimeType === 'application/pdf'
          ? {
              type: 'document' as const,
              data: primary.base64,
              mime_type: 'application/pdf',
            }
          : {
              type: 'image' as const,
              data: primary.base64,
              mime_type: primary.mimeType,
              resolution: 'medium' as const,
            };

      const qualityRubric = [
        'Unusable: not a bill, completely blurred, or illegible.',
        'Poor: partially visible bill with missing totals or heavy blur.',
        'Good: bill is readable with minor glare or slight softness.',
        'Excellent: sharp, complete utility or telecom invoice with clear charges and total.',
      ];

      const decisionsAi = getAiClient('v1beta');
      const result = await withRetry(() =>
        decisionsAi.decisions.create({
          model: DECISION_MODEL,
          input: [
            {
              type: 'text',
              text: 'Evaluate this uploaded Indian consumer bill/document for intake triage.\n',
            },
            mediaBlock,
          ],
          questions: {
            is_utility_bill: {
              type: 'noul',
              instructions:
                'Is this uploaded image or PDF a utility, telecom, mobile postpaid, broadband, electricity, or DTH bill or tax invoice?',
              criteria: {
                true_description:
                  'A utility, mobile, broadband, electricity, gas, water, or DTH bill/invoice showing charges.',
                false_description:
                  'A random photo, selfie, meme, blank page, chat screenshot, or non-billing document.',
              },
            },
            is_legible: {
              type: 'noul',
              instructions:
                'Are the provider name, line item charge amounts, and total amount payable sharp enough to read reliably?',
              criteria: {
                true_description: 'Text and rupee figures are clearly readable.',
                false_description:
                  'Too blurry, dark, low-resolution, or cropped to read amounts accurately.',
              },
            },
            bill_category: {
              type: 'choice',
              instructions: 'Which Indian bill category best matches this document?',
              criteria: {
                broadband: 'Home fiber, Wi-Fi, or wired broadband internet bill.',
                dth: 'Direct-to-home satellite TV or cable bill.',
                electricity: 'Power or electricity utility board bill.',
                mobile: 'Mobile postpaid or cellular telecom invoice.',
                other: 'Other utility bill or non-bill document.',
              },
            },
            intake_quality: {
              type: 'score',
              instructions:
                'Rate the overall clarity and completeness of this bill document for automated billing audit.',
              criteria: qualityRubric,
            },
          },
        }),
      );

      const answers = result.answers;
      if (!answers) {
        throw new HttpError(
          400,
          'This file could not be evaluated safely. Please upload a standard utility or telecom bill.',
        );
      }

      const billAns = answers.is_utility_bill;
      const legibleAns = answers.is_legible;
      const catAns = answers.bill_category;
      const qualAns = answers.intake_quality;

      if (
        billAns?.type !== 'noul' ||
        legibleAns?.type !== 'noul' ||
        catAns?.type !== 'choice' ||
        qualAns?.type !== 'score'
      ) {
        throw new HttpError(502, 'Unexpected response format from intake router.');
      }

      const validCategories = new Set<BillType>([
        'electricity',
        'mobile',
        'broadband',
        'dth',
        'other',
      ]);
      const predictedCat = validCategories.has(catAns.choice as BillType)
        ? (catAns.choice as BillType)
        : 'other';

      const decision = routeBillIntake({
        isUtilityBillProb: billAns.noul,
        isUtilityBillConfidence: billAns.confidence,
        isLegibleProb: legibleAns.noul,
        isLegibleConfidence: legibleAns.confidence,
        billCategoryChoice: predictedCat,
        billCategoryConfidence: catAns.confidence,
        intakeQualityScore: qualAns.score,
        intakeQualityNormalized: qualAns.score / (qualityRubric.length - 1),
      });

      res.json({ decision });
    } catch (err) {
      sendErrorResponse(res, err);
    }
  });

  // 1. EXTRACT (Gemini call 1 — image/PDF in, structured JSON out)
  app.post('/api/bill/extract', async (req: Request, res: Response) => {
    try {
      const { fileBase64, mimeType, previousFileBase64, previousMimeType } =
        req.body ?? {};
      const primary = sanitizeBase64Payload(
        fileBase64,
        mimeType,
        ALLOWED_BILL_MIME_TYPES,
      );

      let previous: { base64: string; mimeType: string } | null = null;
      if (previousFileBase64 && previousMimeType) {
        previous = sanitizeBase64Payload(
          previousFileBase64,
          previousMimeType,
          ALLOWED_BILL_MIME_TYPES,
        );
      }

      const ai = getAiClient();
      const bill = await extractSingleBill(ai, primary.base64, primary.mimeType);
      const previousBill = previous
        ? await extractSingleBill(ai, previous.base64, previous.mimeType)
        : null;

      res.json({ bill, previousBill });
    } catch (err) {
      sendErrorResponse(res, err);
    }
  });

  // 2. EXPLAIN (Gemini call 2 — text only, JSON output, in chosen language)
  app.post('/api/bill/explain', async (req: Request, res: Response) => {
    try {
      const { bill, flags, language, previousTotal } = req.body ?? {};
      if (!bill || typeof bill !== 'object' || !Array.isArray(flags)) {
        throw new HttpError(400, 'Missing extracted bill data or flags.');
      }
      const lang = parseLanguage(language);
      const langLabel = LANGUAGE_NAMES[lang];

      const ai = getAiClient();
      const payload = {
        bill,
        computed_flags: flags as BillFlag[],
        previous_bill_total: typeof previousTotal === 'number' ? previousTotal : null,
      };

      const itemCount = Array.isArray((bill as ExtractedBill).line_items)
        ? (bill as ExtractedBill).line_items.length
        : 0;

      const response = await generateContentWithFallback(ai, (model, thinkingConfig) => ({
        model,
        contents: [
          `Write the explanation strictly in ${langLabel}.`,
          `IMPORTANT: line_explanations MUST contain exactly ${itemCount} entries — one plain-language meaning for EVERY single item in bill.line_items in the exact same order (including duplicate rows, extra data, add-ons, and taxes like CGST/SGST).`,
          'Here is the extracted bill JSON and deterministic flags computed by our software:',
          JSON.stringify(payload),
        ].join('\n\n'),
        config: {
          ...(thinkingConfig ? { thinkingConfig } : {}),
          systemInstruction: [
            'You are a warm, helpful Indian family member explaining a monthly utility or telecom bill.',
            'Use plain, everyday words. Zero financial or telecom jargon.',
            'NEVER invent, guess, or alter any rupee amounts. Use ONLY the exact numbers present in the provided JSON.',
            'summary must be 3 to 4 short sentences.',
            'Provide one entry in line_explanations for EVERY item in bill.line_items in matching order without skipping any item.',
            'Provide one entry in flag_explanations for each flag in computed_flags using its exact flag_id.',
          ].join(' '),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              line_explanations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    description: { type: Type.STRING },
                    meaning: { type: Type.STRING },
                  },
                  required: ['description', 'meaning'],
                },
              },
              flag_explanations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    flag_id: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    what_to_do: { type: Type.STRING },
                  },
                  required: ['flag_id', 'explanation', 'what_to_do'],
                },
              },
            },
            required: ['summary', 'line_explanations', 'flag_explanations'],
          },
        },
      }));

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new HttpError(502, 'Could not generate bill explanation.');
      }
      res.json(JSON.parse(rawText));
    } catch (err) {
      sendErrorResponse(res, err);
    }
  });

  // 3. LISTEN (Gemini TTS — 24 kHz 16-bit mono PCM streamed & returned for client WAV blob)
  app.post('/api/bill/tts', async (req: Request, res: Response) => {
    try {
      const { text, language } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        throw new HttpError(400, 'Nothing to read aloud.');
      }
      const trimmed = text.trim().slice(0, 3500);
      parseLanguage(language);

      const ai = getAiClient('v1beta');
      const result = await withRetry(async () => {
        try {
          // Stream raw 24 kHz 16-bit mono PCM chunks (no speechMetadata on stream parts)
          const stream = await ai.models.generateContentStream({
            model: TTS_MODEL,
            contents: [
              {
                role: 'user',
                parts: [{ text: trimmed }],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
            },
          });

          const chunks: Buffer[] = [];
          for await (const chunk of stream) {
            const data =
              chunk.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
            if (data) {
              chunks.push(Buffer.from(data, 'base64'));
            }
          }
          if (chunks.length > 0) {
            return {
              audioBuffer: Buffer.concat(chunks),
              format: 'pcm_24k_16bit_mono',
            };
          }
        } catch (streamErr) {
          const code = getErrorStatus(streamErr);
          if (code === 429 || code === 403) throw streamErr;
          // Fall through to unary TTS request
        }

        const unary = await ai.models.generateContent({
          model: TTS_MODEL,
          contents: [
            {
              role: 'user',
              parts: [{ text: trimmed }],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        });
        const unaryData =
          unary.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (!unaryData) {
          throw new HttpError(502, 'Voice generator returned empty audio.');
        }
        return {
          audioBuffer: Buffer.from(unaryData, 'base64'),
          format: 'wav_or_pcm_24k_16bit_mono',
        };
      });

      res.json({
        audioBase64: result.audioBuffer.toString('base64'),
        sampleRate: 24000,
        format: result.format,
      });
    } catch (err) {
      sendErrorResponse(res, err);
    }
  });

  // 4. ACT (Gemini call 3 — English complaint draft)
  app.post('/api/bill/complaint', async (req: Request, res: Response) => {
    try {
      const { bill, flags } = req.body ?? {};
      if (!bill || typeof bill !== 'object' || !Array.isArray(flags)) {
        throw new HttpError(400, 'Missing bill data or flags for complaint draft.');
      }

      const ai = getAiClient();
      const response = await generateContentWithFallback(ai, (model, thinkingConfig) => ({
        model,
        contents: [
          'Draft a short, polite, firm billing dispute email in English.',
          'Include every flagged item, its exact rupee amount, the billing period, and the specific correction or refund requested.',
          'Leave customer identity fields as exact bracketed placeholders: [Your Full Name], [Your Account / Consumer Number], [Your Registered Mobile Number].',
          'If there are zero flags, write a short billing clarification inquiry email instead.',
          'Bill & flags data:',
          JSON.stringify({ bill, flags }),
        ].join('\n\n'),
        config: {
          ...(thinkingConfig ? { thinkingConfig } : {}),
          systemInstruction:
            'Write clear, formal, concise Indian consumer complaint emails in English. Never invent amounts not present in the JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subject: { type: Type.STRING },
              body: { type: Type.STRING },
              recipientHint: {
                type: Type.STRING,
                description:
                  'Short hint on who to send this to, e.g. Provider Customer Care / Billing Desk.',
              },
            },
            required: ['subject', 'body', 'recipientHint'],
          },
        },
      }));

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new HttpError(502, 'Could not draft complaint email.');
      }
      res.json(JSON.parse(rawText));
    } catch (err) {
      sendErrorResponse(res, err);
    }
  });

  // 5. WHERE TO COMPLAIN (Gemini call 4 — text only with Google Search grounding)
  app.post('/api/bill/escalate', async (req: Request, res: Response) => {
    try {
      const { provider, billType, customerState } = req.body ?? {};
      if (typeof provider !== 'string' || !provider.trim()) {
        throw new HttpError(400, 'Provider name is required.');
      }
      const cleanProvider = provider.trim().slice(0, 120);
      const cleanType = (typeof billType === 'string' ? billType : 'other') as BillType;
      const cleanState =
        typeof customerState === 'string' && customerState.trim()
          ? customerState.trim().slice(0, 80)
          : 'India';

      const ai = getAiClient();
      const prompt = [
        `Find the official Indian complaint and escalation path for a ${cleanType} bill from "${cleanProvider}" in ${cleanState}, India.`,
        'If the provider is a generic/sample telecom or utility name, provide the official Indian statutory regulator and ombudsman escalation path for that sector (e.g. TRAI TCCMS / DoT CPGRAMS for telecom/broadband/DTH, or CGRF / State Electricity Ombudsman for electricity) and state clearly how to find the provider-specific nodal/appellate officer on the provider official portal.',
        'Format your answer strictly with these exact three markdown headings and concise bullet points (plain text, no long essays):',
        '### Customer Care',
        '### Grievance & Appellate Officer',
        '### Regulator / Ombudsman',
      ].join('\n');

      const response = await generateContentWithFallback(
        ai,
        (model, thinkingConfig) => ({
          model,
          contents: prompt,
          config: {
            ...(thinkingConfig ? { thinkingConfig } : {}),
            tools: [{ googleSearch: {} }],
          },
        }),
        { maxPrimaryRetries: 1, maxFallbackRetries: 1 },
      );

      const rawText = (response.text ?? '').trim();
      const metadata = response.candidates?.[0]?.groundingMetadata;
      const chunks = metadata?.groundingChunks ?? [];
      const seenUris = new Set<string>();
      const sources: Array<{ title: string; uri: string }> = [];

      for (const chunk of chunks) {
        const uri = chunk.web?.uri;
        const title = chunk.web?.title;
        if (uri && isSafeHttpUrl(uri) && !seenUris.has(uri)) {
          seenUris.add(uri);
          sources.push({
            title: (title || uri).trim(),
            uri: uri.trim(),
          });
        }
      }

      const searchQueries = Array.isArray(metadata?.webSearchQueries)
        ? metadata.webSearchQueries
            .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
            .slice(0, 6)
        : [];

      const sections = parseEscalationSections(rawText);

      res.json({
        ...sections,
        rawText,
        sources,
        searchQueries,
      });
    } catch (err) {
      sendErrorResponse(res, err, 'search');
    }
  });

  // 6. SCAM SHIELD (Decisions API calibrated risk routing + Gemini 4 localized red flags)
  app.post('/api/scam/check', async (req: Request, res: Response) => {
    try {
      const { message, fileBase64, mimeType, language } = req.body ?? {};
      const trimmedMsg =
        typeof message === 'string' ? message.trim().slice(0, 5000) : '';
      const hasImage = Boolean(fileBase64 && mimeType);

      if (!trimmedMsg && !hasImage) {
        throw new HttpError(
          400,
          'Please paste an SMS/WhatsApp message or upload a screenshot to inspect.',
        );
      }

      const lang = parseLanguage(language);
      const langLabel = LANGUAGE_NAMES[lang];

      let sanitizedImg: { base64: string; mimeType: string } | null = null;
      if (hasImage) {
        sanitizedImg = sanitizeBase64Payload(
          fileBase64,
          mimeType,
          ALLOWED_SCAM_MIME_TYPES,
        );
      }

      // Step A: Calibrated risk routing with Decisions API (gemini-decision-1, zero output tokens)
      const decisionInput: Array<
        | { type: 'text'; text: string }
        | {
            type: 'image';
            data: string;
            mime_type: string;
            resolution: 'medium';
          }
      > = [];
      if (trimmedMsg) {
        decisionInput.push({
          type: 'text',
          text: `SMS/WhatsApp message received by an Indian utility or telecom consumer:\n${trimmedMsg}\n`,
        });
      }
      if (sanitizedImg) {
        decisionInput.push({
          type: 'image',
          data: sanitizedImg.base64,
          mime_type: sanitizedImg.mimeType,
          resolution: 'medium',
        });
      }

      const urgencyRubric = [
        'No urgency or pressure tactics; routine informational billing notice.',
        'Mild reminder mentioning a standard bill due date.',
        'Strong pressure or suspicious unofficial contact/link.',
        'Extreme threat (disconnection tonight, personal 10-digit number, OTP/UPI request, or remote access app).',
      ];

      const decisionsAi = getAiClient('v1beta');
      const decisionResult = await withRetry(() =>
        decisionsAi.decisions.create({
          model: DECISION_MODEL,
          input: decisionInput,
          questions: {
            is_scam_attempt: {
              type: 'noul',
              instructions:
                'Does this Indian utility/telecom/payment message show scam, phishing, or fake disconnection fraud tactics?',
              criteria: {
                true_description:
                  'Threatens sudden disconnection tonight, gives a personal 10-digit mobile number, asks to install QuickSupport/AnyDesk/TeamViewer, asks for OTP/UPI PIN, or uses unofficial links.',
                false_description:
                  'Routine official bill notice with no personal phone number, no remote app request, and no suspicious payment link.',
              },
            },
            risk_route: {
              type: 'choice',
              instructions:
                'Choose the safest risk classification for this consumer message.',
              criteria: {
                likely_scam:
                  'Clear fraud indicators such as disconnection threat tonight, personal number, remote app, OTP/UPI request, or fake link.',
                looks_genuine:
                  'Normal informational bill alert from a provider with no red flags.',
                suspicious:
                  'Unclear or partially risky message that should be verified inside the official app.',
              },
            },
            urgency_manipulation: {
              type: 'score',
              instructions:
                'Rate the level of manipulative urgency or social-engineering pressure in this message.',
              criteria: urgencyRubric,
            },
          },
        }),
      );

      const dAnswers = decisionResult.answers;
      if (
        !dAnswers ||
        dAnswers.is_scam_attempt?.type !== 'noul' ||
        dAnswers.risk_route?.type !== 'choice' ||
        dAnswers.urgency_manipulation?.type !== 'score'
      ) {
        throw new HttpError(502, 'Could not score message risk with Decisions API.');
      }

      const routedDecision = routeScamDecision({
        scamProb: dAnswers.is_scam_attempt.noul,
        scamConfidence: dAnswers.is_scam_attempt.confidence,
        riskChoice: dAnswers.risk_route.choice as
          | 'likely_scam'
          | 'suspicious'
          | 'looks_genuine',
        riskChoiceConfidence: dAnswers.risk_route.confidence,
        urgencyScoreNormalized:
          dAnswers.urgency_manipulation.score / (urgencyRubric.length - 1),
      });

      // Step B: Gemini 4 localized red flags & safe actions aligned with the calibrated verdict
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (sanitizedImg) {
        parts.push({
          inlineData: {
            mimeType: sanitizedImg.mimeType,
            data: sanitizedImg.base64,
          },
        });
      }

      const promptText = [
        `Respond strictly in ${langLabel}.`,
        `Calibrated risk classification from Decisions API: "${routedDecision.routedVerdict}" (scam probability ${(routedDecision.scamProbability * 100).toFixed(0)}%).`,
        'Analyze this Indian utility/telecom/payment SMS or WhatsApp message for scam indicators.',
        'Check specifically for:',
        '- Artificial urgency ("tonight", "within 2 hours", "immediately")',
        '- Unofficial links, shortened URLs, or personal 10-digit mobile numbers used as "customer care"',
        '- Requests for UPI PIN, OTP, KYC update, screen-sharing or remote access apps (AnyDesk, TeamViewer, QuickSupport)',
        '- Threats of immediate electricity/SIM/DTH disconnection',
        'Return concrete red_flags explaining why (specific to this message) and clear safe_actions.',
        trimmedMsg ? `Message text:\n"""\n${trimmedMsg}\n"""` : 'Analyze the attached screenshot.',
      ].join('\n');

      parts.push({ text: promptText });

      const ai = getAiClient();
      const response = await generateContentWithFallback(ai, (model, thinkingConfig) => ({
        model,
        contents: { parts },
        config: {
          ...(thinkingConfig ? { thinkingConfig } : {}),
          systemInstruction:
            'You protect everyday Indian consumers from utility disconnection and payment scams. Be clear, direct, and never advise calling suspicious numbers or clicking unknown links.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              red_flags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              safe_actions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['red_flags', 'safe_actions'],
          },
        },
      }));

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new HttpError(502, 'Could not analyze the message.');
      }
      const parsed = JSON.parse(rawText) as {
        red_flags: string[];
        safe_actions: string[];
      };

      res.json({
        verdict: routedDecision.routedVerdict,
        red_flags: parsed.red_flags,
        safe_actions: parsed.safe_actions,
        decision: routedDecision,
      });
    } catch (err) {
      sendErrorResponse(res, err);
    }
  });

  // Frontend serving: Vite middleware in dev, static dist in production (Cloud Run)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Bilingo server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Bilingo server:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
