import React from 'react';
import { AudioLines, X, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";

interface VoiceModeButtonProps {
  isActive: boolean;
  isConnecting: boolean;
  onClick: () => void;
  disabled?: boolean;
}

export const VoiceModeButton: React.FC<VoiceModeButtonProps> = ({
  isActive,
  isConnecting,
  onClick,
  disabled = false,
}) => {
  console.log("[VoiceModeButton] Rendered with props:", { isActive, isConnecting, disabled });
  return (
    <TooltipProvider delay={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={(mouseEvent) => {
              console.log("[VoiceModeButton] HTML Button Clicked! isActive:", isActive, "isConnecting:", isConnecting, "disabled:", disabled);
              mouseEvent.stopPropagation();
              onClick();
            }}
            disabled={disabled}
            className={cn(
              "relative h-9 w-9 rounded-full transition-all duration-300 flex items-center justify-center border cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50 disabled:pointer-events-none",
              isActive 
                ? "bg-red-500/20 border-red-500/50 hover:bg-red-500/30 text-red-400" 
                : "bg-accent/20 border-border/40 hover:bg-primary/10 hover:text-primary text-muted-foreground"
            )}
          >
            {isConnecting ? (
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
            ) : isActive ? (
              <X className="h-4 w-4 text-red-500 animate-in zoom-in-50 duration-200" />
            ) : (
              <AudioLines className="h-4 w-4" />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="bg-card border-border/50 text-xs font-medium">
          {isConnecting 
            ? "Connecting to voice server..." 
            : isActive 
              ? "Disconnect Voice Mode" 
              : "Start Voice Mode"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
