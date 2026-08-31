import React, { useEffect, useRef } from 'react';
import { cn } from '../../lib/utils';
import ReactMarkdown from 'react-markdown';
import { ImageIcon, Video, FileText, ExternalLink, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import type { MediaRef, WorkspaceResult } from '../../types/chat';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import { useWorkspaceStatus } from '../../hooks/useWorkspaceStatus';
import { Button } from '../ui/button';

interface ChatMessageProps {
  role: 'user' | 'agent';
  text: string;
  mediaRefs?: MediaRef[];
  timestamp: string;
  workspaceResults?: WorkspaceResult[];
  onMediaClick?: (contentId: string) => void;
  onRetryAction?: (action: string) => void;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({
  role,
  text,
  mediaRefs,
  timestamp,
  workspaceResults,
  onMediaClick,
  onRetryAction,
}) => {
  const isAgent = role === 'agent';
  const { hasConsent, isConnecting, connect } = useWorkspaceStatus();
  const hasAttemptedAutoRetry = useRef(false);

  // Auto-retry when workspace consent is granted
  useEffect(() => {
    if (isAgent && hasConsent && !hasAttemptedAutoRetry.current) {
      const pendingAction = workspaceResults?.find(item => item.error_code === 'WORKSPACE_CONSENT_REQUIRED');
      if (pendingAction && onRetryAction) {
        hasAttemptedAutoRetry.current = true;
        onRetryAction(pendingAction.action);
      }
    }
  }, [hasConsent, isAgent, workspaceResults, onRetryAction]);

  const renderWorkspaceResults = () => {
    if (!workspaceResults || workspaceResults.length === 0) return null;

    // Filter out entries that are "Consent Required" if consent is already present
    // OR if we've already triggered the auto-retry.
    const visibleResults = workspaceResults.filter(resultItem => {
      if (resultItem.error_code === 'WORKSPACE_CONSENT_REQUIRED' && (hasConsent || hasAttemptedAutoRetry.current)) {
        return false;
      }
      return true;
    });

    if (visibleResults.length === 0) return null;

    return (
      <div className="mt-3 space-y-2 border-t border-neutral-800/80 pt-2.5">
        {visibleResults.map((resultItem, idx) => {
          const isConsentRequired = resultItem.error_code === 'WORKSPACE_CONSENT_REQUIRED';
          const isSuccess = resultItem.status === 'success';

          return (
            <div
              key={idx}
              className="flex flex-col gap-1.5 bg-neutral-950/60 p-2.5 rounded-xl border border-neutral-800/80"
            >
              <div className="flex items-center gap-2 text-xs font-medium">
                {isSuccess ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
                )}
                
                <span className={cn(
                  "flex-1 leading-tight text-xs",
                  isSuccess ? "text-emerald-300" : "text-amber-300"
                )}>
                  {resultItem.message}
                </span>

                {isSuccess && resultItem.link && (
                  <TooltipProvider delay={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <a 
                          href={resultItem.link} 
                          target="_blank" 
                          rel="noreferrer" 
                          className="p-1 px-1.5 rounded-md bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 transition-all border border-emerald-500/20"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="bg-neutral-900 text-neutral-100 border-neutral-800 text-[11px]">
                        Open in Google Workspace
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>

              {isConsentRequired && !hasConsent && (
                <div className="mt-1">
                  <Button
                    size="sm"
                    onClick={connect}
                    disabled={isConnecting}
                    className="w-full bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs h-7 rounded-lg font-semibold transition-all active:scale-[0.98]"
                  >
                    {isConnecting ? <Loader2 className="h-3 w-3 animate-spin mr-1.5" /> : null}
                    Connect Google Workspace
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className={cn("flex flex-col gap-1.5 my-3 animate-in fade-in duration-200", isAgent ? "items-start" : "items-end")}>
      <div className="flex items-center gap-2 px-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
          {isAgent ? "EM Agent" : "You"}
        </span>
        <span className="text-[10px] text-neutral-600">{timestamp}</span>
      </div>

      {/* Message Bubble */}
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed transition-all shadow-md",
          isAgent 
            ? "bg-neutral-900 border border-neutral-800 text-neutral-200 rounded-tl-sm" 
            : "bg-amber-500 text-neutral-950 font-medium rounded-tr-sm"
        )}
      >
        {/* Markdown Text rendering */}
        <div className={cn("prose prose-xs max-w-none break-words leading-relaxed", isAgent ? "prose-invert" : "text-neutral-950")}>
          <ReactMarkdown
            components={{
              p: (props) => <p className="m-0 mb-1.5 last:mb-0" {...props} />,
              a: (props) => <a className="underline hover:opacity-80 transition-opacity" target="_blank" rel="noopener noreferrer" {...props} />,
            }}
          >
            {text}
          </ReactMarkdown>
        </div>

        {/* Workspace Results Integration */}
        {isAgent && renderWorkspaceResults()}

        {/* Interleaved Media Visual Preview Tiles */}
        {mediaRefs && mediaRefs.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {mediaRefs.map((item, idx) => (
              <div 
                key={item.asset_id || idx} 
                className={cn(
                  "relative w-20 h-20 rounded-lg overflow-hidden border border-neutral-800 shadow-sm transition-transform duration-200",
                  item.asset_id ? "cursor-pointer hover:scale-105 active:scale-95 hover:border-amber-500/50" : "cursor-default"
                )}
                onClick={() => item.asset_id && onMediaClick?.(item.asset_id)}
                title={item.title || item.asset_type || "Media Attachment"}
              >
                {/* Media preview tile (consistent video placeholder vs image) */}
                {item.asset_type === 'video' ? (
                  <div className="w-full h-full bg-neutral-900 flex flex-col items-center justify-center border border-neutral-800 gap-0.5">
                    <Video className="h-5 w-5 text-amber-400" />
                    <span className="text-[8px] font-bold text-neutral-400 uppercase tracking-tighter">Video</span>
                  </div>
                ) : (item.asset_type === 'image' || item.thumbnail_url || item.url) ? (
                  <div className="relative w-full h-full">
                    <img 
                      src={item.thumbnail_url || item.url} 
                      alt={item.title || `attachment-${idx}`} 
                      className="w-full h-full object-cover" 
                    />
                    <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                      <ImageIcon className="h-3.5 w-3.5 text-white opacity-60 shadow-sm" />
                    </div>
                  </div>
                ) : (
                  <div className="w-full h-full bg-neutral-950/80 flex items-center justify-center">
                    <FileText className="h-5 w-5 text-neutral-400" />
                  </div>
                )}
                
                {item.version !== undefined && item.version !== null && (
                  <span className="absolute top-1 left-1 px-1 py-0.5 rounded text-[9px] font-extrabold bg-amber-500 text-neutral-950 leading-none shadow-sm z-10">
                    v{item.version}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
