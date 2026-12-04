'use client';

interface AudioWaveformProps {
  label: string;
  active: boolean;
  level: number;
  accentClass: string;
}

const BAR_WEIGHTS = [0.45, 0.72, 0.95, 0.65, 1.0, 0.8, 0.55, 0.9, 0.6, 0.4];

export function AudioWaveform({ label, active, level, accentClass }: AudioWaveformProps) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 dark:border-slate-800 px-3 py-2 surface-muted">
      <span
        className={`h-2.5 w-2.5 rounded-full ${
          active ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
        }`}
        aria-hidden="true"
      />
      <span className="text-xs font-medium min-w-[74px]">{label}</span>
      <div className="flex items-end gap-1 h-5" aria-hidden="true">
        {BAR_WEIGHTS.map((weight, idx) => {
          const heightPct = active ? Math.max(18, Math.min(100, Math.round(level * weight * 100))) : 18;
          return (
            <span
              key={idx}
              className={`w-1 rounded-full transition-all duration-100 ${
                active ? accentClass : 'bg-slate-400/40'
              }`}
              style={{ height: `${heightPct}%` }}
            />
          );
        })}
      </div>
    </div>
  );
}
