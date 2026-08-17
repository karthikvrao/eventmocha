import React, { useState, useRef, useEffect } from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  Send, 
  Sparkles,
  X,
  Plus
} from 'lucide-react';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";

interface SelectedContentItem {
  id: string;
  title: string;
  type?: string;
}

interface AiAssistantPanelProps {
  isCollapsed: boolean;
  width?: number;
  isResizing?: boolean;
  onMouseDown?: (event: React.MouseEvent) => void;
  onToggle: () => void;
  selectedContent?: SelectedContentItem[];
  onRemoveSelected?: (contentId: string) => void;
  children?: React.ReactNode;
  onSend?: (messageText: string, attachedFiles?: File[]) => void;
  connected?: boolean;
  isThinking?: boolean;
}

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({ 
  isCollapsed, 
  width = 340,
  isResizing = false,
  onMouseDown,
  onToggle,
  selectedContent = [],
  onRemoveSelected,
  children,
  onSend,
  connected = false,
  isThinking = false,
}) => {
  const [inputMessage, setInputMessage] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageContainerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll message feed to bottom
  useEffect(() => {
    if (messageContainerRef.current) {
      messageContainerRef.current.scrollTop = messageContainerRef.current.scrollHeight;
    }
  }, [children, isThinking]);

  const handleFileChange = (changeEvent: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(changeEvent.target.files || []);
    if (fileList.length === 0) return;
    setAttachedFiles(previousFiles => [...previousFiles, ...fileList].slice(0, 5));
  };

  const handleSend = () => {
    if (!inputMessage.trim() && attachedFiles.length === 0) return;
    onSend?.(inputMessage, attachedFiles);
    setInputMessage('');
    setAttachedFiles([]);
  };

  const handleKeyDown = (keyboardEvent: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (keyboardEvent.key === 'Enter' && !keyboardEvent.shiftKey) {
      keyboardEvent.preventDefault();
      handleSend();
    }
  };

  return (
    <TooltipProvider delay={0}>
      <aside 
        style={{ width: isCollapsed ? 64 : width }}
        className={cn(
          "border-l border-neutral-800/80 bg-neutral-950/40 backdrop-blur-md flex flex-col relative z-40",
          !isResizing && "transition-[width] duration-300",
          isCollapsed ? "w-16" : ""
        )}
      >
        {/* Resize Handle */}
        {!isCollapsed && (
          <div 
            className="absolute top-0 left-0 w-1 h-full cursor-col-resize z-50 hover:bg-amber-500/20 transition-colors"
            onMouseDown={onMouseDown}
          />
        )}

        {/* Toggle Button */}
        <Button 
          variant="secondary" 
          size="icon" 
          className="absolute -left-3 top-20 h-6 w-6 rounded-full border border-neutral-800 shadow-md z-50 bg-neutral-900 hover:bg-neutral-800 text-neutral-300"
          onClick={onToggle}
        >
          {isCollapsed ? <ChevronLeft className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </Button>

        {isCollapsed ? (
          <div className="flex-1 flex flex-col items-center py-6 gap-6">
            <Tooltip>
              <TooltipTrigger asChild onClick={onToggle}>
                <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 cursor-pointer border border-amber-500/20">
                  <Sparkles className="h-5 w-5" />
                </div>
              </TooltipTrigger>
              <TooltipContent side="left">
                Open AI Agent
              </TooltipContent>
            </Tooltip>
          </div>
        ) : (
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 border-b border-neutral-800/80 flex items-center justify-between bg-neutral-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-neutral-100 leading-tight">Event Creative Agent</h2>
                  <p className="text-[11px] text-neutral-400">Collaborative content partner</p>
                </div>
              </div>

              {/* Live Connection Status Indicator */}
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-neutral-900 border border-neutral-800">
                <span className={cn(
                  "w-2 h-2 rounded-full",
                  connected ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
                )} />
                <span className="text-[10px] font-medium text-neutral-400">
                  {connected ? "Connected" : "Connecting"}
                </span>
              </div>
            </div>

            {/* Message Feed */}
            <div ref={messageContainerRef} className="flex-1 p-4 overflow-y-auto space-y-3">
              {children}

              {/* Agent Thinking Indicator */}
              {isThinking && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-neutral-900/60 border border-neutral-800 max-w-[85%] mr-auto shadow-sm animate-in fade-in">
                  <span className="text-xs text-neutral-400">Thinking...</span>
                  <span className="flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:0ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:300ms]" />
                  </span>
                </div>
              )}
            </div>

            {/* Input Bar */}
            <div className="p-4 border-t border-neutral-800/80 bg-neutral-950/60 space-y-3">
              {/* Selected Context Chips */}
              {selectedContent.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                  {selectedContent.map(contentItem => (
                    <div 
                      key={contentItem.id}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-neutral-900 border border-neutral-800 text-[11px] text-neutral-300"
                    >
                      <span className="truncate max-w-[120px]">{contentItem.title}</span>
                      <button 
                        onClick={() => onRemoveSelected?.(contentItem.id)}
                        className="hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Attachments */}
              {attachedFiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {attachedFiles.map((fileItem, fileIndex) => (
                    <div key={fileIndex} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[11px]">
                      <span className="truncate max-w-[120px]">{fileItem.name}</span>
                      <button 
                        onClick={() => setAttachedFiles(previousFiles => previousFiles.filter((_, itemIndex) => itemIndex !== fileIndex))}
                        className="hover:text-red-400 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="relative flex flex-col gap-2">
                <Textarea 
                  value={inputMessage}
                  onChange={(changeEvent) => setInputMessage(changeEvent.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask the agent to brainstorm themes, draft invitations, or plan logistics..."
                  className="min-h-[80px] p-3 text-xs bg-neutral-900/60 border-neutral-800 focus:border-amber-500/50 rounded-xl"
                />

                <div className="flex items-center justify-between">
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleFileChange} 
                    className="hidden" 
                    multiple 
                    accept="image/*,application/pdf"
                  />
                  <Button 
                    variant="ghost" 
                    size="icon" 
                    className="h-8 w-8 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 rounded-lg"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach Files"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>

                  <Button 
                    className="h-8 px-4 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold rounded-lg text-xs gap-1.5"
                    onClick={handleSend}
                    disabled={!inputMessage.trim() && attachedFiles.length === 0}
                  >
                    <span>Send</span>
                    <Send className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </aside>
    </TooltipProvider>
  );
};
