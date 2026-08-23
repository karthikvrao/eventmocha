import { useState, useEffect, useRef, useCallback } from 'react';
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
  const [rightSidebarWidth, setRightSidebarWidth] = useState(340);
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(false);
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState('all');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [selectedContentIds, setSelectedContentIds] = useState<string[]>([]);
  const [isResizing, setIsResizing] = useState(false);
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [activeViewerIndex, setActiveViewerIndex] = useState(0);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});

  // Dragging refs
  const isDraggingLeft = useRef(false);
  const isDraggingRight = useRef(false);

  // 1. Session & Live Data Management
  const {
    messages,
    contentCards,
    isChatConnected,
    isAgentThinking,
    handleSendMessage,
    handleRetryAction,
    isLoading: isSessionLoading,
    isAudioActive,
    isAudioConnecting,
    audioTranscript,
    toggleAudioMode,
    sessionInfo,
    micAnalyser,
    playbackAnalyser,
    isMuted,
    toggleMute,
  } = useEventSession(id || '');

  // 2. TanStack Query Hooks (static event info)
  const { data: eventData } = useEvent(id || '');
  const activeEventName = eventData?.name || "Loading...";

  const createEventMutation = useCreateEvent();

  // Navigation Logic (Auth redirection)
  useEffect(() => {
    const auth = getAuth();
    const unsubscribe = auth.onAuthStateChanged((currentUser) => {
      if (!currentUser) {
        navigate('/login');
      }
    });
    return () => unsubscribe();
  }, [navigate]);

  // Handle chat submission (text + optional file attachments)
  const handleChatSubmit = (text: string, files?: File[]) => {
    handleSendMessage(text, files);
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
  }, [contentCards.length]);

  const handleMediaClick = (contentId: string) => {
    setHighlightedId(contentId);
    
    const element = document.getElementById(`card-${contentId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleCreateEvent = (eventData: { name: string; description?: string; type?: string }) => {
    createEventMutation.mutate(
      { name: eventData.name, description: eventData.description || '', event_type: eventData.type || 'conference' },
      {
        onSuccess: (createdEvent) => {
          setIsModalOpen(false);
          navigate(`/events/${createdEvent.event_id}`);
        },
      }
    );
  };

  // Group content by created_at ISO string
  const groupedContent = filteredContent.reduce((groups, item) => {
    const timeKey = item.created_at || 'unknown';
    const displayTime = formatTime(item.created_at);
    // Sortable key: ISO | DisplayTime
    const key = `${timeKey}|${displayTime}`;
    
    if (!groups[key]) {
      groups[key] = [];
    }
    groups[key].push(item);
    return groups;
  }, {} as Record<string, typeof contentCards>);

  const toggleFavorite = (contentId: string) => {
    setFavorites(previousFavorites => ({
      ...previousFavorites,
      [contentId]: !previousFavorites[contentId]
    }));
  };

  const toggleSelect = useCallback((contentId: string) => {
    setSelectedContentIds(prev => 
      prev.includes(contentId) 
        ? prev.filter(id => id !== contentId)
        : [...prev, contentId]
    );
  }, []);

  const handleCopy = (card: typeof contentCards[0]) => {
    const textToCopy = card.html_content || card.public_url || '';
    if (textToCopy) {
      navigator.clipboard.writeText(textToCopy);
    }
  };

  const handleDownload = (card: typeof contentCards[0]) => {
    if (card.public_url) {
      const anchor = document.createElement('a');
      anchor.href = card.public_url;
      anchor.download = `${card.title || 'asset'}.${card.asset_type === 'video' ? 'mp4' : 'png'}`;
      anchor.target = '_blank';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    }
  };

  const openMediaViewer = (contentId: string) => {
    const visualItems = contentCards.filter(c => c.asset_type === 'image' || c.asset_type === 'video');
    const index = visualItems.findIndex(c => c.id === contentId);
    if (index !== -1) {
      setActiveViewerIndex(index);
      setIsViewerOpen(true);
    }
  };

  const mediaItems: MediaItem[] = contentCards
    .filter(c => c.asset_type === 'image' || c.asset_type === 'video')
    .map(c => ({
      id: c.id,
      title: c.title,
      type: (c.content_category === 'video' ? 'video' : 'poster') as 'poster' | 'video' | 'image',
      image: c.public_url,
      timestamp: formatTime(c.created_at),
      isFavorite: !!favorites[c.id],
      isSelected: selectedContentIds.includes(c.id),
    }));

  // Sidebar drag-to-resize handlers
  useEffect(() => {
    const handleMouseMove = (mouseMoveEvent: MouseEvent) => {
      if (isDraggingLeft.current) {
        const newWidth = Math.max(180, Math.min(480, mouseMoveEvent.clientX));
        setLeftSidebarWidth(newWidth);
      }
      if (isDraggingRight.current) {
        const newWidth = Math.max(260, Math.min(600, window.innerWidth - mouseMoveEvent.clientX));
        setRightSidebarWidth(newWidth);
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
          
          <div ref={mainContentRef} className="flex-1 overflow-y-auto p-4 md:p-10 custom-scrollbar">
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
                <div className="flex flex-col space-y-16">
                  {Object.entries(groupedContent)
                    .sort(([keyA], [keyB]) => keyA.localeCompare(keyB)) // ISO string sort is chronological
                    .map(([groupKey, items]) => {
                      const displayTime = groupKey.split('|')[1];
                      return (
                        <div key={groupKey} className="space-y-8">
                          {/* Timestamp Separator */}
                          <div className="flex items-center gap-6 px-4">
                            <div className="h-[1px] flex-1 bg-gradient-to-r from-transparent via-white/10 to-white/15" />
                            <span className="text-[11px] font-black text-amber-400/80 uppercase tracking-[0.25em] bg-neutral-900 border border-neutral-800 px-4 py-1.5 rounded-full whitespace-nowrap shadow-xl">
                              {displayTime}
                            </span>
                            <div className="h-[1px] flex-1 bg-gradient-to-l from-transparent via-white/10 to-white/15" />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-x-8 gap-y-10 px-4">
                            {items.map((cardItem) => (
                              <ContentCard 
                                key={cardItem.id}
                                id={cardItem.id}
                                title={cardItem.title || 'Generated Content'}
                                type={cardItem.content_category === 'email' ? 'email' : cardItem.content_category === 'video' ? 'video' : 'poster'}
                                subject={cardItem.subject}
                                image={cardItem.public_url}
                                content={cardItem.html_content}
                                htmlContent={cardItem.html_content}
                                isActive={highlightedId === cardItem.id}
                                isFavorite={!!favorites[cardItem.id]}
                                isSelected={selectedContentIds.includes(cardItem.id)}
                                onFavorite={() => toggleFavorite(cardItem.id)}
                                onCopy={() => handleCopy(cardItem)}
                                onDownload={() => handleDownload(cardItem)}
                                onSelect={() => toggleSelect(cardItem.id)}
                                onOpenViewer={cardItem.asset_type === 'image' || cardItem.asset_type === 'video' ? () => openMediaViewer(cardItem.id) : undefined}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-32 text-center space-y-6 animate-in fade-in zoom-in-95 duration-500">
                  <div className="p-6 rounded-3xl bg-white/5 border border-white/10 shadow-2xl">
                    <HistoryIcon className="h-10 w-10 text-white/20" />
                  </div>
                  <div className="space-y-2 px-6">
                    <p className="text-sm md:text-base text-white/30 max-w-sm leading-relaxed font-medium">
                      All generated content, drafts, and assets are organized below. Use the AI Assistant to refine or create more.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </main>

        {/* Right AI Assistant Panel */}
        <AiAssistantPanel 
          isCollapsed={rightSidebarCollapsed}
          width={rightSidebarWidth}
          isResizing={isResizing}
          onMouseDown={onMouseDownRight}
          onToggle={() => {
            setRightSidebarCollapsed(!rightSidebarCollapsed);
            setRightSidebarWidth(!rightSidebarCollapsed ? 64 : 340);
          }}
          selectedContent={selectedContentItems}
          onRemoveSelected={toggleSelect}
          onSend={handleChatSubmit}
          connected={isChatConnected}
          isThinking={isAgentThinking}
          isAudioActive={isAudioActive}
          isAudioConnecting={isAudioConnecting}
          toggleAudioMode={toggleAudioMode}
          disableVoice={!sessionInfo || isSessionLoading}
          micAnalyser={micAnalyser}
          playbackAnalyser={playbackAnalyser}
          isMuted={isMuted}
          onToggleMute={toggleMute}
          audioTranscript={audioTranscript}
        >
          <>
            {/* Real-time Streaming Voice/Audio Transcript Bubble */}
            {isAudioActive && audioTranscript && (
              <div className={cn(
                "flex flex-col gap-1 max-w-[85%] animate-in fade-in duration-200 my-2",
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
                  {audioTranscript.role === 'user' ? 'You • Speaking...' : 'Assistant • Transcribing...'}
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
                timestamp={chatMessage.timestamp}
                workspaceResults={chatMessage.workspaceResults}
                onMediaClick={handleMediaClick}
                onRetryAction={handleRetryAction}
              />
            ))}
            {!isChatConnected && messages.length === 0 && (
              <div className="text-sm text-center text-muted-foreground animate-pulse py-10">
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
