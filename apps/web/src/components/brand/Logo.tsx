import React from 'react';

interface LogoProps {
  className?: string;
  showText?: boolean;
}

export const Logo: React.FC<LogoProps> = ({ className = '', showText = true }) => {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center shadow-lg shadow-orange-500/20 shrink-0">
        <span className="text-xl select-none">☕</span>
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
