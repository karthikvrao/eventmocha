import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router';
import { getAuth } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { cn, formatTime } from '../lib/utils';
import { Navbar } from '../components/Navbar';
import { CreateEventModal } from '../components/modals/CreateEventModal';
import { FilterBar } from '../components/eventspace/FilterBar';
import { LeftSidebar } from '../components/eventspace/LeftSidebar';
import { AiAssistantPanel } from '../components/eventspace/AiAssistantPanel';
import { ContentCard } from '../components/eventspace/ContentCard';
import { ChatMessage } from '../components/eventspace/ChatMessage';
import { MediaViewerModal } from '../components/modals/MediaViewerModal';
import type { MediaItem } from '../components/modals/MediaViewerModal';
import { useEvent, useCreateEvent } from '../hooks/useEvents';
import { useEventSession } from '../hooks/useEventSession';
import { WorkspaceConnectionBanner } from '../components/WorkspaceConnectionBanner';

export default function EventSpacePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  // UI State
  const [leftSidebarWidth, setLeftSidebarWidth] = useState(256);
  const [rightSidebarWidth, setRightSidebarWidth] = useState(320);
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(false);
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState('all');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [selectedContentIds, setSelectedContentIds] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  
  // Media Viewer State
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [activeViewerIndex, setActiveViewerIndex] = useState(0);

  // Resize Drag State
  const isDraggingLeft = useRef(false);
  const isDraggingRight = useRef(false);
  const [isResizing, setIsResizing] = useState(false);

  // Live Event Session Hook (Voice + Text WebSocket)
  const {
    messages,
    contentCards,
    isChatConnected,
    isAgentThinking,
    handleSendMessage,
    handleRetryAction,
    sessionInfo,
    isLoading: isSessionLoading,
    isVoiceActive,
    isVoiceConnecting,
    audioTranscript,
    toggleVoiceMode,
    micAnalyser,
    playbackAnalyser,
    isMuted,
    toggleMute,
  } = useEventSession(id || '');

  // Event Details Query
  const { data: eventDetails } = useEvent(id || '');
  const createEventMutation = useCreateEvent();

  const activeEventName = eventDetails?.name || 'Loading...';

  // Auth Guard
  useEffect(() => {
    const firebaseAuth = getAuth();
    const unsubscribe = firebaseAuth.onAuthStateChanged((currentUser) => {
      if (!currentUser) {
        navigate('/login');
      }
    });

    return () => unsubscribe();
  }, [navigate]);

  // Handle chat submission (text + optional file attachments + staged asset IDs)
  const handleChatSubmit = (messageText: string, attachedFiles?: File[]) => {
    handleSendMessage(messageText, attachedFiles, selectedContentIds);
    if (selectedContentIds.length > 0) {
      setSelectedContentIds([]);
    }
  };

  // Filter content based on category
  const filteredContent = contentCards.filter(cardItem => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'favorites') return !!favorites[cardItem.id];
    
    const uiTypeMap: Record<string, string[]> = {
      'poster': ['poster', 'social_post'],
      'email': ['email'],
      'video': ['video'],
      'text': ['text']
    };
    
    // activeFilter might be "posters", so slice(-1)
    const baseFilter = activeFilter.endsWith('s') ? activeFilter.slice(0, -1) : activeFilter;
    const allowedTypes = uiTypeMap[baseFilter] || [baseFilter];
    
    return allowedTypes.includes(cardItem.content_category);
  });

  // Auto-scroll main content when new assets arrive
  const mainContentRef = useRef<HTMLDivElement>(null);
  const isMainScrolledToBottom = useRef(true);
  const isInitialLoad = useRef(true);

  // Reset scroll to bottom whenever we change events
  useEffect(() => {
    isMainScrolledToBottom.current = true;
    isInitialLoad.current = true;
  }, [id]);

  useEffect(() => {
    const container = mainContentRef.current;
    if (!container) return;
    const inner = container.firstElementChild;
    if (!inner) return;

    const handleScroll = () => {
      isMainScrolledToBottom.current = container.scrollHeight - container.scrollTop <= container.clientHeight + 200;
    };

    container.addEventListener('scroll', handleScroll, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      if (isMainScrolledToBottom.current) {
        if (isInitialLoad.current && container.scrollHeight > 0) {
          container.scrollTop = container.scrollHeight;
          isInitialLoad.current = false;
        } else {
          container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
        }
      }
    });

    resizeObserver.observe(inner);
    resizeObserver.observe(container);

    // Initial check
    if (isMainScrolledToBottom.current) {
      container.scrollTop = container.scrollHeight;
    }

    return () => {
      container.removeEventListener('scroll', handleScroll);
      resizeObserver.disconnect();
    };
  }, [contentCards.length, filteredContent.length, id, isSessionLoading]);  // Re-trigger scroll when items, filters, events, or loading state changes

  const handleCreateEvent = async (eventData: { name: string; description?: string; type?: string }) => {
    try {
      const createdResult = await createEventMutation.mutateAsync({
        name: eventData.name,
        description: eventData.description,
        event_type: eventData.type,
      });
      setIsModalOpen(false);
      navigate(`/events/${createdResult.event_id}`);
    } catch (createError) {
      console.error('Failed to create event:', createError);
    }
  };

  // Group media items by lineage (root_asset_id or id) for deduplicated carousel viewing in the modal
  const mediaItems: MediaItem[] = useMemo(() => {
    const visualCards = contentCards.filter(
      cardItem => cardItem.asset_type === 'video' || cardItem.asset_type === 'image'
    );

    // Group cards by root_asset_id (or id if root_asset_id is not set)
    const lineageMap = new Map<string, typeof visualCards>();
    visualCards.forEach((cardItem) => {
      const rootKey = cardItem.root_asset_id || cardItem.id;
      if (!lineageMap.has(rootKey)) {
        lineageMap.set(rootKey, []);
      }
      lineageMap.get(rootKey)!.push(cardItem);
    });

    const distinctMediaItems: MediaItem[] = [];

    lineageMap.forEach((chainCards, rootKey) => {
      // Sort versions ascending
      const sortedVersions = chainCards
        .slice()
        .sort((a, b) => (a.version || 1) - (b.version || 1));

      // Use latest version as the active display item
      const latestCard = sortedVersions[sortedVersions.length - 1];

      const versionItems = sortedVersions.map((verCard) => ({
        id: verCard.id,
        title: verCard.title || 'Media Asset',
        type: (verCard.asset_type === 'video' ? 'video' : 'image') as 'poster' | 'video' | 'image',
        image: verCard.public_url,
        timestamp: formatTime(verCard.created_at),
        isFavorite: !!favorites[verCard.id],
        isSelected: selectedContentIds.includes(verCard.id),
        version: verCard.version || 1,
        root_asset_id: rootKey,
        revision_notes: verCard.revision_notes,
      }));

      distinctMediaItems.push({
        id: latestCard.id,
        title: latestCard.title || 'Media Asset',
        type: (latestCard.asset_type === 'video' ? 'video' : 'image') as 'poster' | 'video' | 'image',
        image: latestCard.public_url,
        timestamp: formatTime(latestCard.created_at),
        isFavorite: !!favorites[latestCard.id],
        isSelected: selectedContentIds.includes(latestCard.id),
        version: latestCard.version || 1,
        root_asset_id: rootKey,
        revision_notes: latestCard.revision_notes,
        versions: versionItems,
      });
    });

    return distinctMediaItems;
  }, [contentCards, favorites, selectedContentIds]);

  const openMediaViewer = (itemId: string) => {
    const itemIndex = mediaItems.findIndex(
      cardItem => cardItem.id === itemId || cardItem.root_asset_id === itemId || (cardItem.versions && cardItem.versions.some(ver => ver.id === itemId))
    );
    if (itemIndex !== -1) {
      setActiveViewerIndex(itemIndex);
      setIsViewerOpen(true);
    }
  };

  const toggleSelect = useCallback((contentId: string) => {
    setSelectedContentIds(previousIds => 
      previousIds.includes(contentId) 
        ? previousIds.filter(id => id !== contentId) 
        : [...previousIds, contentId]
    );
  }, []);

  // Note: Server-side API needs to be integrated for persisting favorites
  const toggleFavorite = (contentId: string) => {
    setFavorites(previousFavorites => ({
      ...previousFavorites,
      [contentId]: !previousFavorites[contentId]
    }));
  };

  const handleCopy = async (card: typeof contentCards[0]) => {
    // If it's an image and has a public URL, copy as image blob to clipboard
    if (card.asset_type === 'image' && card.public_url) {
      try {
        const response = await fetch(card.public_url);
        const imageBlob = await response.blob();
        const imageElement = new Image();
        imageElement.crossOrigin = 'anonymous';
        imageElement.src = URL.createObjectURL(imageBlob);
        await new Promise((resolve, reject) => {
          imageElement.onload = resolve;
          imageElement.onerror = reject;
        });
        const canvas = document.createElement('canvas');
        canvas.width = imageElement.naturalWidth;
        canvas.height = imageElement.naturalHeight;
        const canvasContext = canvas.getContext('2d');
        if (canvasContext) {
          canvasContext.drawImage(imageElement, 0, 0);
          canvas.toBlob(async (pngBlob) => {
            if (pngBlob) {
              await navigator.clipboard.write([
                new ClipboardItem({ 'image/png': pngBlob }),
              ]);
            }
          }, 'image/png');
          return;
        }
      } catch (copyError) {
        console.warn('Image clipboard write failed, falling back to text copy:', copyError);
      }
    }
    const textToCopy = card.html_content || card.public_url || '';
    if (textToCopy) {
      await navigator.clipboard.writeText(textToCopy);
    }
  };

  const handleDownload = async (card: typeof contentCards[0]) => {
    if (!card.public_url) return;
    try {
      const response = await fetch(card.public_url);
      const fileBlob = await response.blob();
      const blobUrl = URL.createObjectURL(fileBlob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      const fileExtension = card.asset_type === 'video' ? 'mp4' : 'jpg';
      anchor.download = `${card.title || 'asset'}.${fileExtension}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(blobUrl);
    } catch (downloadError) {
      console.error('Failed to trigger direct download, falling back to window open:', downloadError);
      window.open(card.public_url, '_blank');
    }
  };

  const handleMediaClick = (contentId: string) => {
    setHighlightedId(contentId);
    const targetElement = document.getElementById(`content-card-${contentId}`);
    if (targetElement) {
      targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => setHighlightedId(null), 3000);
  };

  // Group content by timestamp (using minute-level ISO bucket for grouping, display time for header)
  const groupedContent = filteredContent.reduce<Record<string, typeof contentCards>>((accumulator, item) => {
    const minuteIso = new Date(item.created_at).toISOString().slice(0, 16);
    const displayTime = formatTime(item.created_at);
    // Sortable key: ISO minute | DisplayTime
    const groupKey = `${minuteIso}|${displayTime}`;
    
    if (!accumulator[groupKey]) accumulator[groupKey] = [];
    accumulator[groupKey].push(item);
    return accumulator;
  }, {});

  // Sidebar drag-to-resize handlers
  useEffect(() => {
    const handleMouseMove = (mouseMoveEvent: MouseEvent) => {
      if (isDraggingLeft.current) {
        const newWidth = mouseMoveEvent.clientX;
        if (newWidth < 100) {
          setLeftSidebarCollapsed(true);
          setLeftSidebarWidth(64);
        } else {
          setLeftSidebarCollapsed(false);
          setLeftSidebarWidth(Math.min(Math.max(newWidth, 180), 400));
        }
      }
      if (isDraggingRight.current) {
        const newWidth = window.innerWidth - mouseMoveEvent.clientX;
        if (newWidth < 100) {
          setRightSidebarCollapsed(true);
          setRightSidebarWidth(64);
        } else {
          setRightSidebarCollapsed(false);
          setRightSidebarWidth(Math.min(Math.max(newWidth, 240), 600));
        }
      }
    };

    const handleMouseUp = () => {
      if (isDraggingLeft.current || isDraggingRight.current) {
        isDraggingLeft.current = false;
        isDraggingRight.current = false;
        setIsResizing(false);
        document.body.style.cursor = 'default';
        document.body.style.userSelect = 'auto';
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const onMouseDownLeft = (mouseEvent: React.MouseEvent) => {
    isDraggingLeft.current = true;
    setIsResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    mouseEvent.preventDefault();
  };

  const onMouseDownRight = (mouseEvent: React.MouseEvent) => {
    isDraggingRight.current = true;
    setIsResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    mouseEvent.preventDefault();
  };

  const selectedContentItems = contentCards
    .filter(item => selectedContentIds.includes(item.id))
    .map(item => ({
      id: item.id,
      type: (item.content_category === 'video' ? 'video' : 'poster') as 'poster' | 'video' | 'email',
      image: item.public_url || item.thumbnail_url,
      title: item.title,
    }));

  console.log("[EventSpacePage] Rendered. State:", {
    hasSessionInfo: !!sessionInfo,
    isSessionLoading,
    isChatConnected,
    isVoiceActive,
    isVoiceConnecting,
  });

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-neutral-950 text-neutral-100 font-sans">
      {/* Navbar */}
      <Navbar eventName={activeEventName} />
      
      <WorkspaceConnectionBanner />

      <div className="flex flex-1 overflow-hidden relative">
        {/* Left Sidebar */}
        <LeftSidebar 
          isCollapsed={leftSidebarCollapsed}
          width={leftSidebarWidth}
          isResizing={isResizing}
          onMouseDown={onMouseDownLeft}
          onToggle={() => {
            setLeftSidebarCollapsed(!leftSidebarCollapsed);
            setLeftSidebarWidth(!leftSidebarCollapsed ? 64 : 256);
          }}
          onNewEvent={() => setIsModalOpen(true)}
          activeEventId={id!}
        />

        {/* Main Content Area */}
        <main className="flex-1 bg-neutral-950 flex flex-col relative overflow-hidden">
          {/* Secondary Filter Bar */}
          <FilterBar 
            activeFilter={activeFilter}
            onFilterChange={setActiveFilter}
          />
          
          <div ref={mainContentRef} className="flex-1 overflow-y-auto p-4 md:p-12 custom-scrollbar">
            <div className="max-w-[1400px] mx-auto min-h-full flex flex-col">
              {isSessionLoading ? (
                <div className="flex-1 flex flex-col items-center justify-center animate-in fade-in zoom-in-95 duration-500 py-32">
                  <div className="relative">
                    <div className="absolute inset-0 bg-amber-500/20 blur-3xl rounded-full animate-pulse" />
                    <Loader2 className="h-12 w-12 text-amber-500 animate-spin relative z-10" />
                  </div>
                  <h3 className="mt-8 text-xl font-bold text-white tracking-tight">Preparing your space</h3>
                  <p className="mt-2 text-neutral-400 text-sm">Gathering event assets and history...</p>
                </div>
              ) : filteredContent.length > 0 ? (
                <div className="flex flex-col space-y-20">
                  {Object.entries(groupedContent)
                    .sort(([keyA], [keyB]) => keyA.localeCompare(keyB)) // ISO string sort is chronological
                    .map(([groupKey, items]) => {
                      const displayTime = groupKey.split('|')[1];
                      return (
                        <div key={groupKey} className="space-y-10">
                          {/* Timestamp Separator */}
                          <div className="flex items-center gap-6 px-4">
                            <div className="h-[2px] flex-1 bg-gradient-to-r from-transparent via-white/10 to-white/20" />
                            <span className="text-[11px] font-black text-amber-400/80 uppercase tracking-[0.3em] bg-neutral-900 border border-neutral-800 px-4 py-1.5 rounded-full whitespace-nowrap shadow-xl">
                              {displayTime}
                            </span>
                            <div className="h-[2px] flex-1 bg-gradient-to-l from-transparent via-white/10 to-white/20" />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-x-12 gap-y-16 px-4">
                            {items.map((item) => (
                                <ContentCard 
                                  key={item.id}
                                  id={item.id}
                                  title={item.title || 'Generated Content'}
                                  type={item.content_category === 'email' ? 'email' : item.content_category === 'video' ? 'video' : 'poster'}
                                  subject={item.subject}
                                  image={item.public_url}
                                  content={item.rich_content || item.html_content}
                                  htmlContent={item.rich_content || item.html_content}
                                  version={item.version}
                                  revisionNotes={item.revision_notes}
                                  isFavorite={!!favorites[item.id]}
                                  isActive={highlightedId === item.id}
                                  isSelected={selectedContentIds.includes(item.id)}
                                  onFavorite={() => toggleFavorite(item.id)}
                                  onCopy={() => handleCopy(item)}
                                  onDownload={() => handleDownload(item)}
                                  onSelect={() => toggleSelect(item.id)}
                                  onOpenViewer={item.asset_type === 'image' || item.asset_type === 'video' ? () => openMediaViewer(item.id) : undefined}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-32 text-center space-y-6 animate-in fade-in zoom-in-95 duration-500">
                    <div className="relative">
                      <div className="w-16 h-16 rounded-3xl bg-neutral-900 border border-neutral-800 flex items-center justify-center shadow-2xl">
                        <HistoryIcon className="h-8 w-8 text-neutral-600" />
                      </div>
                      <div className="absolute inset-0 bg-amber-500/10 blur-xl rounded-full" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-white tracking-tight">No assets match your filter</h3>
                      <p className="mt-1 text-sm text-neutral-500 max-w-sm">
                        Try selecting a different filter tab above or ask the assistant to generate more content.
                      </p>
                    </div>
                  </div>
                )}
            </div>
          </div>
        </main>

        {/* Right EM Agent Panel */}
        <AiAssistantPanel 
          isCollapsed={rightSidebarCollapsed}
          width={rightSidebarWidth}
          isResizing={isResizing}
          onMouseDown={onMouseDownRight}
          onToggle={() => {
            setRightSidebarCollapsed(!rightSidebarCollapsed);
            setRightSidebarWidth(!rightSidebarCollapsed ? 64 : 320);
          }}
          selectedContent={selectedContentItems}
          onRemoveSelected={toggleSelect}
          onSend={handleChatSubmit}
          connected={isChatConnected}
          isVoiceActive={isVoiceActive}
          isVoiceConnecting={isVoiceConnecting}
          toggleVoiceMode={toggleVoiceMode}
          disableVoice={!sessionInfo || isSessionLoading}
          micAnalyser={micAnalyser}
          playbackAnalyser={playbackAnalyser}
          isMuted={isMuted}
          onToggleMute={toggleMute}
          audioTranscript={audioTranscript}
        >
          <>
            {/* Real-time Streaming Voice/Audio Transcript */}
            {isVoiceActive && audioTranscript && (
              <div className={cn(
                "flex flex-col gap-2 max-w-[85%] animate-in fade-in duration-200 my-2",
                audioTranscript.role === 'user' ? "ml-auto items-end" : "mr-auto"
              )}>
                <div className={cn(
                  "p-3 rounded-2xl text-xs border shadow-sm leading-relaxed transition-all duration-300",
                  audioTranscript.role === 'user' 
                    ? "bg-amber-500 text-neutral-950 font-medium rounded-tr-none border-amber-400/30 shadow-lg shadow-amber-500/10" 
                    : "bg-neutral-900/80 text-neutral-100 rounded-tl-none border-neutral-800"
                )}>
                  <p className="text-xs font-medium animate-pulse leading-relaxed">
                    {audioTranscript.text}
                  </p>
                </div>
                <span className={cn(
                  "text-[10px] text-neutral-400 opacity-80",
                  audioTranscript.role === 'user' ? "mr-1 text-right" : "ml-1"
                )}>
                  {audioTranscript.role === 'user' ? 'You • Speaking...' : 'EM Agent • Transcribing...'}
                </span>
              </div>
            )}

            {/* Typing / thinking indicator — shown while agent generates images */}
            {isAgentThinking && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-neutral-900/60 border border-neutral-800 max-w-[85%] mr-auto shadow-sm">
                <span className="text-xs text-neutral-400">Thinking...</span>
                <span className="flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:0ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:300ms]" />
                </span>
              </div>
            )}

            {/* Map messages backwards so the newest is first in the DOM, pushing it natively to the bottom of the flex-col-reverse panel */}
            {messages.slice().reverse().map((chatMessage, messageIndex) => (
              <ChatMessage 
                key={`msg-${messages.length - 1 - messageIndex}`}
                role={chatMessage.role}
                text={chatMessage.text}
                mediaRefs={chatMessage.mediaRefs}
                workspaceResults={chatMessage.workspaceResults}
                timestamp={chatMessage.timestamp}
                onMediaClick={handleMediaClick}
                onRetryAction={handleRetryAction}
              />
            ))}
            {!isChatConnected && messages.length === 0 && !isVoiceActive && !isVoiceConnecting && (
              <div className="text-sm text-center text-neutral-500 animate-pulse py-10">
                Connecting to EventMocha Agent...
              </div>
            )}
          </>
        </AiAssistantPanel>
      </div>

      <MediaViewerModal 
        isOpen={isViewerOpen}
        onClose={() => setIsViewerOpen(false)}
        items={mediaItems}
        currentIndex={activeViewerIndex}
        onIndexChange={setActiveViewerIndex}
        onFavorite={toggleFavorite}
        onSelect={toggleSelect}
        onCopy={(itemId) => {
          const matchingCard = contentCards.find(card => card.id === itemId);
          if (matchingCard) handleCopy(matchingCard);
        }}
        onDownload={(itemId) => {
          const matchingCard = contentCards.find(card => card.id === itemId);
          if (matchingCard) handleDownload(matchingCard);
        }}
      />

      <CreateEventModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        onCreate={handleCreateEvent}
        isCreating={createEventMutation.isPending}
      />
    </div>
  );
}

function HistoryIcon({ className }: { className?: string }) {
  return (
    <svg 
      xmlns="http://www.w3.org/2000/svg" 
      width="24" 
      height="24" 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round" 
      className={className}
    >
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
      <path d="M3 3v5h5"/>
      <path d="m12 7 v5l4 2"/>
    </svg>
  );
}
