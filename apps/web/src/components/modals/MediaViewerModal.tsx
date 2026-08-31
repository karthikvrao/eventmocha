import React, { useEffect, useCallback, useRef } from 'react';
import { 
  X, 
  ChevronLeft, 
  ChevronRight, 
  Download, 
  Heart, 
  MessageSquarePlus, 
  Copy,
  Check,
  Video
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";

export interface MediaItem {
  id: string;
  title: string;
  type: 'poster' | 'video' | 'image';
  image: string;
  timestamp: string;
  variant?: string;
  resolution?: string;
  isFavorite?: boolean;
  isSelected?: boolean;
  version?: number;
  root_asset_id?: string;
  revision_notes?: string;
  versions?: MediaItem[];
}

interface MediaViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: MediaItem[];
  currentIndex: number;
  onIndexChange: (index: number) => void;
  onSelectVersion?: (versionItem: MediaItem) => void;
  onFavorite?: (id: string) => void;
  onSelect?: (id: string) => void;
  onCopy?: (id: string) => void;
  onDownload?: (id: string) => void;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({
  isOpen,
  onClose,
  items,
  currentIndex,
  onIndexChange,
  onSelectVersion,
  onFavorite,
  onSelect,
  onCopy,
  onDownload,
}) => {
  const activeItem = items[currentIndex];
  const [selectedVersionOverride, setSelectedVersionOverride] = React.useState<MediaItem | null>(null);
  const filmstripRef = useRef<HTMLDivElement>(null);

  // Reset selected version override when switching between distinct items
  useEffect(() => {
    setSelectedVersionOverride(null);
  }, [currentIndex]);

  const displayItem = (selectedVersionOverride && (selectedVersionOverride.root_asset_id || selectedVersionOverride.id) === (activeItem?.root_asset_id || activeItem?.id))
    ? selectedVersionOverride
    : activeItem;

  // Derive all available versions from activeItem or displayItem so pills never disappear on version switch
  const availableVersions = (activeItem?.versions && activeItem.versions.length > 0)
    ? activeItem.versions
    : (displayItem?.versions || []);

  useEffect(() => {
    if (isOpen && filmstripRef.current) {
      const activeBtn = filmstripRef.current.children[currentIndex] as HTMLElement;
      if (activeBtn) {
        activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }, [currentIndex, isOpen]);

  const handlePrevious = useCallback(() => {
    if (items.length === 0) return;
    onIndexChange((currentIndex - 1 + items.length) % items.length);
  }, [currentIndex, items.length, onIndexChange]);

  const handleNext = useCallback(() => {
    if (items.length === 0) return;
    onIndexChange((currentIndex + 1) % items.length);
  }, [currentIndex, items.length, onIndexChange]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') handlePrevious();
      if (e.key === 'ArrowRight') handleNext();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, handlePrevious, handleNext]);

  if (!isOpen || !displayItem) return null;

  return (
    <TooltipProvider delay={0}>
      <div className="fixed inset-0 z-[100] flex flex-col bg-neutral-950/95 backdrop-blur-xl animate-in fade-in duration-300 overflow-hidden text-neutral-100">
        {/* Top Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-800/80 bg-neutral-950/40">
          <div className="flex flex-col">
            <div className="flex items-center gap-3">
              <h2 className="text-neutral-100 font-bold text-lg leading-tight">{displayItem.title}</h2>
              {(displayItem.version !== undefined || availableVersions.length > 1) && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  v{displayItem.version || 1}
                </span>
              )}
              {/* Interactive Version Selector Pills (always visible if more than 1 version) */}
              {availableVersions.length > 1 && (
                <div className="flex items-center gap-1 ml-2 px-2 py-0.5 bg-neutral-900 border border-neutral-800 rounded-lg">
                  <span className="text-[10px] text-neutral-400 font-medium mr-1 uppercase tracking-wider">Ver:</span>
                  {availableVersions.map((verItem) => (
                    <button
                      key={verItem.id}
                      onClick={() => {
                        setSelectedVersionOverride(verItem);
                        onSelectVersion?.(verItem);
                      }}
                      className={cn(
                        "px-2 py-0.5 rounded text-xs font-semibold transition-all cursor-pointer",
                        verItem.id === displayItem.id
                          ? "bg-amber-500 text-neutral-950 shadow-sm"
                          : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800"
                      )}
                    >
                      v{verItem.version || 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-neutral-400 mt-1">
              <span className="capitalize">{displayItem.type}</span>
              {(displayItem.variant || displayItem.resolution) && (
                <>
                  <span className="w-1 h-1 rounded-full bg-neutral-700" />
                  <span>
                    {displayItem.variant && `Variant ${displayItem.variant}`}
                    {displayItem.variant && displayItem.resolution && ' • '}
                    {displayItem.resolution && `${displayItem.resolution} px`}
                  </span>
                </>
              )}
              <span className="w-1 h-1 rounded-full bg-neutral-700" />
              <span>{displayItem.timestamp}</span>
              {displayItem.revision_notes && (
                <>
                  <span className="w-1 h-1 rounded-full bg-neutral-700" />
                  <span className="text-amber-400/90 italic truncate max-w-[280px]" title={displayItem.revision_notes}>
                    "{displayItem.revision_notes}"
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className={cn(
                    "h-10 w-10 text-neutral-300 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer",
                    displayItem.isSelected && "text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20"
                  )}
                  onClick={() => onSelect?.(displayItem.id)}
                >
                  {displayItem.isSelected ? <Check className="h-5 w-5" /> : <MessageSquarePlus className="h-5 w-5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Add to Chat</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="h-10 w-10 text-neutral-300 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer"
                  onClick={() => onCopy?.(displayItem.id)}
                >
                  <Copy className="h-5 w-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Copy to clipboard</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className={cn(
                    "h-10 w-10 text-neutral-300 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer",
                    displayItem.isFavorite && "text-amber-400 fill-amber-400"
                  )}
                  onClick={() => onFavorite?.(displayItem.id)}
                >
                  <Heart className={cn("h-5 w-5", displayItem.isFavorite && "fill-current text-amber-400")} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Favorite</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="h-10 w-10 text-neutral-300 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer"
                  onClick={() => onDownload?.(displayItem.id)}
                >
                  <Download className="h-5 w-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Download</TooltipContent>
            </Tooltip>

            <div className="w-[1px] h-6 bg-neutral-800 mx-1" />

            <Button 
              variant="ghost" 
              size="icon" 
              className="h-10 w-10 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer"
              onClick={onClose}
            >
              <X className="h-6 w-6" />
            </Button>
          </div>
        </div>

        {/* Center Content */}
        <div className="flex-1 relative flex items-center justify-center p-4 min-h-0 overflow-hidden">
          {/* Previous Button - fixed vertically in the viewport so it never jumps */}
          <Button
            variant="ghost"
            size="icon"
            className="fixed left-6 top-1/2 -translate-y-1/2 z-40 h-12 w-12 rounded-full bg-neutral-900/90 hover:bg-neutral-800 text-neutral-100 backdrop-blur-md transition-all active:scale-95 border border-neutral-700 shadow-2xl cursor-pointer"
            onClick={(event) => {
              event.stopPropagation();
              handlePrevious();
            }}
          >
            <ChevronLeft className="h-8 w-8" />
          </Button>

          <div className="relative w-full h-full flex items-center justify-center">
            {displayItem.type === 'video' ? (
              <video 
                src={displayItem.image} 
                controls 
                autoPlay
                className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl border border-neutral-800"
              />
            ) : (
              <img 
                src={displayItem.image} 
                alt={displayItem.title} 
                className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl border border-neutral-800"
              />
            )}
          </div>

          {/* Next Button - fixed vertically in the viewport so it never jumps */}
          <Button
            variant="ghost"
            size="icon"
            className="fixed right-6 top-1/2 -translate-y-1/2 z-40 h-12 w-12 rounded-full bg-neutral-900/90 hover:bg-neutral-800 text-neutral-100 backdrop-blur-md transition-all active:scale-95 border border-neutral-700 shadow-2xl cursor-pointer"
            onClick={(event) => {
              event.stopPropagation();
              handleNext();
            }}
          >
            <ChevronRight className="h-8 w-8" />
          </Button>
        </div>

        {/* Filmstrip */}
        <div className="h-24 bg-neutral-950/80 border-t border-neutral-800/80 flex items-center justify-center px-4 overflow-hidden">
          <div 
            ref={filmstripRef}
            className="flex gap-2 overflow-x-auto py-2 max-w-full"
          >
            {items.map((item, index) => (
              <button
                key={item.id}
                onClick={() => onIndexChange(index)}
                className={cn(
                  "relative w-16 h-12 rounded-xl overflow-hidden border-2 transition-all shrink-0 hover:scale-105 active:scale-95 cursor-pointer",
                  currentIndex === index 
                    ? "border-amber-500 ring-2 ring-amber-500/20 scale-110 z-10" 
                    : "border-transparent opacity-50 hover:opacity-100"
                )}
              >
                {item.type === 'video' ? (
                  <div className="w-full h-full bg-neutral-900 flex flex-col items-center justify-center border border-neutral-800 gap-0.5">
                    <Video className="h-4 w-4 text-amber-400" />
                    <span className="text-[7px] font-bold text-neutral-400 uppercase tracking-tighter">Video</span>
                  </div>
                ) : (
                  <img 
                    src={item.image} 
                    alt="" 
                    className="w-full h-full object-cover"
                  />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
};
