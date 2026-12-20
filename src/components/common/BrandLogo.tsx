interface BrandLogoProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export function BrandLogo({ variant = 'light', compact = false }: BrandLogoProps) {
  const mainTextColor = variant === 'dark' ? 'text-white' : 'text-[#102A56]';

  return (
    <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
          variant === 'dark'
            ? 'bg-[#2563EB] text-white shadow-sm shadow-[#2563EB]/30'
            : 'bg-[#102A56] text-white shadow-sm shadow-[#102A56]/20'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 2.5 4.5 5.6v5.8c0 5.1 3.2 9.4 7.5 10.6 4.3-1.2 7.5-5.5 7.5-10.6V5.6L12 2.5Z" />
          <path d="M7.8 9.8 12 7.9l4.2 1.9-4.2 1.9-4.2-1.9Z" fill="currentColor" stroke="none" />
          <path d="M9.6 11.4v2.1c0 .9 1.1 1.6 2.4 1.6s2.4-.7 2.4-1.6v-2.1" />
        </svg>
      </div>
      {!compact && (
        <span className={`text-lg font-bold tracking-tight ${mainTextColor}`}>
          Cendekia<span className={variant === 'dark' ? 'text-[#38BDF8]' : 'text-[#2563EB]'}>CBT</span>
        </span>
      )}
    </div>
  );
}
