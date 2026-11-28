import { useEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { HOME_TRANSLATIONS, LANGUAGES } from '../lib/i18n';
import {
  useDraggableBento,
  type FrozenBentoLayout,
} from '../lib/useDraggableBento';
import { ALLOWED_BILL_MIME_TYPES, validateUploadMeta } from '../lib/validation';
import type { LanguageCode } from '../types';

export interface SelectedUploadFile {
  base64: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  previewUrl: string | null;
}

interface HomeBentoProps {
  language: LanguageCode;
  onLanguageChange: (lang: LanguageCode) => void;
  primaryFile: SelectedUploadFile | null;
  previousFile: SelectedUploadFile | null;
  onPrimaryFileChange: (file: SelectedUploadFile | null) => void;
  onPreviousFileChange: (file: SelectedUploadFile | null) => void;
  onAnalyze: () => void;
  onTrySample: () => void;
  onOpenScamShield: () => void;
  isBusy: boolean;
  validationError: string | null;
  onValidationError: (msg: string | null) => void;
  bentoDragEnabled: boolean;
  reducedMotion: boolean;
  bentoLayout: FrozenBentoLayout | null;
  onBentoLayoutChange: (next: FrozenBentoLayout | null) => void;
  bentoResetSignal: number;
}

const HOME_CARD_IDS = ['01', '02', '03', '04', '05', '06'] as const;

const HOW_IT_WORKS_STEPS = [
  { num: '01', label: 'Snap' },
  { num: '02', label: 'Read' },
  { num: '03', label: 'Check' },
  { num: '04', label: 'Explain' },
  { num: '05', label: 'Act' },
] as const;

function RedDotMatrixIcon({ active }: { active: boolean }) {
  return (
    <div
      className={`grid grid-cols-5 gap-[9px] transition-transform duration-200 ${
        active ? 'scale-105' : 'group-hover/drop:scale-105'
      }`}
      aria-hidden="true"
    >
      {Array.from({ length: 25 }).map((_, idx) => (
        <span
          key={idx}
          className="w-[4.5px] h-[4.5px] rounded-full bg-[#D71921] shadow-[0_0_8px_rgba(215,25,33,0.45)]"
        />
      ))}
    </div>
  );
}

function readFileAsUpload(file: File): Promise<SelectedUploadFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      resolve({
        base64,
        mimeType: file.type,
        fileName: file.name,
        sizeBytes: file.size,
        previewUrl: file.type.startsWith('image/') ? dataUrl : null,
      });
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function HomeBento({
  language,
  onLanguageChange,
  primaryFile,
  previousFile,
  onPrimaryFileChange,
  onPreviousFileChange,
  onAnalyze,
  onTrySample,
  onOpenScamShield,
  isBusy,
  validationError,
  onValidationError,
  bentoDragEnabled,
  reducedMotion,
  bentoLayout,
  onBentoLayoutChange,
  bentoResetSignal,
}: HomeBentoProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const previousInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [scamIndex, setScamIndex] = useState(0);
  const [isScamPaused, setIsScamPaused] = useState(false);

  const {
    containerRef,
    isFrozen,
    containerStyle,
    getCardInteractionProps,
    shouldSuppressClick,
  } = useDraggableBento({
    cardIds: HOME_CARD_IDS,
    layout: bentoLayout,
    onLayoutChange: onBentoLayoutChange,
    enabled: bentoDragEnabled,
    reducedMotion,
    resetSignal: bentoResetSignal,
  });

  const t = HOME_TRANSLATIONS[language];
  const currentScam = t.scam_messages[scamIndex] ?? t.scam_messages[0];

  useEffect(() => {
    if (isScamPaused) return;
    const timer = window.setInterval(() => {
      setScamIndex((prev) => (prev + 1) % 4);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isScamPaused]);

  const heroTitleSizeClass =
    language === 'ta' || language === 'te'
      ? 'text-[clamp(24px,2.35vw,36px)] leading-[1.22]'
      : language === 'hi'
        ? 'text-[clamp(30px,3.1vw,44px)] leading-[1.15]'
        : 'text-[clamp(36px,3.6vw,52px)] leading-[1.05]';

  const scamQuoteSizeClass =
    language === 'ta' || language === 'te'
      ? 'text-[16px] leading-[1.42]'
      : language === 'hi'
        ? 'text-[18px] leading-[1.4]'
        : 'text-[20px] leading-[1.35]';

  const handleFileSelection = async (
    file: File | undefined,
    target: 'primary' | 'previous',
  ) => {
    if (!file) return;
    const check = validateUploadMeta(file.type, file.size, ALLOWED_BILL_MIME_TYPES);
    if (!check.ok) {
      onValidationError(check.error);
      return;
    }
    try {
      onValidationError(null);
      const parsed = await readFileAsUpload(file);
      if (target === 'primary') {
        onPrimaryFileChange(parsed);
      } else {
        onPreviousFileChange(parsed);
      }
    } catch {
      onValidationError('Could not read that file. Please try another photo or PDF.');
    }
  };

  const card01 = getCardInteractionProps('01');
  const card02 = getCardInteractionProps('02');
  const card03 = getCardInteractionProps('03');
  const card04 = getCardInteractionProps('04');
  const card05 = getCardInteractionProps('05');
  const card06 = getCardInteractionProps('06');

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      data-testid="home-bento-grid"
      className={
        isFrozen
          ? 'relative w-full'
          : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch animate-fade-slide'
      }
    >
      {/* 01 / HERO CARD (Desktop: Row 1, 7 cols; Tablet: Col 1 Row 1; Mobile: 1st) */}
      <section
        ref={card01.ref}
        style={card01.style}
        onPointerDown={card01.onPointerDown}
        aria-label="Introduction"
        data-bento-card="01"
        className={`glass-card md:col-start-1 md:row-start-1 lg:col-start-1 lg:col-span-7 lg:row-start-1 p-6 flex flex-col justify-between gap-3.5 ${card01.extraClassName}`}
      >
        <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
          01 / BILLS THAT SPEAK YOUR LANGUAGE
        </span>

        <h1
          lang={language}
          className={`${heroTitleSizeClass} font-medium tracking-[-0.025em] [text-wrap:balance] text-black dark:text-white`}
        >
          {t.hero_title}
        </h1>

        <p
          lang={language}
          className="text-[16px] text-[#5A5A5A] dark:text-[#7E7E82] leading-[1.5] max-w-[54ch]"
        >
          {t.hero_body}
        </p>
      </section>

      {/* 02 / UPLOAD CARD (Desktop: Rows 1-2, 5 cols; Tablet: Col 2 Rows 1-2; Mobile: 2nd) */}
      <section
        ref={card02.ref}
        style={card02.style}
        onPointerDown={card02.onPointerDown}
        aria-label="Upload your bill"
        data-bento-card="02"
        className={`glass-card md:col-start-2 md:row-start-1 md:row-span-2 lg:col-start-8 lg:col-span-5 lg:row-start-1 lg:row-span-2 p-6 flex flex-col justify-between gap-4 ${card02.extraClassName}`}
      >
        <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
          02 / UPLOAD
        </span>

        {/* Hidden native file inputs */}
        <input
          ref={fileInputRef}
          id="bill-file-input"
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          className="sr-only"
          disabled={isBusy}
          onChange={(e) => {
            void handleFileSelection(e.target.files?.[0], 'primary');
            e.target.value = '';
          }}
        />
        <input
          ref={cameraInputRef}
          id="bill-camera-input"
          type="file"
          accept="image/jpeg,image/png"
          capture="environment"
          className="sr-only"
          disabled={isBusy}
          onChange={(e) => {
            void handleFileSelection(e.target.files?.[0], 'primary');
            e.target.value = '';
          }}
        />
        <input
          ref={previousInputRef}
          id="previous-bill-input"
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          className="sr-only"
          disabled={isBusy}
          onChange={(e) => {
            void handleFileSelection(e.target.files?.[0], 'previous');
            e.target.value = '';
          }}
        />

        {/* Prominent Drag-and-Drop Zone */}
        <div
          role="button"
          tabIndex={0}
          data-drag-ignore="true"
          aria-label={
            primaryFile
              ? `Selected bill ${primaryFile.fileName}. Click to replace file.`
              : 'Upload bill JPG, PNG, or PDF. Drag and drop or click to choose a file.'
          }
          onClick={() => {
            if (!isBusy) fileInputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isBusy) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (isBusy) return;
            const dropped = e.dataTransfer.files?.[0];
            void handleFileSelection(dropped, 'primary');
          }}
          className={`group/drop glass-dropzone relative flex-1 min-h-[220px] px-5 py-6 flex flex-col items-center justify-center text-center cursor-pointer ${
            dragActive
              ? 'border-black dark:border-white bg-black/[0.06] dark:bg-white/[0.08]'
              : ''
          }`}
        >
          {primaryFile && (
            <button
              type="button"
              disabled={isBusy}
              onClick={(e) => {
                e.stopPropagation();
                onPrimaryFileChange(null);
              }}
              aria-label="Remove selected bill"
              className="absolute top-3 right-3 min-h-[36px] min-w-[36px] rounded-full border border-black/15 dark:border-white/20 flex items-center justify-center text-[#5A5A5A] dark:text-[#9A9AA0] hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors duration-200 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          <RedDotMatrixIcon active={dragActive || Boolean(primaryFile)} />

          <div className="mt-4 space-y-1 max-w-full px-2">
            {primaryFile ? (
              <p className="text-[16px] font-medium text-black dark:text-white truncate max-w-[320px]">
                {primaryFile.fileName}
              </p>
            ) : (
              <p
                lang={language}
                className="text-[16px] leading-[1.4] font-medium text-black dark:text-white max-w-[340px] [text-wrap:balance]"
              >
                {t.upload_prompt}
              </p>
            )}
            <p className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
              {primaryFile
                ? `${formatFileSize(primaryFile.sizeBytes)} · READY`
                : 'JPG · PNG · PDF · MAX 10 MB'}
            </p>
          </div>
        </div>

        {/* Inline validation alert (only when triggered) */}
        {validationError && (
          <div
            role="alert"
            className="rounded-2xl border border-[#D71921]/50 bg-[#D71921]/[0.06] px-4 py-2 text-xs sm:text-sm flex items-center gap-2.5"
          >
            <span
              className="w-2 h-2 rounded-full bg-[#D71921] shrink-0"
              aria-hidden="true"
            />
            <span>{validationError}</span>
          </div>
        )}

        {/* Controls below Upload Area */}
        <div className="flex flex-col gap-2.5">
          {/* Row 1: Take Photo & + Last Month's Bill */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => cameraInputRef.current?.click()}
              className="min-h-[44px] lg:min-h-[40px] inline-flex items-center justify-center rounded-full border border-black/55 dark:border-white/65 px-3.5 xl:px-4 py-2 font-mono-label text-[11px] text-black dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-all duration-200 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              TAKE PHOTO
            </button>

            {previousFile ? (
              <div className="min-h-[44px] lg:min-h-[40px] inline-flex items-center gap-2 rounded-full border border-black/25 dark:border-white/25 bg-black/[0.03] dark:bg-white/[0.05] pl-3.5 pr-1.5 py-1 max-w-full">
                <span className="font-mono-label text-[10px] text-black dark:text-white truncate max-w-[160px]">
                  LAST MONTH: {previousFile.fileName}
                </span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onPreviousFileChange(null)}
                  aria-label="Remove previous month bill"
                  className="w-7 h-7 rounded-full inline-flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/15 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => previousInputRef.current?.click()}
                className="min-h-[44px] lg:min-h-[40px] inline-flex items-center justify-center rounded-full border border-black/18 dark:border-white/18 px-3.5 xl:px-4 py-2 font-mono-label text-[11px] text-black/80 dark:text-white/80 hover:border-black/45 dark:hover:border-white/40 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-all duration-200 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                + LAST MONTH&apos;S BILL
              </button>
            )}
          </div>

          {/* Row 2: Right-aligned Try a Sample Bill & Analyze Bill */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={onTrySample}
              className="min-h-[44px] lg:min-h-[42px] inline-flex items-center justify-center rounded-full border border-black/22 dark:border-white/22 px-3.5 xl:px-4 py-2 font-mono-label text-[11px] text-black/85 dark:text-white/90 hover:border-black/50 dark:hover:border-white/45 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-all duration-200 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              TRY A SAMPLE BILL
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={onAnalyze}
              className="min-h-[44px] lg:min-h-[42px] inline-flex items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white px-4 xl:px-5 py-2 font-mono-label text-[11px] font-bold hover:opacity-90 transition-all duration-200 cursor-pointer disabled:opacity-40 whitespace-nowrap shadow-[0_6px_20px_rgba(0,0,0,0.22)]"
            >
              ANALYZE BILL
            </button>
          </div>
        </div>
      </section>

      {/* 03 / LANGUAGE CARD (Desktop: Row 2, 7 cols; Tablet: Col 1 Row 2; Mobile: 3rd) */}
      <section
        ref={card03.ref}
        style={card03.style}
        onPointerDown={card03.onPointerDown}
        aria-label="Choose explanation language"
        data-bento-card="03"
        className={`glass-card md:col-start-1 md:row-start-2 lg:col-start-1 lg:col-span-7 lg:row-start-2 p-6 flex flex-col justify-between gap-3.5 ${card03.extraClassName}`}
      >
        <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
          03 / LANGUAGE
        </span>

        <div
          className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
          role="radiogroup"
          aria-label="Language"
        >
          {LANGUAGES.map((opt) => {
            const selected = opt.code === language;
            return (
              <button
                key={opt.code}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={isBusy}
                onClick={() => onLanguageChange(opt.code)}
                className={`min-h-[66px] rounded-[16px] border px-3.5 py-3 text-left flex flex-col justify-between transition-all duration-200 cursor-pointer disabled:opacity-50 ${
                  selected
                    ? 'bg-black text-white border-black dark:bg-white dark:text-black dark:border-white shadow-[0_8px_24px_rgba(0,0,0,0.28)]'
                    : 'bg-black/[0.02] dark:bg-white/[0.02] border-black/14 dark:border-white/14 text-black dark:text-white hover:border-black/35 dark:hover:border-white/30 hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                }`}
              >
                <span
                  className={`font-mono-label text-[10px] leading-none ${
                    selected
                      ? 'text-white/70 dark:text-black/60'
                      : 'text-[#666666] dark:text-[#7E7E82]'
                  }`}
                >
                  {opt.code.toUpperCase()}
                </span>
                <span className="text-[16px] font-medium font-indic leading-tight mt-1.5 whitespace-nowrap">
                  {opt.nativeLabel}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 04 / HOW IT WORKS (Desktop: Row 3, 6 cols; Tablet: Row 3 full 2 cols; Mobile: 4th, single row scroll-snap) */}
      <section
        ref={card04.ref}
        style={card04.style}
        onPointerDown={card04.onPointerDown}
        aria-label="How Bilingo works"
        data-bento-card="04"
        className={`glass-card md:col-span-2 lg:col-start-1 lg:col-span-6 lg:row-start-3 p-6 flex flex-col justify-between gap-4 min-w-0 ${card04.extraClassName}`}
      >
        <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
          04 / HOW IT WORKS
        </span>

        <ol className="flex flex-nowrap overflow-x-auto snap-x snap-mandatory no-scrollbar gap-[12px] min-[1100px]:gap-4 pb-0.5 md:grid md:grid-cols-5 md:overflow-visible md:pb-0 flex-1 items-start">
          {HOW_IT_WORKS_STEPS.map((step, idx) => {
            const stepDesc = t.steps[idx];
            return (
              <li
                key={step.num}
                className="flex flex-col pt-2.5 border-t border-black/12 dark:border-white/12 min-w-[144px] shrink-0 snap-start md:min-w-0 md:shrink"
              >
                <span className="font-doto text-[22px] font-semibold leading-none text-black dark:text-white">
                  {step.num}
                </span>
                <span className="text-[18px] font-medium text-black dark:text-white leading-tight mt-2">
                  {step.label}
                </span>
                <p
                  lang={language}
                  className="text-[13px] min-[1100px]:text-[14px] leading-[1.4] text-[#5A5A5A] dark:text-[#7E7E82] mt-[6px] break-normal [overflow-wrap:anywhere]"
                >
                  {stepDesc}
                </p>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 05 / PRIVACY (Desktop: Row 3, 3 cols; Tablet: Row 4 col 1; Mobile: 5th) */}
      <section
        ref={card05.ref}
        style={card05.style}
        onPointerDown={card05.onPointerDown}
        aria-label="Privacy guarantee"
        data-bento-card="05"
        className={`glass-card md:col-span-1 lg:col-start-7 lg:col-span-3 lg:row-start-3 p-6 flex flex-col justify-between gap-4 ${card05.extraClassName}`}
      >
        <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
          05 / PRIVACY
        </span>

        <div
          className="font-doto text-[72px] font-bold leading-none text-black dark:text-white select-none my-auto"
          aria-label="Zero bills stored"
        >
          0
        </div>

        <p
          lang={language}
          className="text-[14px] text-[#5A5A5A] dark:text-[#7E7E82] leading-[1.45]"
        >
          {t.privacy}
        </p>
      </section>

      {/* 06 / SCAM SHIELD (Desktop: Row 3, 3 cols; Tablet: Row 4 col 2; Mobile: 6th) */}
      <section
        ref={card06.ref}
        style={card06.style}
        onPointerDown={card06.onPointerDown}
        onClick={() => {
          if (!isBusy && !shouldSuppressClick()) {
            onOpenScamShield();
          }
        }}
        onMouseEnter={() => setIsScamPaused(true)}
        onMouseLeave={() => setIsScamPaused(false)}
        onFocus={() => setIsScamPaused(true)}
        onBlur={() => setIsScamPaused(false)}
        data-bento-card="06"
        aria-label="Scam Shield"
        className={`group glass-card md:col-span-1 lg:col-start-10 lg:col-span-3 lg:row-start-3 p-6 min-h-[214px] flex flex-col justify-between gap-4 text-left ${
          isBusy ? 'opacity-50 pointer-events-none' : bentoDragEnabled ? '' : 'cursor-pointer'
        } ${card06.extraClassName}`}
      >
        <span className="font-mono-label text-[11px] text-[#666666] dark:text-[#7E7E82]">
          06 / SCAM SHIELD
        </span>

        <div className="min-h-[112px] flex items-center my-auto">
          <p
            key={`${language}-${scamIndex}`}
            lang={language}
            data-testid="scam-rotating-quote"
            className={`${scamQuoteSizeClass} text-black dark:text-white font-normal animate-scam-slide`}
          >
            &ldquo;{currentScam.quote}&rdquo;{' '}
            <span className="text-[#D71921] font-medium">{currentScam.tag}</span>
          </p>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {[0, 1, 2, 3].map((dotIdx) => (
              <span
                key={dotIdx}
                className={`w-1.5 h-1.5 rounded-full transition-colors duration-300 ${
                  dotIdx === scamIndex
                    ? 'bg-black dark:bg-white'
                    : 'bg-black/22 dark:bg-white/25'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={isBusy}
            data-drag-ignore="true"
            onClick={(e) => {
              e.stopPropagation();
              onOpenScamShield();
            }}
            aria-label="Open Scam Shield to check suspicious disconnection messages"
            className="inline-flex items-center justify-center rounded-full p-1 -m-1 text-black/80 dark:text-white/85 cursor-pointer disabled:opacity-50"
          >
            <ArrowRight
              className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1"
              aria-hidden="true"
            />
          </button>
        </div>
      </section>
    </div>
  );
}
