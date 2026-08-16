import React from 'react';
import { 
  Heart, 
  Copy, 
  Download, 
  Mail, 
  Image as ImageIcon, 
  Video,
  FileText,
  MessageSquarePlus,
  Check
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";

interface ContentCardProps {
  id: string;
  title: string;
  type: 'email' | 'poster' | 'video' | 'text';
  image?: string;
  subject?: string;
  content?: string;
  htmlContent?: string;
  isFavorite: boolean;
  isActive?: boolean;
  isSelected?: boolean;
  onFavorite: () => void;
  onDownload?: () => void;
  onCopy?: () => void;
  onSelect?: () => void;
  onOpenViewer?: () => void;
}

const typeIcons = {
  email: Mail,
  poster: ImageIcon,
  video: Video,
  text: FileText,
};

export const ContentCard: React.FC<ContentCardProps> = ({
  id,
  title,
  type,
  image,
  subject,
  content,
  htmlContent,
  isFavorite,
  isActive,
  isSelected,
  onFavorite,
  onDownload,
  onCopy,
  onSelect,
  onOpenViewer,
}) => {
  const Icon = typeIcons[type] || FileText;
  const isEmail = type === 'email';

  return (
    <div 
      className={cn(
        "flex flex-col gap-3 group/container",
        isEmail ? "col-span-full" : ""
      )}
    >
      {/* Title & Icon */}
      <div className="flex items-center gap-2.5 px-1">
        <div className={cn(
          "p-1.5 rounded-lg transition-colors",
          isSelected ? "bg-amber-500 text-neutral-950" : "bg-neutral-900 text-neutral-400 group-hover/container:text-neutral-200"
        )}>
          <Icon className="h-3.5 w-3.5" />
        </div>
        <h3 className="font-bold text-xs tracking-tight text-neutral-300 group-hover/container:text-neutral-100 transition-colors">{title}</h3>
      </div>

      <div 
        id={`content-card-${id}`}
        className={cn(
          "group relative bg-neutral-900/50 border rounded-2xl overflow-hidden transition-all duration-300 shadow-xl flex flex-col",
          isActive 
            ? "border-amber-500 ring-2 ring-amber-500/20 scale-[1.01]" 
            : isSelected 
              ? "border-emerald-500/80 bg-emerald-500/5 ring-2 ring-emerald-500/20"
              : "border-neutral-800 hover:border-amber-500/40 hover:shadow-amber-500/5"
        )}
      >
        {/* Media / Content Body */}
        {image ? (
          <div 
            className="relative aspect-video sm:aspect-square md:aspect-video w-full overflow-hidden bg-neutral-950 cursor-pointer"
            onClick={onOpenViewer}
          >
            {type === 'video' ? (
              <video 
                src={image} 
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                muted
                loop
                playsInline
                onMouseOver={(e) => (e.target as HTMLVideoElement).play()}
                onMouseOut={(e) => (e.target as HTMLVideoElement).pause()}
              />
            ) : (
              <img 
                src={image} 
                alt={title} 
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-neutral-950/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        ) : htmlContent ? (
          <div 
            className="p-6 overflow-y-auto max-h-96 text-xs text-neutral-300 leading-relaxed font-sans"
            dangerouslySetInnerHTML={{ __html: htmlContent }}
          />
        ) : (
          <div className="p-6 text-xs text-neutral-300 leading-relaxed font-sans whitespace-pre-wrap">
            {subject && <div className="font-bold text-neutral-100 mb-2">{subject}</div>}
            {content || "No content preview available."}
          </div>
        )}

        {/* Action Toolbar */}
        <div className="p-3 bg-neutral-950/60 border-t border-neutral-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="icon" 
                    className="h-8 w-8 text-neutral-400 hover:text-amber-400 hover:bg-neutral-800 rounded-lg"
                    onClick={onFavorite}
                  >
                    <Heart className={cn("h-4 w-4", isFavorite && "fill-amber-400 text-amber-400")} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Favorite</TooltipContent>
              </Tooltip>

              {onCopy && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-8 w-8 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 rounded-lg"
                      onClick={onCopy}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">Copy</TooltipContent>
                </Tooltip>
              )}

              {onDownload && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-8 w-8 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 rounded-lg"
                      onClick={onDownload}
                    >
                      <Download className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">Download</TooltipContent>
                </Tooltip>
              )}
            </TooltipProvider>
          </div>

          {onSelect && (
            <Button
              variant="outline"
              size="sm"
              className={cn(
                "h-8 px-3 rounded-lg text-xs font-semibold gap-1.5 transition-all",
                isSelected 
                  ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/20" 
                  : "border-neutral-800 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800"
              )}
              onClick={onSelect}
            >
              {isSelected ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Selected</span>
                </>
              ) : (
                <>
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  <span>Add to Chat</span>
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
