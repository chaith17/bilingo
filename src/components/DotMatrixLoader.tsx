import type { ProcessingStep } from '../types';

interface DotMatrixLoaderProps {
  step: ProcessingStep;
}

const STEP_LABELS: Record<Exclude<ProcessingStep, 'idle' | 'done' | 'error'>, string> = {
  triaging: 'ROUTING BILL…',
  reading: 'READING BILL…',
  checking: 'CHECKING…',
  explaining: 'EXPLAINING…',
};

const PIPELINE: Array<{
  key: 'triaging' | 'reading' | 'checking' | 'explaining';
  num: string;
  label: string;
}> = [
  { key: 'triaging', num: '01', label: 'ROUTE' },
  { key: 'reading', num: '02', label: 'READ' },
  { key: 'checking', num: '03', label: 'CHECK' },
  { key: 'explaining', num: '04', label: 'EXPLAIN' },
];

export function DotMatrixLoader({ step }: DotMatrixLoaderProps) {
  if (step === 'idle' || step === 'done' || step === 'error') return null;
  const activeIdx = PIPELINE.findIndex((p) => p.key === step);
  const statusText = STEP_LABELS[step];

  return (
    <section
      aria-live="polite"
      aria-busy="true"
      className="glass-card p-8 md:p-12 max-w-[42rem] mx-auto w-full animate-fade-slide"
    >
      <div className="flex items-center justify-between gap-4 mb-8">
        <span className="font-mono-label text-[0.6875rem] text-[#666666] dark:text-[#7E7E82]">
          PIPELINE / ACTIVE
        </span>
        <span className="inline-flex items-center gap-2 font-mono-label text-[0.6875rem] text-black dark:text-white">
          <span className="w-2 h-2 rounded-full bg-[#D71921] animate-brand-blink" aria-hidden="true" />
          {statusText}
        </span>
      </div>

      {/* 3x7 Dot-Matrix Sequential Loading Grid */}
      <div
        className="grid grid-cols-7 gap-3 max-w-[16.25rem] mx-auto my-8"
        role="img"
        aria-label={`Processing step: ${statusText}`}
      >
        {Array.from({ length: 21 }).map((_, idx) => {
          const col = idx % 7;
          const row = Math.floor(idx / 7);
          const delayMs = (col * 90 + row * 60) % 900;
          const isAccentDot = row === 1 && col === 3;
          return (
            <span
              key={idx}
              style={{ animationDelay: `${delayMs}ms` }}
              className={`w-3 h-3 rounded-full mx-auto animate-dot-seq ${
                isAccentDot
                  ? 'bg-[#D71921]'
                  : 'bg-black dark:bg-white'
              }`}
            />
          );
        })}
      </div>

      <p
        data-testid="pipeline-headline"
        className="font-doto text-2xl md:text-3xl text-center tracking-wide mb-8"
      >
        PROCESSING
        <span className="inline-flex ml-0.5" aria-hidden="true">
          <span className="animate-ellipsis-1">.</span>
          <span className="animate-ellipsis-2">.</span>
          <span className="animate-ellipsis-3">.</span>
        </span>
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-6 border-t border-black/10 dark:border-white/10">
        {PIPELINE.map((item, idx) => {
          const isComplete = idx < activeIdx;
          const isCurrent = idx === activeIdx;
          return (
            <div
              key={item.key}
              className={`rounded-[1.125rem] px-3 py-3 text-center border transition-all duration-200 ${
                isCurrent
                  ? 'border-black dark:border-white bg-black/5 dark:bg-white/10'
                  : isComplete
                    ? 'border-black/20 dark:border-white/20 opacity-90'
                    : 'border-black/10 dark:border-white/10 opacity-45'
              }`}
            >
              <div className="font-doto text-lg leading-none mb-1">{item.num}</div>
              <div className="font-mono-label text-[0.625rem] text-[#666666] dark:text-[#7E7E82]">
                {item.label}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

interface DotMatrixWaveformProps {
  playing: boolean;
}

const WAVE_HEIGHTS = [2, 4, 3, 5, 4, 2, 5, 3, 4, 5, 2, 4, 3, 2];

export function DotMatrixWaveform({ playing }: DotMatrixWaveformProps) {
  return (
    <div
      className="flex items-end gap-1.5 h-8 px-2"
      aria-hidden="true"
      data-playing={playing ? 'true' : 'false'}
    >
      {WAVE_HEIGHTS.map((maxDots, colIdx) => (
        <div key={colIdx} className="flex flex-col-reverse gap-1">
          {Array.from({ length: 5 }).map((_, dotIdx) => {
            const active = dotIdx < maxDots;
            const delayMs = colIdx * 75 + dotIdx * 45;
            return (
              <span
                key={dotIdx}
                style={playing ? { animationDelay: `${delayMs}ms` } : undefined}
                className={`w-1 h-1 rounded-full transition-opacity ${
                  playing && active
                    ? 'bg-black dark:bg-white animate-dot-seq'
                    : active
                      ? 'bg-black/35 dark:bg-white/35'
                      : 'bg-black/10 dark:bg-white/10'
                }`}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
