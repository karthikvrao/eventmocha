import React from 'react';
import { cn } from '../../lib/utils';
import { ImageIcon, Video, FileText } from 'lucide-react';
import type { MediaRef } from '../../types/chat';

interface ChatMessageProps {
  role: 'user' | 'agent';
  text: string;
  mediaRefs?: MediaRef[];
  timestamp: string;
  onMediaClick?: (contentId: string) => void;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({
  role,
  text,
  mediaRefs,
  timestamp,
  onMediaClick,
}) => {
  const isAgent = role === 'agent';

  return (
    <div className={cn("flex flex-col gap-1.5 my-3 animate-in fade-in duration-200", isAgent ? "items-start" : "items-end")}>
      <div className="flex items-center gap-2 px-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
          {isAgent ? "Event Agent" : "You"}
        </span>
        <span className="text-[10px] text-neutral-600">{timestamp}</span>
      </div>

      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed transition-all shadow-md",
          isAgent 
            ? "bg-neutral-900 border border-neutral-800 text-neutral-200 rounded-tl-sm" 
            : "bg-amber-500 text-neutral-950 font-medium rounded-tr-sm"
        )}
      >
        <p className="whitespace-pre-wrap">{text}</p>

        {mediaRefs && mediaRefs.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-neutral-800 flex flex-wrap gap-2">
            {mediaRefs.map(ref => (
              <button
                key={ref.asset_id}
                onClick={() => onMediaClick?.(ref.asset_id)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-950/60 border border-neutral-800 hover:border-amber-500/50 text-[11px] text-neutral-300 hover:text-amber-400 transition-all cursor-pointer"
              >
                {ref.asset_type === 'video' ? (
                  <Video className="h-3 w-3 text-amber-400" />
                ) : ref.asset_type === 'image' ? (
                  <ImageIcon className="h-3 w-3 text-amber-400" />
                ) : (
                  <FileText className="h-3 w-3 text-amber-400" />
                )}
                <span className="truncate max-w-[120px]">{ref.title || 'Generated Asset'}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
