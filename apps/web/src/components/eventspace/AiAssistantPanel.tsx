import React, { useState, useRef } from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  Send, 
  Sparkles,
  Circle,
  X,
  Video,
  FileText,
  ImageIcon,
  // Plus,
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
  emailImage?: string;
  version?: number;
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
  isVoiceActive?: boolean;
  isVoiceConnecting?: boolean;
  toggleVoiceMode?: () => void;
  disableVoice?: boolean;
  micAnalyser?: AnalyserNode | null;
  playbackAnalyser?: AnalyserNode | null;
  isMuted?: boolean;
  onToggleMute?: () => void;
  audioTranscript?: { text: string; role: 'user' | 'agent' } | null;
  isAgentThinking?: boolean;
}

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({ 
  isCollapsed, 
  width = 320,
  isResizing = false,
  onMouseDown,
  onToggle,
  selectedContent = [],
  onRemoveSelected,
  children,
  onSend,
  connected = true,
  isVoiceActive = false,
  isVoiceConnecting = false,
  toggleVoiceMode,
  disableVoice = false,
  micAnalyser = null,
  playbackAnalyser = null,
  isMuted = false,
  onToggleMute,
  audioTranscript = null,
  isAgentThinking = false,
}) => {
  console.log("[AiAssistantPanel] Rendered. Props:", { connected, isVoiceActive, isVoiceConnecting, hasToggleVoiceMode: !!toggleVoiceMode, disableVoice });
  const [inputMessage, setInputMessage] = useState('');
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleSubmit = () => {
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
      handleSubmit();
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
        {/* Resize Handle - Invisible Edge (Left side for right panel) */}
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
          className="absolute -left-3 top-20 h-6 w-6 rounded-full border border-neutral-800 shadow-md z-50 bg-neutral-900 hover:bg-neutral-800 text-neutral-300 focus:outline-none cursor-pointer"
          onClick={onToggle}
        >
          {!isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronLeft className="h-3 w-3" />}
        </Button>

        {/* Header */}
        <div className="p-4 border-b border-neutral-800/80 flex items-center justify-between">
          {!isCollapsed ? (
            <div className="flex items-center gap-2">
              <div className="relative">
                <Sparkles className="h-4 w-4 text-amber-400" />
                <Circle className="absolute -top-1 -right-1 h-2 w-2 fill-amber-400 text-amber-400 animate-pulse" />
              </div>
              <h2 className="text-sm font-bold tracking-tight text-neutral-100">EM Agent</h2>
            </div>
          ) : (
            <div className="mx-auto mt-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="p-2 cursor-pointer rounded-xl hover:bg-white/5 transition-colors" onClick={onToggle}>
                    <Sparkles className="h-5 w-5 text-amber-400" />
                  </div>
                </TooltipTrigger>
                <TooltipContent side="left" className="bg-neutral-900 border-neutral-800 text-xs font-medium">
                  EM Agent
                </TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>

        {/* Message Thread */}
        <div className="flex-1 overflow-y-auto p-4 pb-6 custom-scrollbar flex flex-col-reverse gap-6">
          {isCollapsed ? null : (
            children || (
              <div className="text-sm text-neutral-500 italic text-center py-10 w-full flex items-center justify-center">
                Waiting for connection...
              </div>
            )
          )}
        </div>

        {/* Input Bar */}
        {!isCollapsed && (
          <div className="p-4 border-t border-neutral-800/80 bg-neutral-950/50 animate-in fade-in slide-in-from-bottom-3 duration-300">
            {/* Thinking Indicator in Voice Mode (Placed directly above the waveform dashboard) */}
            {isVoiceActive && isAgentThinking && (
              <div className="flex items-center gap-2 px-3 py-1.5 mb-2 rounded-xl bg-neutral-900/90 border border-neutral-800/80 w-fit mr-auto shadow-sm animate-in fade-in slide-in-from-bottom-2 duration-200">
                <span className="text-xs text-neutral-300 font-medium">Thinking...</span>
                <span className="flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:0ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:300ms]" />
                </span>
              </div>
            )}

            {/* Compact Voice Mode Dashboard (Placed ABOVE the input bar) */}
            {(isVoiceActive || isVoiceConnecting) && (
              <div className="flex items-center gap-2 px-2.5 py-1.5 mb-3 bg-neutral-900/80 border border-neutral-800 rounded-xl shadow-inner h-10 justify-between animate-in slide-in-from-bottom-2 duration-300">
                {/* Left: Status Indicator */}
                <div className="flex items-center gap-1.5 shrink-0 pl-1 select-none">
                  <span className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    isVoiceConnecting 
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
                    {isVoiceConnecting 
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

                {/* Right: Mute/Unmute Toggle Icon */}
                <div className="shrink-0">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        onClick={onToggleMute}
                        variant="ghost"
                        size="icon"
                        disabled={isVoiceConnecting}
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

            {/* Standard Input Bar (Always accessible) */}
            <>
              {/* Selected Content & Local Attachments */}
              {(selectedContent.length > 0 || attachments.length > 0) && (
                <div className="flex flex-wrap gap-2 mb-3 max-h-32 overflow-y-auto custom-scrollbar p-1">
                  {/* Selected Gallery Content Chips */}
                  {selectedContent.map((item) => (
                    <div key={item.id} className="relative group/thumb">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="w-12 h-12 rounded-lg overflow-hidden border border-neutral-800 bg-neutral-900 flex items-center justify-center relative">
                            {item.type === 'email' && <FileText className="h-5 w-5 text-neutral-400" />}
                            {item.type === 'poster' && (
                              item.image ? (
                                <img src={item.image || item.emailImage} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <ImageIcon className="h-4 w-4 text-neutral-400" />
                              )
                            )}
                            {item.type === 'video' && (
                              <div className="w-full h-full bg-neutral-900 flex flex-col items-center justify-center border border-neutral-800 gap-0.5">
                                <Video className="h-4 w-4 text-amber-400" />
                                <span className="text-[7px] font-bold text-neutral-400 uppercase tracking-tighter">Video</span>
                              </div>
                            )}
                            {item.type === 'text' && <FileText className="h-5 w-5 text-neutral-400" />}

                            {item.version && item.version > 1 && (
                              <span className="absolute top-0.5 left-0.5 px-1 py-0.5 rounded text-[8px] font-extrabold bg-amber-500 text-neutral-950 leading-none shadow-sm z-20">
                                v{item.version}
                              </span>
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="bg-neutral-900 border-neutral-800 text-[10px] font-medium max-w-[200px] break-all">
                          {item.title || item.type} {item.version && item.version > 1 ? `(v${item.version})` : ''}
                        </TooltipContent>
                      </Tooltip>
                      <button 
                        onClick={() => onRemoveSelected?.(item.id)}
                        className="absolute -top-1.5 -right-1.5 bg-neutral-950/90 text-white rounded-full p-0.5 border border-white/20 shadow-lg opacity-0 group-hover/thumb:opacity-100 transition-opacity z-30 cursor-pointer"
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
                          <div className="w-12 h-12 rounded-lg overflow-hidden border border-neutral-800 bg-neutral-900 flex items-center justify-center">
                            {attachmentItem.type === 'image' && attachmentItem.preview ? (
                              <img src={attachmentItem.preview} alt="" className="w-full h-full object-cover" />
                            ) : (
                              attachmentItem.type === 'image' ? <ImageIcon className="h-4 w-4 text-neutral-400" /> : <FileText className="h-5 w-5 text-amber-400" />
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="bg-neutral-900 border-neutral-800 text-[10px] font-medium max-w-[200px] break-all">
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

              <div className="relative group">
                <input 
                  type="file" 
                  multiple 
                  accept="image/*,.pdf" 
                  className="hidden" 
                  ref={fileInputRef} 
                  onChange={handleFileChange} 
                />
                <Textarea 
                  placeholder={
                    isVoiceActive 
                      ? "Type or speak to Agent..." 
                      : "Type a request..."
                  }
                  value={inputMessage}
                  onChange={(changeEvent) => setInputMessage(changeEvent.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={!connected}
                  rows={1}
                  className="pl-12 pr-12 min-h-[44px] max-h-32 py-3 bg-neutral-900/60 border-neutral-800 focus:border-amber-500/50 transition-all rounded-xl text-sm resize-none custom-scrollbar"
                />

                {/* Upload attachments button reserved for future enablement
                <div 
                  className="absolute left-1 bottom-1.5 z-30"
                  onClick={(clickEvent) => {
                    clickEvent.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button 
                        type="button"
                        variant="ghost" 
                        size="icon" 
                        className="h-8 w-8 text-neutral-400 hover:text-amber-400 transition-colors hover:bg-amber-500/10 rounded-full cursor-pointer"
                        disabled={!connected}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="bg-neutral-900 border-neutral-800 text-xs font-medium">
                      Add files (image or pdf)
                    </TooltipContent>
                  </Tooltip>
                </div>
                */}

                {toggleVoiceMode && (
                  <div className="absolute left-1.5 bottom-1.5 z-30">
                    <VoiceModeButton
                      isActive={isVoiceActive}
                      isConnecting={isVoiceConnecting}
                      onClick={toggleVoiceMode}
                      disabled={disableVoice}
                    />
                  </div>
                )}

                <Button 
                  type="button"
                  size="icon" 
                  onClick={handleSubmit}
                  disabled={!connected || !inputMessage.trim()}
                  className={cn(
                    "absolute right-1 bottom-1.5 h-8 w-8 rounded-full transition-all duration-300 z-30 cursor-pointer",
                    inputMessage.trim() ? "bg-amber-500 text-neutral-950 shadow-md scale-100 opacity-100 font-bold" : "bg-neutral-800 text-neutral-500 scale-90 opacity-50"
                  )}
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              </div>

              <div className="text-center mt-2">
                <span className="text-[10px] text-neutral-500">EventMocha Agent can make mistakes.</span>
              </div>
            </>
          </div>
        )}
      </aside>
    </TooltipProvider>
  );
};
