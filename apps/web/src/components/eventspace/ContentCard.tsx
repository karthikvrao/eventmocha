import React, { useState, useRef, useEffect } from 'react';
import { 
  Heart, 
  Copy, 
  Download, 
  Mail, 
  Image as ImageIcon, 
  Video,
  FileText,
  MessageSquarePlus,
  Check,
  Printer,
  Code2,
  Maximize2
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import parse, { attributesToProps, DOMNode, Element as DomElement } from 'html-react-parser';
import DOMPurify from 'dompurify';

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
  version?: number;
  revisionNotes?: string;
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
  version,
  revisionNotes,
  onFavorite,
  onDownload,
  onCopy,
  onSelect,
  onOpenViewer,
}) => {
  const Icon = typeIcons[type] || FileText;
  const isEmail = type === 'email';
  const cardRef = useRef<HTMLDivElement>(null);

  // Copy popover state & feedback
  const [isCopyPopoverOpen, setIsCopyPopoverOpen] = useState(false);
  const [copiedType, setCopiedType] = useState<'html' | 'text' | null>(null);
  const copyPopoverRef = useRef<HTMLDivElement>(null);

  // Close copy popover when clicking outside
  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      if (copyPopoverRef.current && !copyPopoverRef.current.contains(event.target as Node)) {
        setIsCopyPopoverOpen(false);
      }
    };
    if (isCopyPopoverOpen) {
      document.addEventListener('mousedown', handleDocumentClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleDocumentClick);
    };
  }, [isCopyPopoverOpen]);

  // Copy as HTML
  const handleCopyAsHtml = async (event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      const htmlToCopy = htmlContent || (image ? `<img src="${image}" alt="${title}" />` : content) || '';
      await navigator.clipboard.writeText(htmlToCopy);
      setCopiedType('html');
      setTimeout(() => {
        setCopiedType(null);
        setIsCopyPopoverOpen(false);
      }, 1500);
    } catch (err) {
      console.error('Failed to copy HTML:', err);
    }
  };

  // Copy as Plain Text (strips HTML tags cleanly and removes excessive whitespace)
  const handleCopyAsPlainText = async (event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      let plainText = '';
      if (htmlContent) {
        const parsedDoc = new DOMParser().parseFromString(htmlContent, 'text/html');
        const rawText = parsedDoc.body.innerText || parsedDoc.body.textContent || '';
        plainText = rawText
          .split('\n')
          .map(line => line.trim())
          .filter((line, index, arr) => {
            // Keep at most one empty line between paragraphs
            if (line === '') {
              return index > 0 && arr[index - 1] !== '';
            }
            return true;
          })
          .join('\n');
      } else {
        plainText = (content || image || '').trim();
      }
      await navigator.clipboard.writeText(plainText);
      setCopiedType('text');
      setTimeout(() => {
        setCopiedType(null);
        setIsCopyPopoverOpen(false);
      }, 1500);
    } catch (err) {
      console.error('Failed to copy plain text:', err);
    }
  };

  // Print card HTML with exact dark styling and colors
  const handlePrint = (event: React.MouseEvent) => {
    event.stopPropagation();
    const printFrame = document.createElement('iframe');
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';

    const printContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>${title || 'EventMocha Asset'}</title>
          <meta charset="utf-8" />
          <style>
            @page {
              margin: 12mm;
              size: auto;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              color-adjust: exact !important;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
              background-color: #0d0e11 !important;
              color: #f3f4f6 !important;
              margin: 0;
              padding: 24px;
            }
            .print-container {
              background-color: #1a1c20 !important;
              border: 1px solid #2e323b !important;
              border-radius: 20px;
              padding: 32px;
              max-width: 820px;
              margin: 0 auto;
              box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);
            }
            .header-info {
              display: flex;
              align-items: center;
              justify-content: space-between;
              margin-bottom: 24px;
              padding-bottom: 16px;
              border-bottom: 1px solid #2e323b;
            }
            .title-text {
              font-size: 22px;
              font-weight: 800;
              color: #ffffff;
              margin: 0;
            }
            .badge-tag {
              font-size: 11px;
              font-weight: 800;
              background-color: #f59e0b !important;
              color: #000000 !important;
              padding: 4px 10px;
              border-radius: 8px;
            }
            .subject-pill {
              font-size: 13px;
              color: #9ca3af;
              background-color: #111215 !important;
              padding: 10px 16px;
              border-radius: 10px;
              margin-bottom: 24px;
              border: 1px solid #2e323b;
            }
            .body-content {
              line-height: 1.65;
              font-size: 15px;
            }
            img, video {
              max-width: 100%;
              height: auto;
              border-radius: 14px;
              margin: 20px 0;
              display: block;
            }
            h1, h2, h3, h4 {
              color: #ffffff;
            }
            p {
              margin: 12px 0;
            }
          </style>
        </head>
        <body>
          <div class="print-container">
            <div class="header-info">
              <h1 class="title-text">${title || 'EventMocha Asset'}</h1>
              ${version ? `<span class="badge-tag">v${version}</span>` : ''}
            </div>
            ${subject ? `<div class="subject-pill"><strong>Subject:</strong> ${subject}</div>` : ''}
            <div class="body-content">
              ${htmlContent || `<p>${content || ''}</p>`}
              ${image && !htmlContent?.includes(image) ? `<img src="${image}" alt="${title}" />` : ''}
            </div>
          </div>
        </body>
      </html>
    `;

    printFrame.srcdoc = printContent;
    printFrame.onload = () => {
      setTimeout(() => {
        try {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
        } catch (err) {
          console.error("Failed to trigger print:", err);
        } finally {
          setTimeout(() => {
            if (document.body.contains(printFrame)) {
              document.body.removeChild(printFrame);
            }
          }, 1000);
        }
      }, 250);
    };

    document.body.appendChild(printFrame);
  };

  // Custom parser replacing <img> and <video> tags with interactive click handlers and controls
  const renderParsedHtml = (rawHtml: string) => {
    const sanitizedHtml = DOMPurify.sanitize(rawHtml, {
      ALLOWED_TAGS: [
        'div', 'p', 'h1', 'h2', 'h3', 'h4', 'span', 'a', 'img', 'video', 'source',
        'table', 'tr', 'td', 'th', 'thead', 'tbody', 'br', 'hr',
        'strong', 'em', 'ul', 'ol', 'li', 'article', 'section', 'button'
      ],
      ALLOWED_ATTR: [
        'style', 'src', 'alt', 'href', 'target', 'rel', 'controls', 'playsinline',
        'loop', 'muted', 'poster', 'type', 'preload', 'width', 'height',
        'data-content-type', 'data-subject', 'data-platform'
      ],
    });

    return parse(sanitizedHtml, {
      replace: (domNode: DOMNode) => {
        if (domNode instanceof DomElement) {
          // Wrap images with interactive click handlers for MediaViewerModal
          if (domNode.name === 'img') {
            const parsedProps = attributesToProps(domNode.attribs);
            const { className, onClick, ...restProps } = parsedProps;
            return (
              <div className="relative group/media my-3 inline-block w-full overflow-hidden rounded-xl">
                <img
                  alt={title}
                  {...restProps}
                  className={cn(className as string, "w-full h-auto rounded-xl cursor-pointer transition-transform duration-300 hover:scale-[1.01] shadow-md")}
                  onClick={(clickEvent) => {
                    clickEvent.stopPropagation();
                    onOpenViewer?.();
                  }}
                />
                <button
                  type="button"
                  onClick={(clickEvent) => {
                    clickEvent.stopPropagation();
                    onOpenViewer?.();
                  }}
                  className="absolute top-3 left-3 p-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white backdrop-blur-md opacity-0 group-hover/media:opacity-100 transition-opacity cursor-pointer shadow-md z-10"
                  title="Open Fullscreen Viewer"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
              </div>
            );
          }

          // Ensure video tags have controls and preload
          if (domNode.name === 'video') {
            const parsedProps = attributesToProps(domNode.attribs);
            const { className, controls, preload, playsInline, ...restProps } = parsedProps;
            return (
              <div className="relative group/media my-3 w-full overflow-hidden rounded-xl">
                <video
                  controls
                  preload="metadata"
                  playsInline
                  {...restProps}
                  className={cn(className as string, "w-full h-auto rounded-xl shadow-lg bg-black")}
                />
                <button
                  type="button"
                  onClick={(clickEvent) => {
                    clickEvent.stopPropagation();
                    onOpenViewer?.();
                  }}
                  className="absolute top-3 left-3 p-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white backdrop-blur-md opacity-0 group-hover/media:opacity-100 transition-opacity cursor-pointer shadow-md z-10"
                  title="Open Theater Viewer"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
              </div>
            );
          }
        }
        return undefined;
      }
    });
  };

  return (
    <div 
      ref={cardRef}
      className={cn(
        "flex flex-col gap-4 group/container w-full"
      )}
    >
      {/* Title & Icon outside and above */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-3">
          <div className={cn(
            "p-1.5 rounded-lg transition-colors",
            isSelected 
              ? "bg-amber-500 text-neutral-950" 
              : "bg-white/5 text-muted-foreground group-hover/container:text-white group-hover/container:bg-white/10"
          )}>
            <Icon className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-sm tracking-tight text-white/80 group-hover/container:text-white transition-colors">{title}</h3>
            {version !== undefined && version !== null && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                v{version}
              </span>
            )}
          </div>
        </div>

        {revisionNotes && (
          <span className="text-[11px] text-neutral-400 italic truncate max-w-[280px]" title={revisionNotes}>
            "{revisionNotes}"
          </span>
        )}
      </div>

      <div 
        id={`content-card-${id}`}
        className={cn(
          "group relative bg-[#1a1c20] border rounded-2xl overflow-hidden transition-all duration-300 shadow-xl flex flex-col w-full",
          isActive 
            ? "border-amber-500 ring-2 ring-amber-500/20 animate-pulse-border scale-[1.005]" 
            : isSelected 
              ? "border-emerald-500/80 bg-emerald-500/5 ring-4 ring-emerald-500/10 shadow-[0_0_20px_rgba(16,185,129,0.1)]"
              : "border-border/40 hover:border-amber-500/40 hover:shadow-amber-500/5"
        )}
      >
        <style>{`
          @keyframes pulse-border {
            0%, 100% { border-color: rgba(245, 158, 11, 0.5); }
            50% { border-color: rgba(245, 158, 11, 1); }
          }
          .animate-pulse-border {
            animation: pulse-border 0.8s ease-in-out infinite;
          }
        `}</style>

        {/* Header for Email */}
        {isEmail && (
          <div className="flex items-center gap-4 px-4 py-3 bg-accent/5 border-b border-border/20">
            <div className="flex gap-1.5 shrink-0">
              <div className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]/80" />
              <div className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]/80" />
              <div className="w-2.5 h-2.5 rounded-full bg-[#27c93f]/80" />
            </div>
            <div className="flex-1 bg-black/40 rounded-md px-3 py-1 text-[11px] text-muted-foreground line-clamp-1 border border-white/5">
              Subject: {subject}
            </div>
          </div>
        )}

        {/* Main Content / Media */}
        <div className="relative flex-1 w-full">
          {htmlContent ? (
            <div className="p-6 md:p-8 space-y-6 w-full">
              <div className="text-sm md:text-base leading-relaxed text-neutral-200 w-full">
                {renderParsedHtml(htmlContent)}
              </div>
            </div>
          ) : content ? (
            <div className="p-6 md:p-8 space-y-4 w-full">
              <p className="text-sm md:text-base text-muted-foreground leading-relaxed whitespace-pre-wrap">
                {content}
              </p>
            </div>
          ) : (
            <div 
              className="cursor-pointer w-full"
              onClick={onOpenViewer}
            >
              {image ? (
                <div className="w-full h-full overflow-hidden">
                  {type === 'video' ? (
                    <video
                      src={image}
                      controls
                      preload="metadata"
                      playsInline
                      className="w-full h-auto min-h-full object-cover transition-transform duration-700 group-hover:scale-[1.01]"
                    />
                  ) : (
                    <img 
                      src={image} 
                      alt={title} 
                      className="w-full h-auto min-h-full object-cover transition-transform duration-700 group-hover:scale-[1.01]"
                    />
                  )}
                </div>
              ) : (
                <div className="aspect-video w-full flex items-center justify-center bg-gradient-to-br from-amber-500/5 to-accent/20">
                  <Icon className="h-12 w-12 text-muted-foreground/20" />
                </div>
              )}
            </div>
          )}

          {/* Action Toolbar on Hover */}
          <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col gap-2 z-20">
            <TooltipProvider>
              {/* Select for Revision / Chat */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="secondary" 
                    size="icon" 
                    className={cn(
                      "h-10 w-10 rounded-xl border-white/10 text-white backdrop-blur-md shadow-lg transition-all active:scale-95 cursor-pointer",
                      isSelected ? "bg-amber-500 text-neutral-950 border-amber-500" : "bg-white/10 hover:bg-white/20"
                    )}
                    onClick={(event) => { event.stopPropagation(); onSelect?.(); }}
                  >
                    {isSelected ? <Check className="h-5 w-5" /> : <MessageSquarePlus className="h-5 w-5" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="left">Add to Chat</TooltipContent>
              </Tooltip>

              {/* Favorite Button */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="secondary" 
                    size="icon" 
                    className={cn(
                      "h-10 w-10 rounded-xl border-white/10 text-white backdrop-blur-md shadow-lg transition-all active:scale-95 cursor-pointer",
                      isFavorite ? "bg-amber-500 text-neutral-950 border-amber-500" : "bg-white/10 hover:bg-white/20"
                    )}
                    onClick={(event) => { event.stopPropagation(); onFavorite(); }}
                  >
                    <Heart className={cn("h-5 w-5", isFavorite && "fill-current")} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="left">Favorite</TooltipContent>
              </Tooltip>

              {/* Copy Popover Button */}
              <div className="relative" ref={copyPopoverRef}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button 
                      variant="secondary" 
                      size="icon" 
                      className={cn(
                        "h-10 w-10 rounded-xl border-white/10 text-white backdrop-blur-md shadow-lg transition-all active:scale-95 cursor-pointer",
                        isCopyPopoverOpen ? "bg-amber-500 text-neutral-950 border-amber-500" : "bg-white/10 hover:bg-white/20"
                      )}
                      onClick={(event) => {
                        event.stopPropagation();
                        setIsCopyPopoverOpen(!isCopyPopoverOpen);
                      }}
                    >
                      {copiedType ? <Check className="h-5 w-5 text-emerald-400" /> : <Copy className="h-5 w-5" />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="left">Copy</TooltipContent>
                </Tooltip>

                {/* Floating Popover Options */}
                {isCopyPopoverOpen && (
                  <div className="absolute right-12 top-0 bg-neutral-900/95 border border-neutral-700/80 rounded-xl shadow-2xl p-1.5 flex flex-col gap-1 min-w-[180px] backdrop-blur-xl z-50 animate-in fade-in zoom-in-95 duration-150">
                    <button
                      type="button"
                      onClick={handleCopyAsHtml}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-200 hover:text-white hover:bg-neutral-800 rounded-lg transition-colors text-left cursor-pointer"
                    >
                      <Code2 className="h-4 w-4 text-amber-400 shrink-0" />
                      <div className="flex flex-col">
                        <span>Copy as HTML</span>
                        <span className="text-[10px] text-neutral-400">Formatted with styles</span>
                      </div>
                      {copiedType === 'html' && <Check className="h-3.5 w-3.5 text-emerald-400 ml-auto" />}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyAsPlainText}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-200 hover:text-white hover:bg-neutral-800 rounded-lg transition-colors text-left cursor-pointer"
                    >
                      <FileText className="h-4 w-4 text-blue-400 shrink-0" />
                      <div className="flex flex-col">
                        <span>Copy as Plain Text</span>
                        <span className="text-[10px] text-neutral-400">Clean text without tags</span>
                      </div>
                      {copiedType === 'text' && <Check className="h-3.5 w-3.5 text-emerald-400 ml-auto" />}
                    </button>
                  </div>
                )}
              </div>

              {/* Print Button */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="secondary" 
                    size="icon" 
                    className="h-10 w-10 rounded-xl bg-white/10 hover:bg-white/20 border-white/10 text-white backdrop-blur-md shadow-lg transition-all active:scale-95 cursor-pointer"
                    onClick={handlePrint}
                  >
                    <Printer className="h-5 w-5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="left">Print Card</TooltipContent>
              </Tooltip>

              {/* Download Button */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="secondary" 
                    size="icon" 
                    className="h-10 w-10 rounded-xl bg-white/10 hover:bg-white/20 border-white/10 text-white backdrop-blur-md shadow-lg transition-all active:scale-95 cursor-pointer"
                    onClick={(event) => { event.stopPropagation(); onDownload?.(); }}
                  >
                    <Download className="h-5 w-5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="left">Download</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>

          {/* Hover Tint Overlay */}
          <div className="absolute inset-0 bg-amber-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
        </div>
      </div>
    </div>
  );
};

