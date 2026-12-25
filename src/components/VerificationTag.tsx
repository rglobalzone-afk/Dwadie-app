import { BadgeCheck, ShieldCheck } from 'lucide-react';

interface TagProps {
  variant?: 'light' | 'dark';
  label?: string;
  compact?: boolean;
  className?: string;
}

export function ActivatedTag({
  variant = 'light',
  label = 'Activated',
  compact = false,
  className = '',
}: TagProps) {
  const sizeClass = compact ? 'px-2 py-0.5 text-[10px] gap-1' : 'px-2.5 py-0.5 text-[11px] gap-1.5';
  const iconClass = compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0';
  const toneClass =
    variant === 'dark'
      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
      : 'border-emerald-300/80 bg-gradient-to-r from-emerald-50 to-teal-50 text-emerald-800 shadow-[0_1px_2px_rgba(16,185,129,0.08)]';

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border font-semibold tracking-tight ${sizeClass} ${toneClass} ${className}`}
      title="Activated Dwadie customer account"
    >
      <ShieldCheck className={`${iconClass} ${variant === 'dark' ? 'text-emerald-300' : 'text-emerald-600'}`} />
      {label}
    </span>
  );
}

export function VerifiedTag({
  variant = 'light',
  label = 'Verified',
  compact = false,
  className = '',
}: TagProps) {
  const sizeClass = compact ? 'px-2 py-0.5 text-[10px] gap-1' : 'px-2.5 py-0.5 text-[11px] gap-1.5';
  const iconClass = compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0';
  const toneClass =
    variant === 'dark'
      ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
      : 'border-blue-300/80 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#0c2d6e] shadow-[0_1px_2px_rgba(37,99,235,0.08)]';

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border font-semibold tracking-tight ${sizeClass} ${toneClass} ${className}`}
      title="Verified Dwadie trader"
    >
      <BadgeCheck className={`${iconClass} ${variant === 'dark' ? 'text-sky-300' : 'text-blue-600'}`} />
      {label}
    </span>
  );
}
