import { useRef, useState } from 'react';
import { RefreshCw, ShieldAlert, Upload, X } from 'lucide-react';
import { ApiError, checkScamApi } from '../lib/api';
import { HOME_TRANSLATIONS, LANGUAGES } from '../lib/i18n';
import {
  useDraggableBento,
  type FrozenBentoLayout,
} from '../lib/useDraggableBento';
import { ALLOWED_SCAM_MIME_TYPES, validateUploadMeta } from '../lib/validation';
import type { LanguageCode, ScamAnalysis } from '../types';

interface ScamShieldViewProps {
  language: LanguageCode;
  onLanguageChange: (lang: LanguageCode) => void;
  bentoDragEnabled: boolean;
  reducedMotion: boolean;
  bentoLayout: FrozenBentoLayout | null;
  onBentoLayoutChange: (next: FrozenBentoLayout | null) => void;
  bentoResetSignal: number;
}

const SCAM_CARD_IDS = ['01', '02'] as const;

const SAMPLE_SCAM_SMS =
  'URGENT: Dear consumer, your electricity power will be disconnected TONIGHT at 9:30 PM because your previous month bill was not updated. Immediately call Electricity Officer Mr. Verma on 9876543210 and download QuickSupport app to verify Rs. 10 payment.';

const VERDICT_META: Record<
  ScamAnalysis['verdict'],
  { label: string; isDanger: boolean; summary: string }
> = {
  likely_scam: {
    label: 'LIKELY SCAM',
    isDanger: true,
    summary: 'High-risk scam indicators detected. Do not respond, call, or pay.',
  },
  suspicious: {
    label: 'SUSPICIOUS',
    isDanger: true,
    summary: 'Warning signs found. Verify directly inside the official provider app.',
  },
  looks_genuine: {
    label: 'LOOKS GENUINE',
    isDanger: false,
    summary: 'No common scam patterns spotted, but still pay only via official apps.',
  },
};

