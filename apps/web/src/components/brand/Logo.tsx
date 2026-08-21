import React from 'react';

interface LogoProps {
  className?: string;
  showText?: boolean;
}

export const Logo: React.FC<LogoProps> = ({ className = '', showText = true }) => {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      {/* Brand Icon Matching Favicon Design */}
      <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center shadow-lg shadow-orange-500/20 shrink-0 p-1.5">
        <svg viewBox="0 0 100 100" className="w-full h-full" fill="none">
          <g transform="matrix(1.3 0 0 1.3 -15 -15)">
            {/* Steam */}
            <path d="M37 28 C34 24, 38 20, 36 17" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" opacity="0.95" />
            <path d="M48 27 C45 22, 49 18, 47 15" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" opacity="0.95" />
            <path d="M59 28 C56 24, 60 20, 58 17" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" opacity="0.95" />
            
            {/* Cup */}
            <path d="M26 36 H64 C64 36, 64 58, 45 58 C26 58, 26 36, 26 36 Z" fill="#ffffff" />
            
            {/* Handle */}
            <path d="M62 39 C72 39, 75 49, 64 53" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round" />
            
            {/* Saucer */}
            <rect x="21" y="65" width="48" height="5" rx="2.5" fill="#ffffff" opacity="0.95" />
          </g>
        </svg>
      </div>

      {showText && (
        <div className="flex flex-col">
          <span className="font-bold text-lg leading-tight tracking-tight text-neutral-100">
            EventMocha
          </span>
          <span className="text-[10px] uppercase font-semibold tracking-wider text-amber-400">
            Event Collab Agent
          </span>
        </div>
      )}
    </div>
  );
};
