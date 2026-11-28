import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Mail,
  Pause,
  Play,
  RefreshCw,
  Search,
  Volume2,
} from 'lucide-react';
import { synthesizeSpeechApi } from '../lib/api';
import { base64AudioToWavBlob } from '../lib/audio';
import { formatRupees, normalizeDescription } from '../lib/billChecker';
import { getLanguageOption, LANGUAGES } from '../lib/i18n';
import { findUnfilledPlaceholders } from '../lib/routing';
import { buildMailtoHref, isSafeHttpUrl } from '../lib/validation';
import type {
  BillExplanation,
  BillIntakeDecision,
  CheckSummary,
  ComplaintDraft,
  EscalationInfo,
  ExtractedBill,
  LanguageCode,
} from '../types';
import { DotMatrixWaveform } from './DotMatrixLoader';

function DotoRupee({ amount, className = '' }: { amount: number; className?: string }) {
  const formatted = formatRupees(amount);
  const isNeg = formatted.startsWith('-');
  const digits = formatted.replace(/^-?₹/, '');
  return (
    <span className={`inline-flex items-baseline ${className}`}>
      <span className="font-sans text-[0.58em] font-medium opacity-75 mr-1 select-none">
        {isNeg ? '-₹' : '₹'}
      </span>
      <span className="font-doto">{digits}</span>
    </span>
  );
}

interface ResultsBentoProps {
  bill: ExtractedBill;
  previousBill: ExtractedBill | null;
  intakeDecision: BillIntakeDecision | null;
  checkSummary: CheckSummary;
  explanation: BillExplanation | null;
  complaint: ComplaintDraft | null;
  escalation: EscalationInfo | null;
  language: LanguageCode;
  isReexplaining: boolean;
  reexplainError: string | null;
  isLoadingComplaint: boolean;
  isLoadingEscalation: boolean;
  escalationError: string | null;
  complaintError: string | null;
  onRetryExplain: () => void;
  onDraftComplaint: () => void;
  onLookupEscalation: () => void;
  onLanguageChange: (lang: LanguageCode) => void;
  onReset: () => void;
}

const FLAG_TYPE_LABELS: Record<string, string> = {
  TOTAL_MISMATCH: 'TOTAL MISMATCH',
  DUPLICATE_CHARGE: 'DUPLICATE CHARGE',
  ADDON_CHARGE: 'ADD-ON / VAS',
  LATE_FEE: 'LATE FEE',
  SPIKE: 'BILL SPIKE',
};