export function ScamShieldView({
  language,
  onLanguageChange,
  bentoDragEnabled,
  reducedMotion,
  bentoLayout,
  onBentoLayoutChange,
  bentoResetSignal,
}: ScamShieldViewProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const {
    containerRef,
    isFrozen,
    containerStyle,
    getCardInteractionProps,
  } = useDraggableBento({
    cardIds: SCAM_CARD_IDS,
    layout: bentoLayout,
    onLayoutChange: onBentoLayoutChange,
    enabled: bentoDragEnabled,
    reducedMotion,
    resetSignal: bentoResetSignal,
  });
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshot] = useState<{
    base64: string;
    mimeType: string;
    fileName: string;
    previewUrl: string;
  } | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<{
    label: string;
    message: string;
    retryable: boolean;
  } | null>(null);
  const [result, setResult] = useState<ScamAnalysis | null>(null);

  const handleScreenshot = (file: File | undefined) => {
    if (!file) return;
    const check = validateUploadMeta(file.type, file.size, ALLOWED_SCAM_MIME_TYPES);
    if (!check.ok) {
      setError({
        label: 'INVALID FILE',
        message: 'Please upload a JPG, PNG, or WebP screenshot under 10 MB.',
        retryable: false,
      });
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      setScreenshot({
        base64,
        mimeType: file.type,
        fileName: file.name,
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    if (!message.trim() && !screenshot) {
      setError({
        label: 'INPUT NEEDED',
        message: 'Paste an SMS/WhatsApp message or upload a screenshot first.',
        retryable: false,
      });
      return;
    }
    setError(null);
    setIsChecking(true);
    try {
      const analysis = await checkScamApi({
        message: message.trim() || undefined,
        fileBase64: screenshot?.base64 ?? null,
        mimeType: screenshot?.mimeType ?? null,
        language,
      });
      setResult(analysis);
    } catch (err) {
      if (err instanceof ApiError) {
        const label =
          err.code === 'QUOTA_EXHAUSTED'
            ? 'QUOTA LIMIT'
            : err.code === 'RATE_LIMITED' || err.status === 429
              ? 'RATE LIMITED · 429'
              : 'SERVICE ERROR';
        setError({
          label,
          message: err.message,
          retryable: err.retryable,
        });
      } else {
        setError({
          label: 'SERVICE ERROR',
          message:
            err instanceof Error
              ? err.message
              : 'Could not inspect this message right now. Please try again.',
          retryable: true,
        });
      }
    } finally {
      setIsChecking(false);
    }
  };

  const verdictInfo = result ? VERDICT_META[result.verdict] : null;
  const t = HOME_TRANSLATIONS[language];

  const scamTitleSizeClass =
    language === 'ta'
      ? 'text-[clamp(20px,2.1vw,30px)] leading-[1.25]'
      : language === 'te'
        ? 'text-[clamp(22px,2.4vw,32px)] leading-[1.22]'
        : language === 'hi'
          ? 'text-[clamp(24px,2.8vw,34px)] leading-[1.18]'
          : 'text-[clamp(28px,3.1vw,36px)] leading-[1.08]';

  const card01 = getCardInteractionProps('01');
  const card02 = getCardInteractionProps('02');

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      data-testid="scam-bento-grid"
      className={
        isFrozen
          ? 'relative w-full'
          : 'grid grid-cols-1 md:grid-cols-12 gap-5 animate-fade-slide'
      }
    >
      {/* INPUT CARD */}
      <section
        ref={card01.ref}
        style={card01.style}
        onPointerDown={card01.onPointerDown}
        data-bento-card="01"
        aria-label="Inspect SMS or WhatsApp message"
        className={`glass-card md:col-span-7 p-7 sm:p-8 flex flex-col justify-between gap-6 min-w-0 ${card01.extraClassName}`}
      >
        <div className="space-y-5 min-w-0">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
              01 / SCAM SHIELD
            </span>
            <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
              SMS · WHATSAPP · SCREENSHOT
            </span>
          </div>

          <div className="min-w-0">
            <h1
              lang={language}
              className={`${scamTitleSizeClass} font-medium tracking-[-0.025em] mb-2.5 text-black dark:text-white break-normal [overflow-wrap:anywhere]`}
            >
              {t.scam_title}
            </h1>
            <p
              lang={language}
              className="text-sm sm:text-[15px] text-[#5A5A5A] dark:text-[#7E7E82] leading-relaxed"
            >
              {t.scam_body}
            </p>
          </div>

          {/* Language options matching HomeBento */}
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
            role="radiogroup"
            aria-label="Scam check language"
          >
            {LANGUAGES.map((opt) => {
              const active = opt.code === language;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={isChecking}
                  onClick={() => onLanguageChange(opt.code)}
                  className={`min-h-[60px] rounded-[16px] border px-3.5 py-2.5 text-left flex flex-col justify-between transition-all duration-200 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-black text-white border-black dark:bg-white dark:text-black dark:border-white shadow-sm'
                      : 'bg-black/[0.02] dark:bg-white/[0.02] border-black/14 dark:border-white/14 text-black dark:text-white hover:border-black/35 dark:hover:border-white/30 hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <span
                    className={`font-mono-label text-[10px] leading-none ${
                      active
                        ? 'text-white/70 dark:text-black/60'
                        : 'text-[#666666] dark:text-[#7E7E82]'
                    }`}
                  >
                    {opt.code.toUpperCase()}
                  </span>
                  <span className="text-[15px] font-medium font-indic leading-tight mt-1">
                    {opt.nativeLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="scam-message-input"
                className="font-mono-label text-[10px] text-[#5A5A5A] dark:text-[#8A8A8A]"
              >
                MESSAGE TEXT
              </label>
              <button
                type="button"
                disabled={isChecking}
                onClick={() => {
                  setMessage(SAMPLE_SCAM_SMS);
                  setError(null);
                }}
                className="text-xs text-[#5A5A5A] dark:text-[#8A8A8A] hover:text-black dark:hover:text-white underline underline-offset-4 cursor-pointer"
              >
                Load sample scam SMS
              </button>
            </div>
            <textarea
              id="scam-message-input"
              rows={5}
              disabled={isChecking}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Paste the SMS or WhatsApp message here…"
              className="w-full rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] border border-black/15 dark:border-white/15 px-4 py-3 text-sm leading-relaxed resize-y"
            />
          </div>

          {/* Optional Screenshot */}
          <div>
            <input
              ref={fileRef}
              id="scam-screenshot-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={isChecking}
              onChange={(e) => {
                handleScreenshot(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {screenshot ? (
              <div className="glass-subpanel p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={screenshot.previewUrl}
                    alt={`Screenshot preview: ${screenshot.fileName}`}
                    className="w-12 h-12 rounded-xl object-cover border border-black/15 dark:border-white/15 shrink-0"
                  />
                  <span className="text-sm truncate">{screenshot.fileName}</span>
                </div>
                <button
                  type="button"
                  disabled={isChecking}
                  onClick={() => setScreenshot(null)}
                  aria-label="Remove screenshot"
                  className="min-h-[40px] min-w-[40px] rounded-full border border-black/15 dark:border-white/15 inline-flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isChecking}
                onClick={() => fileRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-full border border-black/22 dark:border-white/22 px-5 py-2 font-mono-label text-[11px] hover:border-black/50 dark:hover:border-white/45 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-all duration-200 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload screenshot
              </button>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-[#D71921]/50 bg-[#D71921]/[0.06] px-4 py-3.5 text-sm space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <span
                  className="w-2 h-2 rounded-full bg-[#D71921] mt-1.5 shrink-0"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <div className="font-mono-label text-[10px] text-[#D71921]">
                    {error.label}
                  </div>
                  <p className="leading-relaxed">{error.message}</p>
                </div>
              </div>
              {error.retryable && (
                <div className="pl-4">
                  <button
                    type="button"
                    disabled={isChecking}
                    onClick={handleSubmit}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-black text-white dark:bg-white dark:text-black px-4 py-1.5 font-mono-label text-[10px] font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    Retry
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {(message || screenshot || result) && (
            <button
              type="button"
              disabled={isChecking}
              onClick={() => {
                setMessage('');
                setScreenshot(null);
                setResult(null);
                setError(null);
              }}
              className="min-h-[46px] inline-flex items-center justify-center rounded-full border border-black/22 dark:border-white/22 px-5 py-2.5 font-mono-label text-[11px] hover:border-black/50 dark:hover:border-white/45 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-all duration-200 cursor-pointer whitespace-nowrap"
            >
              Clear
            </button>
          )}

          <button
            type="button"
            disabled={isChecking || (!message.trim() && !screenshot)}
            onClick={handleSubmit}
            className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white px-6 py-2.5 font-mono-label text-[11px] font-bold hover:opacity-90 transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {isChecking ? 'Checking message…' : 'Check Message'}
          </button>
        </div>
      </section>

      {/* VERDICT CARD */}
      <section
        ref={card02.ref}
        style={card02.style}
        onPointerDown={card02.onPointerDown}
        data-bento-card="02"
        aria-label="Scam analysis verdict"
        className={`glass-card md:col-span-5 p-7 sm:p-8 flex flex-col justify-between gap-6 ${card02.extraClassName}`}
      >
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
              02 / VERDICT
            </span>
            <ShieldAlert className="w-4 h-4 text-[#666666] dark:text-[#7E7E82]" aria-hidden="true" />
          </div>

          {isChecking ? (
            <div className="py-10 text-center space-y-4">
              <div className="grid grid-cols-5 gap-2.5 max-w-[140px] mx-auto">
                {Array.from({ length: 10 }).map((_, idx) => (
                  <span
                    key={idx}
                    style={{ animationDelay: `${idx * 90}ms` }}
                    className={`w-2.5 h-2.5 rounded-full mx-auto animate-dot-seq ${
                      idx === 4 ? 'bg-[#D71921]' : 'bg-black dark:bg-white'
                    }`}
                  />
                ))}
              </div>
              <p className="font-doto text-xl">SCANNING…</p>
            </div>
          ) : result && verdictInfo ? (
            <div className="space-y-5" data-testid="scam-verdict">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2.5">
                  {verdictInfo.isDanger && (
                    <span
                      className="w-3 h-3 rounded-full bg-[#D71921] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`font-doto text-3xl font-bold tracking-wide ${
                      verdictInfo.isDanger ? 'text-[#D71921]' : ''
                    }`}
                  >
                    {verdictInfo.label}
                  </span>
                </div>
                <p className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A]">
                  {verdictInfo.summary}
                </p>
                {result.decision && (
                  <p
                    data-testid="scam-decision-metrics"
                    className="font-mono-label text-[10px] text-[#5A5A5A] dark:text-[#8A8A8A] pt-1"
                  >
                    SCAM PROBABILITY: {Math.round(result.decision.scamProbability * 100)}% ·
                    CONFIDENCE: {Math.round(result.decision.confidence * 100)}%
                  </p>
                )}
              </div>

              {result.red_flags.length > 0 && (
                <div className="space-y-2">
                  <h2 className="font-mono-label text-[10px] text-[#5A5A5A] dark:text-[#8A8A8A]">
                    REASONS &amp; RED FLAGS
                  </h2>
                  <ul className="space-y-2">
                    {result.red_flags.map((flag, i) => (
                      <li
                        key={i}
                        className="glass-subpanel px-3.5 py-2.5 text-sm font-indic flex items-start gap-2.5"
                      >
                        <span
                          className="w-2 h-2 rounded-full bg-[#D71921] mt-1.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{flag}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.safe_actions.length > 0 && (
                <div className="space-y-2">
                  <h2 className="font-mono-label text-[10px] text-[#5A5A5A] dark:text-[#8A8A8A]">
                    SAFE NEXT STEPS
                  </h2>
                  <ul className="space-y-2">
                    {result.safe_actions.map((step, i) => (
                      <li
                        key={i}
                        className="glass-subpanel px-3.5 py-2.5 text-sm font-indic flex items-start gap-2.5"
                      >
                        <span className="font-doto text-xs mt-0.5 shrink-0">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="py-8 space-y-3">
              <p className="font-doto text-3xl text-[#5A5A5A] dark:text-[#8A8A8A]">
                READY
              </p>
              <p
                lang={language}
                className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A] leading-relaxed"
              >
                {t.verdict_placeholder}
              </p>
            </div>
          )}
        </div>

        {/* Permanent Safety Notice */}
        <div className="glass-subpanel p-4 border-black/15 dark:border-white/15">
          <div className="font-mono-label text-[10px] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1">
            SAFETY RULE
          </div>
          <p lang={language} className="text-sm font-medium leading-relaxed">
            {t.safety_rule}
          </p>
        </div>
      </section>
    </div>
  );
}
