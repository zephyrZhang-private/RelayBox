import { useEffect, useRef, useState } from 'react';
import { AlertCircle, HelpCircle } from 'lucide-react';

interface HelpTipProps {
  text: string;
  variant?: 'info' | 'warn';
  align?: 'left' | 'center' | 'right';
  side?: 'top' | 'bottom';
  label?: string;
}

export function HelpTip({
  text,
  variant = 'info',
  align = 'center',
  side = 'top',
  label,
}: HelpTipProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const posSide = side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5';
  const posAlign =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  const Icon = variant === 'warn' ? AlertCircle : HelpCircle;
  const colorClass =
    variant === 'warn'
      ? 'text-amber-500 hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300'
      : 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300';

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center align-middle shrink-0"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label || text}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className={`inline-flex items-center justify-center rounded-full p-0.5 transition-colors cursor-help ${colorClass}`}
      >
        <Icon className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className={`absolute z-50 w-64 max-w-[min(18rem,calc(100vw-2rem))] px-2.5 py-2 rounded-lg text-[11px] font-normal leading-relaxed whitespace-normal text-left shadow-lg bg-slate-900 text-slate-100 border border-slate-700/80 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-300 pointer-events-none ${posSide} ${posAlign}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