export function ResultsBento({
  bill,
  previousBill,
  intakeDecision,
  checkSummary,
  explanation,
  complaint,
  escalation,
  language,
  isReexplaining,
  reexplainError,
  isLoadingComplaint,
  isLoadingEscalation,
  escalationError,
  complaintError,
  onRetryExplain,
  onDraftComplaint,
  onLookupEscalation,
  onLanguageChange,
  onReset,
}: ResultsBentoProps) {
  // Audio playback state (Gemini TTS -> 24kHz PCM -> WAV Blob)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const [ttsCacheLang, setTtsCacheLang] = useState<LanguageCode | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Complaint editable fields & Human Approval Gate for consequential email action
  const [complaintSubject, setComplaintSubject] = useState('');
  const [complaintBody, setComplaintBody] = useState('');
  const [complaintApproved, setComplaintApproved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (complaint) {
      setComplaintSubject(complaint.subject);
      setComplaintBody(complaint.body);
      setComplaintApproved(false);
    }
  }, [complaint]);

  // Reset cached audio when language or explanation changes
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setIsPlaying(false);
    setTtsCacheLang(null);
    setAudioError(null);
  }, [language, explanation]);

  // Cleanup audio URL on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
    };
  }, []);

  const handleListenToggle = async () => {
    if (!explanation) return;
    setAudioError(null);

    // If audio is already ready for this language, toggle play/pause
    if (audioRef.current && ttsCacheLang === language) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        try {
          await audioRef.current.play();
          setIsPlaying(true);
        } catch {
          setAudioError('Playback was blocked by the browser. Tap Play again.');
        }
      }
      return;
    }

    // Build speech text: summary + flag explanations in chosen language
    const spokenParts = [explanation.summary];
    if (explanation.flag_explanations.length > 0) {
      for (const fe of explanation.flag_explanations) {
        spokenParts.push(`${fe.explanation} ${fe.what_to_do}`);
      }
    }
    const textToSpeak = spokenParts.join(' ');

    setIsLoadingAudio(true);
    try {
      const res = await synthesizeSpeechApi({
        text: textToSpeak,
        language,
      });
      const wavBlob = base64AudioToWavBlob(res.audioBase64, res.sampleRate || 24000);
      const url = URL.createObjectURL(wavBlob);
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
      audioUrlRef.current = url;

      const audio = new Audio(url);
      audio.onended = () => setIsPlaying(false);
      audio.onpause = () => setIsPlaying(false);
      audio.onplay = () => setIsPlaying(true);
      audio.onerror = () => {
        setIsPlaying(false);
        setAudioError('Could not play generated audio. Please try again.');
      };
      audioRef.current = audio;
      setTtsCacheLang(language);

      await audio.play();
      setIsPlaying(true);
    } catch (err) {
      setAudioError(
        err instanceof Error
          ? err.message
          : 'Could not generate voice audio right now.',
      );
    } finally {
      setIsLoadingAudio(false);
    }
  };

  const handleCopyComplaint = async () => {
    const fullText = `Subject: ${complaintSubject}\n\n${complaintBody}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback copy via temporary textarea
      const ta = document.createElement('textarea');
      ta.value = fullText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const flagCount = checkSummary.flags.length;
  const flaggedIndexSet = new Set(checkSummary.flaggedLineIndices);
  const flagExpMap = new Map(
    (explanation?.flag_explanations ?? []).map((fe) => [fe.flag_id, fe]),
  );
  const langInfo = getLanguageOption(language);
  const mailtoHref = buildMailtoHref(complaintSubject, complaintBody);

  return (
    <div className="space-y-5 animate-fade-slide">
      {/* Results Utility Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onReset}
          className="min-h-[2.75rem] inline-flex items-center gap-2 rounded-full border border-black/22 dark:border-white/22 px-5 py-2 font-mono-label text-[0.6875rem] hover:border-black/50 dark:hover:border-white/45 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-all duration-200 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Check another bill
        </button>

        <div
          className="flex items-center gap-1.5 flex-wrap"
          role="radiogroup"
          aria-label="Explanation language"
        >
          {LANGUAGES.map((opt) => {
            const active = opt.code === language;
            return (
              <button
                key={opt.code}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={isReexplaining}
                onClick={() => onLanguageChange(opt.code)}
                className={`min-h-[2.5rem] rounded-full border px-4 py-1.5 text-xs font-medium font-indic transition-all duration-200 cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                  active
                    ? 'bg-black text-white border-black dark:bg-white dark:text-black dark:border-white shadow-sm'
                    : 'border-black/18 dark:border-white/18 text-black/80 dark:text-white/80 hover:border-black/40 dark:hover:border-white/35 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                {opt.nativeLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Bento Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        {/* 1. SUMMARY TILE */}
        <section
          aria-label="Bill summary"
          className="glass-card md:col-span-7 p-6 sm:p-7 flex flex-col gap-6"
        >
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
              01 / SUMMARY · {bill.bill_type.toUpperCase()}
            </span>
            <div className="flex items-center gap-3 flex-wrap">
              {intakeDecision && (
                <span
                  data-testid="intake-confidence"
                  className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]"
                >
                  CONFIDENCE: {Math.round(intakeDecision.overallConfidence * 100)}%
                </span>
              )}
              {bill.customer_state && (
                <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                  STATE: {bill.customer_state}
                </span>
              )}
            </div>
          </div>

          {intakeDecision?.route === 'proceed_review_recommended' && (
            <div className="glass-subpanel px-4 py-3 text-xs text-[#5A5A5A] dark:text-[#8A8A8A]">
              {intakeDecision.reason}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 pt-2">
            <div className="space-y-2 min-w-0">
              <h1 className="text-2xl md:text-3xl font-semibold tracking-tight break-words">
                {bill.provider}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#5A5A5A] dark:text-[#8A8A8A]">
                <span>Period: {bill.billing_period || 'Not shown'}</span>
                {bill.due_date && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Due: {bill.due_date}</span>
                  </>
                )}
              </div>
            </div>

            <div className="sm:text-right shrink-0">
              <div className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1">
                STATED TOTAL
              </div>
              <div
                data-testid="stated-total"
                className="text-4xl sm:text-5xl font-bold tracking-tight leading-none"
              >
                <DotoRupee amount={bill.stated_total} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-5 mt-auto border-t border-black/10 dark:border-white/10">
            <div>
              <div className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1">
                LINE ITEMS SUM
              </div>
              <div className="text-xl font-bold">
                <DotoRupee amount={checkSummary.computedSum} />
              </div>
            </div>
            <div>
              <div className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1">
                BILL DATE
              </div>
              <div className="text-sm font-medium mt-1">{bill.bill_date || '—'}</div>
            </div>
            <div>
              <div className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1">
                {previousBill ? 'PREVIOUS BILL' : 'TAXES'}
              </div>
              <div className="text-xl font-bold">
                {previousBill ? (
                  <DotoRupee amount={previousBill.stated_total} />
                ) : bill.taxes_total !== null ? (
                  <DotoRupee amount={bill.taxes_total} />
                ) : (
                  '—'
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. FLAGS TILE */}
        <section
          aria-label="Detected billing flags"
          className="glass-card md:col-span-5 p-6 sm:p-7 flex flex-col justify-between gap-5"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
              02 / FLAGS
            </span>
            <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
              FLAGS: {String(flagCount).padStart(2, '0')}
            </span>
          </div>

          <div className="flex items-baseline gap-3">
            <span
              data-testid="flag-count"
              className={`font-doto text-5xl font-bold leading-none ${
                flagCount > 0 ? 'text-[#D71921]' : ''
              }`}
            >
              {String(flagCount).padStart(2, '0')}
            </span>
            <span className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A]">
              {flagCount === 0
                ? 'No errors detected'
                : flagCount === 1
                  ? 'Issue found to review'
                  : 'Issues found to review'}
            </span>
          </div>

          {flagCount === 0 ? (
            <div className="glass-subpanel p-4 text-sm text-[#5A5A5A] dark:text-[#8A8A8A]">
              Line items match the stated total, and no duplicate charges, hidden add-ons,
              or late fees were spotted.
            </div>
          ) : (
            <ul className="space-y-3" data-testid="flags-list">
              {checkSummary.flags.map((flag) => {
                const localized = flagExpMap.get(flag.id);
                return (
                  <li key={flag.id} className="glass-subpanel p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-mono-label text-[0.6875rem] font-bold">
                        <span
                          className="w-2.5 h-2.5 rounded-full bg-[#D71921] shrink-0"
                          aria-hidden="true"
                        />
                        {FLAG_TYPE_LABELS[flag.type] ?? flag.type}
                      </span>
                      <span className="text-lg font-bold text-[#D71921]">
                        <DotoRupee amount={flag.amount} />
                      </span>
                    </div>
                    <p className="text-xs text-[#5A5A5A] dark:text-[#8A8A8A] leading-relaxed">
                      {flag.reason_en}
                    </p>
                    {localized && language !== 'en' && (
                      <p className="text-xs font-indic text-black dark:text-white leading-relaxed pt-1">
                        {localized.explanation}
                      </p>
                    )}
                    {localized?.what_to_do && (
                      <p className="text-xs font-indic text-black/80 dark:text-white/80 pt-1 border-t border-black/10 dark:border-white/10">
                        {localized.what_to_do}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 3. EXPLANATION + LISTEN TILE */}
        <section
          aria-label="Plain language explanation and audio player"
          className="glass-card md:col-span-6 p-6 sm:p-7 flex flex-col justify-between gap-6"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                03 / EXPLANATION · {langInfo.englishName.toUpperCase()}
              </span>
              {isReexplaining && (
                <span className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                  EXPLAINING…
                </span>
              )}
            </div>

            {explanation ? (
              <p
                data-testid="explanation-summary"
                className="text-base md:text-lg leading-relaxed font-indic"
              >
                {explanation.summary}
              </p>
            ) : (
              <p className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A]">
                Preparing plain-language summary…
              </p>
            )}

            {reexplainError && (
              <div
                role="alert"
                className="glass-subpanel px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-[#D71921]/40"
              >
                <p className="text-xs text-[#D71921] leading-relaxed">{reexplainError}</p>
                <button
                  type="button"
                  disabled={isReexplaining}
                  onClick={onRetryExplain}
                  className="min-h-[2.25rem] inline-flex items-center gap-1.5 rounded-full border border-black/25 dark:border-white/25 px-3.5 py-1 font-mono-label text-[0.625rem] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0 disabled:opacity-40"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}
          </div>

          {/* Listen Controls + Dot-Matrix Waveform */}
          <div className="space-y-3 pt-4 border-t border-black/10 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <button
                type="button"
                disabled={!explanation || isLoadingAudio || isReexplaining}
                onClick={handleListenToggle}
                aria-label={isPlaying ? 'Pause audio explanation' : 'Listen to bill explanation'}
                className="min-h-[2.875rem] inline-flex items-center gap-2.5 rounded-full bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white px-5 py-2.5 font-mono-label text-[0.6875rem] font-bold hover:opacity-90 transition-all duration-200 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                {isPlaying ? (
                  <>
                    <span
                      className="w-2 h-2 rounded-full bg-[#D71921] animate-pulse"
                      aria-hidden="true"
                    />
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : isLoadingAudio ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Generating voice…</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Listen · {langInfo.nativeLabel}</span>
                  </>
                )}
              </button>

              <DotMatrixWaveform playing={isPlaying} />
            </div>

            {audioError && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-xs text-[#D71921]">{audioError}</p>
                <button
                  type="button"
                  disabled={isLoadingAudio}
                  onClick={handleListenToggle}
                  className="min-h-[2.125rem] inline-flex items-center gap-1.5 rounded-full border border-black/25 dark:border-white/25 px-3.5 py-1 font-mono-label text-[0.625rem] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0 disabled:opacity-40"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Retry voice
                </button>
              </div>
            )}
          </div>
        </section>

        {/* 4. LINE ITEMS TILE */}
        <section
          aria-label="Bill line items breakdown"
          className="glass-card md:col-span-6 p-6 sm:p-7 flex flex-col gap-5"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
              04 / LINE ITEMS
            </span>
            <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
              COUNT: {String(bill.line_items.length).padStart(2, '0')}
            </span>
          </div>

          <div className="overflow-x-auto -mx-2 px-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-black/15 dark:border-white/15">
                  <th className="py-2.5 pr-3 font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] font-normal">
                    ITEM
                  </th>
                  <th className="py-2.5 px-3 font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] font-normal text-right">
                    AMOUNT
                  </th>
                  <th className="py-2.5 pl-3 font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] font-normal text-right">
                    STATUS
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10 dark:divide-white/10">
                {bill.line_items.map((item, idx) => {
                  const isFlagged = flaggedIndexSet.has(idx);
                  const byIndex = explanation?.line_explanations?.[idx];
                  const normItem = normalizeDescription(item.description);
                  const byDesc = explanation?.line_explanations?.find(
                    (le) => normalizeDescription(le.description) === normItem,
                  );
                  const lineNote =
                    (byIndex && normalizeDescription(byIndex.description) === normItem
                      ? byIndex.meaning
                      : byDesc?.meaning ?? byIndex?.meaning) ?? null;
                  return (
                    <tr key={`${item.description}-${idx}`}>
                      <td className="py-3 pr-3 align-top">
                        <div className="text-sm font-medium">{item.description}</div>
                        {lineNote && (
                          <div className="text-xs text-[#5A5A5A] dark:text-[#8A8A8A] font-indic mt-0.5 leading-snug">
                            {lineNote}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top text-right text-base font-semibold whitespace-nowrap">
                        <DotoRupee amount={item.amount} />
                      </td>
                      <td className="py-3 pl-3 align-top text-right whitespace-nowrap">
                        {isFlagged ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D71921] px-2.5 py-0.5 font-mono-label text-[0.625rem] text-[#D71921]">
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[#D71921]"
                              aria-hidden="true"
                            />
                            FLAG
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-black/20 dark:border-white/20 px-2.5 py-0.5 font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                            OK
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* 5. COMPLAINT DRAFT TILE */}
        <section
          aria-label="Complaint email draft"
          className="glass-card md:col-span-6 p-6 sm:p-7 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                05 / COMPLAINT DRAFT · ENGLISH
              </span>
              <span className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                {complaint
                  ? complaintApproved
                    ? 'USER APPROVED'
                    : 'APPROVAL REQUIRED'
                  : 'ON DEMAND'}
              </span>
            </div>

            {complaintError ? (
              <div role="alert" className="space-y-3">
                <p className="text-sm text-[#D71921] leading-relaxed">{complaintError}</p>
                <button
                  type="button"
                  disabled={isLoadingComplaint}
                  onClick={onDraftComplaint}
                  className="min-h-[2.75rem] inline-flex items-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black px-5 py-2 font-mono-label text-[0.6875rem] font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry complaint draft
                </button>
              </div>
            ) : isLoadingComplaint ? (
              <p className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A]">
                Drafting complaint email…
              </p>
            ) : !complaint ? (
              <div className="glass-subpanel p-5 space-y-4">
                <p className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A] leading-relaxed">
                  {flagCount > 0
                    ? `Generate a formal English dispute email for ${bill.provider} citing all ${flagCount} flagged charge${flagCount === 1 ? '' : 's'} and exact rupee amounts.`
                    : `Generate a polite English billing clarification email for ${bill.provider} referencing your billing period and line items.`}
                </p>
                <button
                  type="button"
                  onClick={onDraftComplaint}
                  data-testid="draft-complaint-btn"
                  className="min-h-[2.875rem] inline-flex items-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white px-5 py-2.5 font-mono-label text-[0.6875rem] font-bold hover:opacity-90 transition-all duration-200 cursor-pointer whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  Draft complaint email
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="complaint-subject"
                    className="block font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1.5"
                  >
                    SUBJECT
                  </label>
                  <input
                    id="complaint-subject"
                    type="text"
                    value={complaintSubject}
                    onChange={(e) => {
                      setComplaintSubject(e.target.value);
                      setComplaintApproved(false);
                    }}
                    className="w-full rounded-xl bg-black/[0.04] dark:bg-white/[0.05] border border-black/15 dark:border-white/15 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="complaint-body"
                    className="block font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1.5"
                  >
                    EMAIL BODY (FILL IN [PLACEHOLDERS])
                  </label>
                  <textarea
                    id="complaint-body"
                    rows={7}
                    value={complaintBody}
                    onChange={(e) => {
                      setComplaintBody(e.target.value);
                      setComplaintApproved(false);
                    }}
                    className="w-full rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] border border-black/15 dark:border-white/15 px-3.5 py-3 text-sm leading-relaxed resize-y"
                  />
                </div>

                {/* Human Approval Gate before external email action */}
                {(() => {
                  const remaining = findUnfilledPlaceholders(
                    `${complaintSubject} ${complaintBody}`,
                  );
                  return (
                    <div className="glass-subpanel p-3.5 space-y-2">
                      {remaining.length > 0 && (
                        <p className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                          {remaining.length} PLACEHOLDER
                          {remaining.length === 1 ? '' : 'S'} TO REVIEW:{' '}
                          {remaining.slice(0, 2).join(', ')}
                          {remaining.length > 2 ? '…' : ''}
                        </p>
                      )}
                      <label
                        htmlFor="approve-complaint-action"
                        className="flex items-start gap-3 cursor-pointer min-h-[2.5rem] pt-0.5"
                      >
                        <input
                          id="approve-complaint-action"
                          type="checkbox"
                          checked={complaintApproved}
                          onChange={(e) => setComplaintApproved(e.target.checked)}
                          className="mt-1 w-4 h-4 accent-[#D71921] shrink-0 cursor-pointer"
                        />
                        <span className="text-xs leading-relaxed">
                          I have reviewed the flagged rupee amounts and approve opening
                          this dispute email in my email app.
                        </span>
                      </label>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {complaint && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={!complaintBody}
                onClick={handleCopyComplaint}
                className="min-h-[2.875rem] inline-flex items-center gap-2 rounded-full border border-black/22 dark:border-white/22 px-5 py-2.5 font-mono-label text-[0.6875rem] hover:border-black/50 dark:hover:border-white/45 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-all duration-200 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>

              {complaintApproved && complaintBody ? (
                <a
                  href={mailtoHref}
                  data-testid="open-email-link"
                  className="min-h-[2.875rem] inline-flex items-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white px-5 py-2.5 font-mono-label text-[0.6875rem] font-bold hover:opacity-90 transition-all duration-200 whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  Open in email app
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  data-testid="open-email-locked"
                  className="min-h-[2.875rem] inline-flex items-center gap-2 rounded-full bg-black/[0.06] dark:bg-white/[0.07] text-[#5A5A5A] dark:text-[#7E7E82] border border-black/12 dark:border-white/14 px-5 py-2.5 font-mono-label text-[0.6875rem] cursor-not-allowed whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  Approve to open email app
                </button>
              )}
            </div>
          )}
        </section>

        {/* 6. WHERE TO COMPLAIN TILE (GOOGLE SEARCH GROUNDED, ON DEMAND) */}
        <section
          aria-label="Where to complain and escalation path"
          className="glass-card md:col-span-6 p-6 sm:p-7 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="font-mono-label text-[0.6875rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                06 / WHERE TO COMPLAIN
              </span>
              <span className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                GOOGLE SEARCH GROUNDED
              </span>
            </div>

            {escalationError ? (
              <div role="alert" className="space-y-3">
                <p className="text-sm text-[#D71921] leading-relaxed">{escalationError}</p>
                <button
                  type="button"
                  disabled={isLoadingEscalation}
                  onClick={onLookupEscalation}
                  className="min-h-[2.75rem] inline-flex items-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black px-5 py-2 font-mono-label text-[0.6875rem] font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry lookup
                </button>
              </div>
            ) : isLoadingEscalation ? (
              <p className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A]">
                Looking up official customer care, appellate officer, and regulator paths…
              </p>
            ) : !escalation ? (
              <div className="glass-subpanel p-5 space-y-4">
                <p className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A] leading-relaxed">
                  Look up verified Customer Care, Grievance / Appellate Officer, and Indian
                  statutory regulator escalation contacts for{' '}
                  <span className="text-black dark:text-white font-medium">
                    {bill.provider}
                  </span>
                  {bill.customer_state ? ` (${bill.customer_state})` : ''} using live Google
                  Search grounding.
                </p>
                <button
                  type="button"
                  onClick={onLookupEscalation}
                  data-testid="lookup-escalation-btn"
                  className="min-h-[2.875rem] inline-flex items-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white px-5 py-2.5 font-mono-label text-[0.6875rem] font-bold hover:opacity-90 transition-all duration-200 cursor-pointer whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  Find official contacts
                </button>
              </div>
            ) : escalation ? (
              <div className="space-y-4">
                {escalation.customerCare && (
                  <div className="glass-subpanel p-4">
                    <h3 className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1.5">
                      LEVEL 1 · CUSTOMER CARE
                    </h3>
                    <p className="text-sm leading-relaxed whitespace-pre-line">
                      {escalation.customerCare}
                    </p>
                  </div>
                )}

                {escalation.grievanceOfficer && (
                  <div className="glass-subpanel p-4">
                    <h3 className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1.5">
                      LEVEL 2 · GRIEVANCE / APPELLATE OFFICER
                    </h3>
                    <p className="text-sm leading-relaxed whitespace-pre-line">
                      {escalation.grievanceOfficer}
                    </p>
                  </div>
                )}

                {escalation.regulatorPath && (
                  <div className="glass-subpanel p-4">
                    <h3 className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A] mb-1.5">
                      LEVEL 3 · REGULATOR / OMBUDSMAN
                    </h3>
                    <p className="text-sm leading-relaxed whitespace-pre-line">
                      {escalation.regulatorPath}
                    </p>
                  </div>
                )}

                {!escalation.customerCare &&
                  !escalation.grievanceOfficer &&
                  !escalation.regulatorPath &&
                  escalation.rawText && (
                    <div className="glass-subpanel p-4 text-sm leading-relaxed whitespace-pre-line">
                      {escalation.rawText}
                    </div>
                  )}

                {/* Grounding Sources */}
                {escalation.sources.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                      VERIFIED SOURCES
                    </div>
                    <ul className="flex flex-wrap gap-2">
                      {escalation.sources
                        .filter((s) => isSafeHttpUrl(s.uri))
                        .slice(0, 6)
                        .map((source) => (
                          <li key={source.uri}>
                            <a
                              href={source.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-full border border-black/20 dark:border-white/20 px-3 py-1.5 text-xs hover:bg-black/5 dark:hover:bg-white/10 transition-colors max-w-[16.25rem]"
                            >
                              <span className="truncate">{source.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}

                {/* Google Search Suggestions (required by grounding terms) */}
                {escalation.searchQueries.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                    <div className="flex items-center gap-1.5 font-mono-label text-[0.625rem] text-[#5A5A5A] dark:text-[#8A8A8A]">
                      <Search className="w-3 h-3" aria-hidden="true" />
                      <span>SEARCH WITH GOOGLE</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {escalation.searchQueries.map((q) => (
                        <a
                          key={q}
                          href={`https://www.google.com/search?q=${encodeURIComponent(q)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-black/15 dark:border-white/15 px-3 py-1.5 text-xs text-[#5A5A5A] dark:text-[#8A8A8A] hover:text-black dark:hover:text-white transition-colors"
                        >
                          <Search className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>{q}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
