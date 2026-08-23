import React, { useState, useRef, useEffect } from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  Send, 
  Sparkles, 
  X, 
  Plus, 
  Video, 
  FileText, 
  ImageIcon,
  Mic,
  MicOff,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';
import { VoiceModeButton } from './VoiceModeButton';
import { VoiceWaveform } from './VoiceWaveform';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";

export interface SelectedContentItem {
  id: string;
  type: string;
  title?: string;
  image?: string;
}

interface LocalAttachment {
  id: string;
  name: string;
  type: 'image' | 'pdf';
  file: File;
  preview?: string;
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
  isAudioActive?: boolean;
  isAudioConnecting?: boolean;
  toggleAudioMode?: () => void;
  disableVoice?: boolean;
  micAnalyser?: AnalyserNode | null;
  playbackAnalyser?: AnalyserNode | null;
  isMuted?: boolean;
  onToggleMute?: () => void;
  audioTranscript?: { text: string; role: 'user' | 'agent' } | null;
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
  isAudioActive = false,
  isAudioConnecting = false,
  toggleAudioMode,
  disableVoice = false,
  micAnalyser = null,
  playbackAnalyser = null,
  isMuted = false,
  onToggleMute,
  audioTranscript = null,
}) => {
  const [inputMessage, setInputMessage] = useState('');
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageContainerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll message feed to bottom
  useEffect(() => {
    if (messageContainerRef.current) {
      messageContainerRef.current.scrollTop = messageContainerRef.current.scrollHeight;
    }
  }, [children, isThinking, audioTranscript]);

  const handleFileChange = (changeEvent: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(changeEvent.target.files || []);
    if (rawFiles.length === 0) return;

    if (attachments.length + rawFiles.length > 5) {
      alert("You can only attach up to 5 items.");
      return;
    }

    const updatedAttachments = [...attachments];

    for (const fileItem of rawFiles) {
      if (fileItem.size > 5 * 1024 * 1024) {
        alert(`${fileItem.name} is too large. Max size is 5MB.`);
        continue;
      }

      const isImage = fileItem.type.startsWith('image/');
      const isPdf = fileItem.type === 'application/pdf';

      if (!isImage && !isPdf) {
        alert(`${fileItem.name} is not a supported file type. Only images and PDFs are allowed.`);
        continue;
      }

      const isDuplicate = attachments.some(
        existingAttachment => existingAttachment.name === fileItem.name && existingAttachment.file.size === fileItem.size
      );
      if (isDuplicate) {
        continue;
      }

      const uniqueId = Math.random().toString(36).substring(2, 9);
      const newAttachment: LocalAttachment = {
        id: uniqueId,
        name: fileItem.name,
        type: isImage ? 'image' : 'pdf',
        file: fileItem,
      };

      if (isImage) {
        newAttachment.preview = URL.createObjectURL(fileItem);
      }

      updatedAttachments.push(newAttachment);
    }

    setAttachments(updatedAttachments);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeAttachment = (attachmentId: string) => {
    setAttachments(previousAttachments => {
      const remainingAttachments = previousAttachments.filter(item => item.id !== attachmentId);
      // Revoke object URL to avoid memory leaks
      const removedAttachment = previousAttachments.find(item => item.id === attachmentId);
      if (removedAttachment?.preview) {
        URL.revokeObjectURL(removedAttachment.preview);
      }
      return remainingAttachments;
    });
  };

  const handleSend = () => {
    if ((!inputMessage.trim() && attachments.length === 0) || !onSend) return;
    // Extract the raw File objects from attachment state
    const rawFiles = attachments.map(item => item.file).filter(Boolean) as File[];
    onSend(inputMessage, rawFiles.length > 0 ? rawFiles : undefined);
    setInputMessage('');
    setAttachments([]);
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
          className="absolute -left-3 top-20 h-6 w-6 rounded-full border border-neutral-800 shadow-md z-50 bg-neutral-900 hover:bg-neutral-800 text-neutral-300 cursor-pointer"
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
            <div ref={messageContainerRef} className="flex-1 p-4 overflow-y-auto space-y-3 custom-scrollbar">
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
              {/* Compact Voice Mode Dashboard (placed above input bar) */}
              {(isAudioActive || isAudioConnecting) && (
                <div className="flex items-center gap-2 px-2.5 py-1.5 bg-neutral-900/80 border border-neutral-800 rounded-xl shadow-inner h-10 justify-between animate-in slide-in-from-bottom-2 duration-300">
                  {/* Status Indicator */}
                  <div className="flex items-center gap-1.5 shrink-0 pl-1 select-none">
                    <span className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      isAudioConnecting 
                        ? "bg-amber-400 animate-pulse" 
                        : isMuted 
                          ? "bg-red-500" 
                          : audioTranscript?.role === 'user'
                            ? "bg-blue-400 animate-pulse"
                            : audioTranscript?.role === 'agent'
                              ? "bg-amber-400 animate-pulse"
                              : "bg-emerald-400 animate-pulse"
                    )} />
                    <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-400">
                      {isAudioConnecting 
                        ? "Connecting" 
                        : isMuted 
                          ? "Muted" 
                          : audioTranscript?.role === 'user' 
                            ? "Speaking" 
                            : audioTranscript?.role === 'agent' 
                              ? "Speaking" 
                              : "Listening"
                      }
                    </span>
                  </div>

                  {/* Middle: Compact Waveform Visualizer */}
                  <div className="flex-1 h-6 min-w-0">
                    <VoiceWaveform 
                      micAnalyser={micAnalyser}
                      playbackAnalyser={playbackAnalyser}
                      isMuted={isMuted}
                      activeRole={audioTranscript ? audioTranscript.role : null}
                    />
                  </div>

                  {/* Right: Mute/Unmute Toggle */}
                  <div className="shrink-0">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          onClick={onToggleMute}
                          variant="ghost"
                          size="icon"
                          disabled={isAudioConnecting}
                          className={cn(
                            "h-7 w-7 rounded-lg border border-neutral-800 active:scale-95 transition-all cursor-pointer",
                            isMuted 
                              ? "bg-red-500/10 text-red-400 border-red-500/20 hover:bg-red-500/20 hover:text-red-300" 
                              : "bg-neutral-800/60 text-neutral-200 hover:bg-neutral-800"
                          )}
                        >
                          {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="bg-neutral-900 border-neutral-800 text-[10px] font-medium">
                        {isMuted ? "Unmute Microphone" : "Mute Microphone"}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              )}

              {/* Selected Content & Local Attachment Preview Chips */}
              {(selectedContent.length > 0 || attachments.length > 0) && (
                <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-1">
                  {/* Selected Gallery Content Chips */}
                  {selectedContent.map((item) => (
                    <div key={item.id} className="relative group/thumb">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="w-12 h-12 rounded-lg overflow-hidden border border-neutral-700 bg-neutral-900 flex items-center justify-center">
                            {item.type === 'email' && <FileText className="h-5 w-5 text-neutral-400" />}
                            {item.type === 'poster' && (
                              item.image ? (
                                <img src={item.image} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <ImageIcon className="h-4 w-4 text-neutral-400" />
                              )
                            )}
                            {item.type === 'video' && (
                              <div className="relative w-full h-full flex items-center justify-center">
                                {item.image ? (
                                  <img src={item.image} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" />
                                ) : null}
                                <Video className="h-4 w-4 text-white drop-shadow-md z-10" />
                              </div>
                            )}
                            {item.type === 'text' && <FileText className="h-5 w-5 text-neutral-400" />}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-[10px] max-w-[200px] break-all">
                          {item.title || item.type}
                        </TooltipContent>
                      </Tooltip>
                      <button 
                        onClick={() => onRemoveSelected?.(item.id)}
                        className="absolute -top-1.5 -right-1.5 bg-neutral-950/90 text-white rounded-full p-0.5 border border-white/20 shadow-lg opacity-0 group-hover/thumb:opacity-100 transition-opacity z-10 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}

                  {/* Local File Attachment Chips */}
                  {attachments.map((attachmentItem) => (
                    <div key={attachmentItem.id} className="relative group/thumb">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="w-12 h-12 rounded-lg overflow-hidden border border-neutral-700 bg-neutral-900 flex items-center justify-center">
                            {attachmentItem.type === 'image' && attachmentItem.preview ? (
                              <img src={attachmentItem.preview} alt="" className="w-full h-full object-cover" />
                            ) : attachmentItem.type === 'image' ? (
                              <ImageIcon className="h-4 w-4 text-neutral-400" />
                            ) : (
                              <FileText className="h-5 w-5 text-amber-400" />
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-[10px] max-w-[200px] break-all">
                          {attachmentItem.name}
                        </TooltipContent>
                      </Tooltip>
                      <button 
                        onClick={() => removeAttachment(attachmentItem.id)}
                        className="absolute -top-1.5 -right-1.5 bg-neutral-950/90 text-white rounded-full p-0.5 border border-white/20 shadow-lg opacity-0 group-hover/thumb:opacity-100 transition-opacity z-10 cursor-pointer"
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
                  placeholder={
                    isAudioActive 
                      ? "Type or speak to Agent..." 
                      : "Ask the agent to brainstorm themes, draft invitations, or plan logistics..."
                  }
                  className="min-h-[80px] p-3 text-xs bg-neutral-900/60 border-neutral-800 focus:border-amber-500/50 rounded-xl"
                />

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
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
                      className="h-8 w-8 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 rounded-lg cursor-pointer"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach Files"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>

                    {toggleAudioMode && (
                      <VoiceModeButton
                        isActive={isAudioActive}
                        isConnecting={isAudioConnecting}
                        onClick={toggleAudioMode}
                        disabled={disableVoice}
                      />
                    )}
                  </div>

                  <Button 
                    className="h-8 px-4 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold rounded-lg text-xs gap-1.5 cursor-pointer"
                    onClick={handleSend}
                    disabled={!inputMessage.trim() && attachments.length === 0}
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
