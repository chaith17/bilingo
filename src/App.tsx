import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw, RotateCcw } from 'lucide-react';
import { DotMatrixLoader } from './components/DotMatrixLoader';
import { HomeBento, type SelectedUploadFile } from './components/HomeBento';
import { ResultsBento } from './components/ResultsBento';
import { ScamShieldView } from './components/ScamShieldView';
import {
  ApiError,
  draftComplaintApi,
  explainBillApi,
  extractBillApi,
  fetchEscalationApi,
  triageBillApi,
} from './lib/api';
import { checkBill } from './lib/billChecker';
import { PRIVACY_FOOTER_NOTICE } from './lib/i18n';
import { generateSampleBillPng } from './lib/sampleBill';
import {
  hasMovedCards,
  useDesktopBentoCapabilities,
  type FrozenBentoLayout,
} from './lib/useDraggableBento';
import type {
  BillExplanation,
  BillIntakeDecision,
  CheckSummary,
  ComplaintDraft,
  EscalationInfo,
  ExtractedBill,
  LanguageCode,
  PipelineErrorState,
  ProcessingStep,
} from './types';

function classifyPipelineError(err: unknown): PipelineErrorState {
  if (err instanceof ApiError) {
    if (err.code === 'QUOTA_EXHAUSTED' || err.code === 'SEARCH_QUOTA_EXHAUSTED') {
      return {
        kind: 'quota_exhausted',
        message: err.message,
        retryable: true,
        retryAfterSeconds: err.retryAfterSeconds,
      };
    }
    if (err.code === 'RATE_LIMITED' || err.status === 429) {
      return {
        kind: 'rate_limited',
        message: err.message,
        retryable: true,
        retryAfterSeconds: err.retryAfterSeconds,
      };
    }
    return {
      kind: 'service_error',
      message: err.message,
      retryable: err.retryable,
      retryAfterSeconds: err.retryAfterSeconds,
    };
  }
  return {
    kind: 'service_error',
    message:
      err instanceof Error
        ? err.message
        : 'Could not process this bill right now. Please try again.',
    retryable: true,
  };
}

type ActiveTab = 'bill' | 'scam';

function ContrastIcon({ darkMode }: { darkMode: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="transition-transform duration-200"
      style={{ transform: darkMode ? 'rotate(0deg)' : 'rotate(180deg)' }}
    >
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 1.5A6.5 6.5 0 0 0 8 14.5V1.5Z" fill="currentColor" />
    </svg>
  );
}

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('bill');
  const [language, setLanguage] = useState<LanguageCode>('en');

  // Upload state
  const [primaryFile, setPrimaryFile] = useState<SelectedUploadFile | null>(null);
  const [previousFile, setPreviousFile] = useState<SelectedUploadFile | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Pipeline state
  const [step, setStep] = useState<ProcessingStep>('idle');
  const [pipelineError, setPipelineError] = useState<PipelineErrorState | null>(null);
  const [intakeDecision, setIntakeDecision] = useState<BillIntakeDecision | null>(null);
  const [extractedBill, setExtractedBill] = useState<ExtractedBill | null>(null);
  const [extractedPrevious, setExtractedPrevious] = useState<ExtractedBill | null>(null);
  const [checkSummary, setCheckSummary] = useState<CheckSummary | null>(null);
  const [explanation, setExplanation] = useState<BillExplanation | null>(null);
  const [complaint, setComplaint] = useState<ComplaintDraft | null>(null);
  const [escalation, setEscalation] = useState<EscalationInfo | null>(null);
  const [isReexplaining, setIsReexplaining] = useState(false);
  const [reexplainError, setReexplainError] = useState<string | null>(null);
  const [isLoadingComplaint, setIsLoadingComplaint] = useState(false);
  const [isLoadingEscalation, setIsLoadingEscalation] = useState(false);
  const [complaintError, setComplaintError] = useState<string | null>(null);
  const [escalationError, setEscalationError] = useState<string | null>(null);
  const runIdRef = useRef(0);
  const explanationCacheRef = useRef<Partial<Record<LanguageCode, BillExplanation>>>({});

  // Desktop-only bento rearrange state (session-only, never persisted)
  const { enabled: isDesktopDraggable, reducedMotion } = useDesktopBentoCapabilities();
  const [homeLayout, setHomeLayout] = useState<FrozenBentoLayout | null>(null);
  const [scamLayout, setScamLayout] = useState<FrozenBentoLayout | null>(null);
  const [homeResetSignal, setHomeResetSignal] = useState(0);
  const [scamResetSignal, setScamResetSignal] = useState(0);

  useEffect(() => {
    if (!isDesktopDraggable) {
      setHomeLayout(null);
      setScamLayout(null);
    }
  }, [isDesktopDraggable]);

  // Sync `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const runBillPipeline = async (
    file: SelectedUploadFile,
    prevFile: SelectedUploadFile | null,
    targetLang: LanguageCode,
    options?: { resumeIfExtracted?: boolean },
  ) => {
    const currentRunId = ++runIdRef.current;
    const canResumeAtExplain =
      Boolean(options?.resumeIfExtracted) &&
      extractedBill !== null &&
      checkSummary !== null;

    setPipelineError(null);
    setValidationError(null);
    setReexplainError(null);

    if (!canResumeAtExplain) {
      explanationCacheRef.current = {};
      setComplaintError(null);
      setEscalationError(null);
      setIntakeDecision(null);
      setExtractedBill(null);
      setExtractedPrevious(null);
      setCheckSummary(null);
      setExplanation(null);
      setComplaint(null);
      setEscalation(null);
      setIsLoadingComplaint(false);
      setIsLoadingEscalation(false);
    }

    try {
      let activeBill = canResumeAtExplain ? extractedBill : null;
      let activePrevious = canResumeAtExplain ? extractedPrevious : null;
      let activeChecked = canResumeAtExplain ? checkSummary : null;

      if (!activeBill || !activeChecked) {
        // CALL 0: Confidence-based intake routing via Decisions API (gemini-decision-1)
        setStep('triaging');
        const { decision } = await triageBillApi({
          fileBase64: file.base64,
          mimeType: file.mimeType,
        });
        if (runIdRef.current !== currentRunId) return;
        setIntakeDecision(decision);

        if (decision.route === 'reject_non_bill' || decision.route === 'request_retake') {
          setStep('error');
          setPipelineError({
            kind: 'unreadable_bill',
            message: decision.reason,
            retryable: false,
          });
          return;
        }

        // CALL 1: Extract structured bill JSON via Gemini Flash multimodal vision
        setStep('reading');
        const { bill, previousBill } = await extractBillApi({
          fileBase64: file.base64,
          mimeType: file.mimeType,
          previousFileBase64: prevFile?.base64 ?? null,
          previousMimeType: prevFile?.mimeType ?? null,
        });
        if (runIdRef.current !== currentRunId) return;

        // Secondary safety check on extraction legibility (< 0.5 confidence)
        if (!bill.is_bill || typeof bill.confidence !== 'number' || bill.confidence < 0.5) {
          setStep('error');
          setPipelineError({
            kind: 'unreadable_bill',
            message: !bill.is_bill
              ? 'This does not look like a utility or telecom bill. Please upload a clear photo or PDF of an electricity, mobile, broadband, or DTH bill.'
              : 'This photo is too blurry or cropped to read reliably. Please take a sharper, well-lit photo showing all charges and the total.',
            retryable: false,
          });
          return;
        }

        // STEP 2: Deterministic TypeScript Check (NOT the model)
        setStep('checking');
        const checked = checkBill(bill, previousBill);
        activeBill = bill;
        activePrevious = previousBill;
        activeChecked = checked;
        setExtractedBill(bill);
        setExtractedPrevious(previousBill);
        setCheckSummary(checked);
      }

      // CALL 2: Plain-language explanation in chosen language
      setStep('explaining');
      const exp = await explainBillApi({
        bill: activeBill,
        flags: activeChecked.flags,
        language: targetLang,
        previousTotal: activePrevious?.stated_total ?? null,
      });
      if (runIdRef.current !== currentRunId) return;
      explanationCacheRef.current[targetLang] = exp;
      setExplanation(exp);
      setStep('done');
    } catch (err) {
      if (runIdRef.current !== currentRunId) return;
      setStep('error');
      setPipelineError(classifyPipelineError(err));
    }
  };

  const handleAnalyze = () => {
    if (!primaryFile) {
      setValidationError('Please upload a bill photo or PDF first.');
      return;
    }
    void runBillPipeline(primaryFile, previousFile, language);
  };

  const handleRetryPipeline = () => {
    if (!primaryFile) {
      setStep('idle');
      setPipelineError(null);
      return;
    }
    void runBillPipeline(primaryFile, previousFile, language, {
      resumeIfExtracted: true,
    });
  };

  const handleBackToUpload = () => {
    runIdRef.current += 1;
    setStep('idle');
    setPipelineError(null);
    setValidationError(null);
  };

  const handleTrySample = async () => {
    try {
      setValidationError(null);
      const sample = await generateSampleBillPng();
      const uploadObj: SelectedUploadFile = {
        base64: sample.base64,
        mimeType: sample.mimeType,
        fileName: sample.fileName,
        sizeBytes: Math.floor((sample.base64.length * 3) / 4),
        previewUrl: sample.dataUrl,
      };
      setPrimaryFile(uploadObj);
      setPreviousFile(null);
      await runBillPipeline(uploadObj, null, language);
    } catch (err) {
      setStep('error');
      setPipelineError(classifyPipelineError(err));
    }
  };

  const handleResultsLanguageChange = async (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    setReexplainError(null);
    if (!extractedBill || !checkSummary) return;
    const cached = explanationCacheRef.current[nextLang];
    if (cached) {
      setExplanation(cached);
      return;
    }
    setIsReexplaining(true);
    try {
      const exp = await explainBillApi({
        bill: extractedBill,
        flags: checkSummary.flags,
        language: nextLang,
        previousTotal: extractedPrevious?.stated_total ?? null,
      });
      explanationCacheRef.current[nextLang] = exp;
      setExplanation(exp);
    } catch (err) {
      setReexplainError(
        err instanceof Error
          ? err.message
          : 'Could not translate the explanation right now. Please retry.',
      );
    } finally {
      setIsReexplaining(false);
    }
  };

  const handleDraftComplaint = async () => {
    if (!extractedBill || !checkSummary || isLoadingComplaint) return;
    setComplaintError(null);
    setIsLoadingComplaint(true);
    try {
      const draft = await draftComplaintApi({
        bill: extractedBill,
        flags: checkSummary.flags,
      });
      setComplaint(draft);
    } catch (err) {
      setComplaintError(
        err instanceof Error ? err.message : 'Could not draft complaint email.',
      );
    } finally {
      setIsLoadingComplaint(false);
    }
  };

  const handleLookupEscalation = async () => {
    if (!extractedBill || isLoadingEscalation) return;
    setEscalationError(null);
    setIsLoadingEscalation(true);
    try {
      const info = await fetchEscalationApi({
        provider: extractedBill.provider,
        billType: extractedBill.bill_type,
        customerState: extractedBill.customer_state,
      });
      setEscalation(info);
    } catch (err) {
      setEscalationError(
        err instanceof Error ? err.message : 'Could not load escalation contacts.',
      );
    } finally {
      setIsLoadingEscalation(false);
    }
  };

  const handleReset = () => {
    runIdRef.current += 1;
    explanationCacheRef.current = {};
    setStep('idle');
    setIsLoadingComplaint(false);
    setIsLoadingEscalation(false);
    setReexplainError(null);
    setComplaintError(null);
    setEscalationError(null);
    setPipelineError(null);
    setValidationError(null);
    setIntakeDecision(null);
    setExtractedBill(null);
    setExtractedPrevious(null);
    setCheckSummary(null);
    setExplanation(null);
    setComplaint(null);
    setEscalation(null);
    setPrimaryFile(null);
    setPreviousFile(null);
  };

  const isBusy =
    step === 'triaging' ||
    step === 'reading' ||
    step === 'checking' ||
    step === 'explaining';

  const isHomeView = activeTab === 'bill' && !isBusy && step === 'idle';

  const showResetLayout =
    isDesktopDraggable &&
    ((isHomeView && hasMovedCards(homeLayout)) ||
      (activeTab === 'scam' && hasMovedCards(scamLayout)));

  const handleResetBentoLayout = () => {
    if (activeTab === 'scam') {
      setScamResetSignal((n) => n + 1);
    } else if (isHomeView) {
      setHomeResetSignal((n) => n + 1);
    }
  };

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      {/* Top Bar: Wordmark + Red Dot (left), Segmented Nav + Circular Theme Toggle (right) */}
      <header
        data-app-header="true"
        className="sticky top-0 z-30 bg-[#F2F2F2]/75 dark:bg-[#000000]/65 backdrop-blur-md"
      >
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-[60px] sm:h-[68px] flex items-center justify-between gap-2 sm:gap-3">
          {/* Top-left: BILINGO dot-matrix wordmark + red blinking status dot */}
          <button
            type="button"
            onClick={() => setActiveTab('bill')}
            className="inline-flex items-center gap-1.5 sm:gap-3 whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <span className="font-doto text-[17px] sm:text-[26px] font-bold tracking-[0.08em] sm:tracking-[0.18em] leading-none text-black dark:text-white">
              BILINGO
            </span>
            <span
              data-testid="brand-live-dot"
              aria-hidden="true"
              className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#D71921] animate-brand-blink shrink-0"
            />
          </button>

          {/* Top-right: optional Reset Layout + Bill Check / Scam Shield segmented pill + circular theme toggle */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {showResetLayout && (
              <button
                type="button"
                onClick={handleResetBentoLayout}
                className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82] hover:text-black dark:hover:text-white transition-colors duration-200 cursor-pointer whitespace-nowrap px-1.5 py-1"
              >
                RESET LAYOUT
              </button>
            )}
            <nav
              aria-label="Primary sections"
              role="tablist"
              className="glass-nav-pill flex items-center gap-0.5 sm:gap-1 rounded-full p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'bill'}
                onClick={() => setActiveTab('bill')}
                className={`min-h-[34px] sm:min-h-[36px] rounded-full px-2.5 sm:px-4 py-1.5 font-mono-label text-[9.5px] sm:text-[11px] !tracking-[0.06em] sm:!tracking-[0.14em] font-bold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'bill'
                    ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                    : 'text-[#5A5A5A] dark:text-[#8E8E93] hover:text-black dark:hover:text-white'
                }`}
              >
                BILL CHECK
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'scam'}
                onClick={() => setActiveTab('scam')}
                className={`min-h-[34px] sm:min-h-[36px] rounded-full px-2.5 sm:px-4 py-1.5 font-mono-label text-[9.5px] sm:text-[11px] !tracking-[0.06em] sm:!tracking-[0.14em] font-bold transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'scam'
                    ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                    : 'text-[#5A5A5A] dark:text-[#8E8E93] hover:text-black dark:hover:text-white'
                }`}
              >
                SCAM SHIELD
              </button>
            </nav>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="glass-nav-pill w-[38px] h-[38px] sm:w-[42px] sm:h-[42px] rounded-full inline-flex items-center justify-center text-black dark:text-white hover:border-black/30 dark:hover:border-white/30 transition-all duration-200 cursor-pointer shrink-0"
            >
              <ContrastIcon darkMode={darkMode} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 max-w-[1200px] w-full mx-auto px-5 md:px-8 ${
          isHomeView ? 'py-2 lg:py-3 flex flex-col justify-center' : 'py-5 md:py-7'
        }`}
      >
        {activeTab === 'scam' ? (
          <ScamShieldView
            language={language}
            onLanguageChange={setLanguage}
            bentoDragEnabled={isDesktopDraggable}
            reducedMotion={reducedMotion}
            bentoLayout={scamLayout}
            onBentoLayoutChange={setScamLayout}
            bentoResetSignal={scamResetSignal}
          />
        ) : isBusy ? (
          <DotMatrixLoader step={step} />
        ) : step === 'error' && pipelineError ? (
          <section
            role="alert"
            className="glass-card max-w-xl mx-auto p-8 md:p-10 space-y-6 animate-fade-slide"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#8A8A8A]">
                {pipelineError.kind === 'quota_exhausted'
                  ? 'STATUS / QUOTA LIMIT'
                  : pipelineError.kind === 'rate_limited'
                    ? 'STATUS / RATE LIMITED · 429'
                    : pipelineError.kind === 'unreadable_bill'
                      ? 'STATUS / UNREADABLE BILL'
                      : 'STATUS / SERVICE ERROR'}
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#D71921]" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-medium tracking-tight">
                {pipelineError.kind === 'quota_exhausted'
                  ? 'API quota limit reached'
                  : pipelineError.kind === 'rate_limited'
                    ? 'Too many requests right now'
                    : pipelineError.kind === 'unreadable_bill'
                      ? "We couldn't read this bill"
                      : "Analysis couldn't complete"}
              </h1>
              <p className="text-sm text-[#5A5A5A] dark:text-[#8A8A8A] leading-relaxed">
                {pipelineError.message}
              </p>
            </div>

            {primaryFile && pipelineError.kind !== 'unreadable_bill' && (
              <div className="glass-subpanel px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-mono-label text-[10px] text-[#5A5A5A] dark:text-[#8A8A8A]">
                    UPLOAD PRESERVED IN MEMORY
                  </div>
                  <div className="text-xs font-medium truncate mt-0.5">
                    {primaryFile.fileName}
                    {previousFile ? ` + ${previousFile.fileName}` : ''}
                  </div>
                </div>
                <span className="font-mono-label text-[10px] text-[#5A5A5A] dark:text-[#8A8A8A] shrink-0">
                  READY
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-1">
              {pipelineError.kind !== 'unreadable_bill' && primaryFile ? (
                <>
                  <button
                    type="button"
                    onClick={handleRetryPipeline}
                    className="min-h-[46px] inline-flex items-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black px-6 py-2.5 font-mono-label text-[11px] font-bold hover:opacity-90 transition-opacity duration-200 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={handleBackToUpload}
                    className="min-h-[46px] inline-flex items-center gap-2 rounded-full border border-black/25 dark:border-white/25 px-5 py-2.5 font-mono-label text-[11px] hover:bg-black/5 dark:hover:bg-white/10 transition-colors duration-200 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Back to upload
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="min-h-[46px] inline-flex items-center gap-2 rounded-full bg-black text-white dark:bg-white dark:text-black px-6 py-2.5 font-mono-label text-[11px] font-bold hover:opacity-90 transition-opacity duration-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Try another photo
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTrySample()}
                    className="min-h-[46px] inline-flex items-center gap-2 rounded-full border border-black/25 dark:border-white/25 px-5 py-2.5 font-mono-label text-[11px] hover:bg-black/5 dark:hover:bg-white/10 transition-colors duration-200 cursor-pointer"
                  >
                    Try sample bill
                  </button>
                </>
              )}
            </div>
          </section>
        ) : step === 'done' && extractedBill && checkSummary ? (
          <ResultsBento
            bill={extractedBill}
            previousBill={extractedPrevious}
            intakeDecision={intakeDecision}
            checkSummary={checkSummary}
            explanation={explanation}
            complaint={complaint}
            escalation={escalation}
            language={language}
            isReexplaining={isReexplaining}
            reexplainError={reexplainError}
            isLoadingComplaint={isLoadingComplaint}
            isLoadingEscalation={isLoadingEscalation}
            escalationError={escalationError}
            complaintError={complaintError}
            onRetryExplain={() => void handleResultsLanguageChange(language)}
            onDraftComplaint={() => void handleDraftComplaint()}
            onLookupEscalation={() => void handleLookupEscalation()}
            onLanguageChange={(l) => void handleResultsLanguageChange(l)}
            onReset={handleReset}
          />
        ) : (
          <HomeBento
            language={language}
            onLanguageChange={setLanguage}
            primaryFile={primaryFile}
            previousFile={previousFile}
            onPrimaryFileChange={setPrimaryFile}
            onPreviousFileChange={setPreviousFile}
            onAnalyze={handleAnalyze}
            onTrySample={() => void handleTrySample()}
            onOpenScamShield={() => setActiveTab('scam')}
            isBusy={isBusy}
            validationError={validationError}
            onValidationError={setValidationError}
            bentoDragEnabled={isDesktopDraggable}
            reducedMotion={reducedMotion}
            bentoLayout={homeLayout}
            onBentoLayoutChange={setHomeLayout}
            bentoResetSignal={homeResetSignal}
          />
        )}
      </main>

      {/* Quiet Footer: hidden on home landing page; visible on results, pipeline, error, and Scam Shield screens */}
      {!isHomeView && (
        <footer className="border-t border-black/10 dark:border-white/10 mt-auto">
          <div className="max-w-[1200px] mx-auto px-5 md:px-8 pt-3.5 pb-[calc(24px+env(safe-area-inset-bottom))] md:py-3.5 flex flex-col md:flex-row items-center justify-center md:justify-between gap-[6px] md:gap-4 text-center md:text-left">
            <p className="text-[13px] text-[#5A5A5A] dark:text-[#7A7A7A] leading-snug">
              {PRIVACY_FOOTER_NOTICE}
            </p>
            <p className="font-mono-label text-[11px] text-[#5A5A5A] dark:text-[#7A7A7A] shrink-0">
              BILINGO · IN-MEMORY ONLY
            </p>
          </div>
        </footer>
      )}
    </div>
  );
}
