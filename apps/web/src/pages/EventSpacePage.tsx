import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router';
import { getAuth } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { formatTime } from '../lib/utils';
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

    if (isMainScrolledToBottom.current) {
      container.scrollTop = container.scrollHeight;
    }

    return () => {
      container.removeEventListener('scroll', handleScroll);
      resizeObserver.disconnect();
    };
  }, [contentCards.length, filteredContent.length, id, isSessionLoading]);  // Re-trigger scroll when items, filters, events, or loading state changes

  const handleCreateEvent = async (newEventData: { name: string; description?: string; type?: string }) => {
    try {
      const result = await createEventMutation.mutateAsync({
        name: newEventData.name,
        description: newEventData.description,
        event_type: newEventData.type,
      });
      setIsModalOpen(false);
      navigate(`/events/${result.event_id}`);
    } catch (err) {
      console.error('Failed to create event:', err);
    }
  };

  const mediaItems: MediaItem[] = contentCards
    .filter(cardItem => cardItem.asset_type === 'video' || cardItem.asset_type === 'image')
    .map((cardItem) => ({
      id: cardItem.id,
      title: cardItem.title || 'Media Asset',
      type: cardItem.asset_type === 'video' ? 'video' : 'poster',
      image: cardItem.public_url,
      timestamp: formatTime(cardItem.created_at),
      isFavorite: !!favorites[cardItem.id],
      isSelected: selectedContentIds.includes(cardItem.id)
    }));

  const openMediaViewer = (itemId: string) => {
    const itemIndex = mediaItems.findIndex(mediaItem => mediaItem.id === itemId);
    if (itemIndex !== -1) {
      setActiveViewerIndex(itemIndex);
      setIsViewerOpen(true);
    }
  };

  const toggleSelect = (contentId: string) => {
    setSelectedContentIds(previousSelected => 
      previousSelected.includes(contentId) 
        ? previousSelected.filter(existingId => existingId !== contentId) 
        : [...previousSelected, contentId]
    );
  };

  const toggleFavorite = (contentId: string) => {
    setFavorites(previousFavorites => ({
      ...previousFavorites,
      [contentId]: !previousFavorites[contentId]
    }));
  };

  const handleMediaClick = (contentId: string) => {
    setHighlightedId(contentId);
    const element = document.getElementById(`content-card-${contentId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => setHighlightedId(null), 3000);
  };

  const handleCopy = (cardItem: typeof contentCards[0]) => {
    const textToCopy = cardItem.html_content || cardItem.public_url || cardItem.title;
    if (textToCopy) {
      navigator.clipboard.writeText(textToCopy);
    }
  };

  const handleDownload = (cardItem: typeof contentCards[0]) => {
    if (cardItem.public_url) {
      const downloadLink = document.createElement('a');
      downloadLink.href = cardItem.public_url;
      downloadLink.download = `${cardItem.title || 'asset'}.${cardItem.asset_type === 'video' ? 'mp4' : 'jpg'}`;
      downloadLink.target = '_blank';
      downloadLink.rel = 'noreferrer';
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
    }
  };

  // Group content by timestamp (using ISO for sorting, but storing display time)
  const groupedContent = filteredContent.reduce<Record<string, typeof contentCards>>((accumulator, currentItem) => {
    const isoString = new Date(currentItem.created_at).toISOString();
    const displayTime = formatTime(currentItem.created_at);
    // Sortable key: ISO | DisplayTime
    const groupKey = `${isoString}|${displayTime}`;
    
    if (!accumulator[groupKey]) accumulator[groupKey] = [];
    accumulator[groupKey].push(currentItem);
    return accumulator;
  }, {});

  // Resizing logic for sidebars
  useEffect(() => {
    const handleMouseMove = (mouseEvent: MouseEvent) => {
      if (isDraggingLeft.current) {
        const newWidth = mouseEvent.clientX;
        if (newWidth < 100) {
          setLeftSidebarCollapsed(true);
          setLeftSidebarWidth(64);
        } else {
          setLeftSidebarCollapsed(false);
          setLeftSidebarWidth(Math.min(Math.max(newWidth, 180), 400));
        }
      }
      if (isDraggingRight.current) {
        const newWidth = window.innerWidth - mouseEvent.clientX;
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
    .filter(cardItem => selectedContentIds.includes(cardItem.id))
    .map(cardItem => ({
      id: cardItem.id,
      title: cardItem.title || 'Selected Asset',
      type: (cardItem.content_category === 'video' ? 'video' : 'poster') as 'poster' | 'video' | 'email',
      image: cardItem.public_url || cardItem.thumbnail_url,
    }));

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-background text-foreground font-geist">
      {/* Navbar */}
      <Navbar eventName={activeEventName} />
      
      {/* Workspace Connection Prompt Banner */}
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
        <main className="flex-1 bg-background flex flex-col relative">
          {/* Secondary Filter Bar */}
          <FilterBar 
            activeFilter={activeFilter}
            onFilterChange={setActiveFilter}
          />
          
          <div ref={mainContentRef} className="flex-1 overflow-y-auto p-4 md:p-12 custom-scrollbar">
            <div className="max-w-[1400px] mx-auto min-h-full flex flex-col">
              {isSessionLoading ? (
                <div className="flex-1 flex flex-col items-center justify-center animate-in fade-in zoom-in-95 duration-500">
                  <div className="relative">
                    <div className="absolute inset-0 bg-amber-500/20 blur-3xl rounded-full animate-pulse" />
                    <Loader2 className="h-12 w-12 text-amber-500 animate-spin relative z-10" />
                  </div>
                  <h3 className="mt-8 text-xl font-bold text-white tracking-tight">Preparing your space</h3>
                  <p className="mt-2 text-muted-foreground text-sm">Gathering event assets and history...</p>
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
                            <span className="text-[11px] font-black text-white/40 uppercase tracking-[0.3em] bg-white/5 border border-white/10 px-4 py-1.5 rounded-full whitespace-nowrap shadow-xl">
                              {displayTime}
                            </span>
                            <div className="h-[2px] flex-1 bg-gradient-to-l from-transparent via-white/10 to-white/20" />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-x-12 gap-y-16 px-4">
                            {items.map((cardItem) => (
                              <ContentCard 
                                key={cardItem.id}
                                id={cardItem.id}
                                title={cardItem.title || 'Generated Content'}
                                type={cardItem.content_category === 'email' ? 'email' : cardItem.content_category === 'video' ? 'video' : 'poster'}
                                subject={cardItem.subject}
                                image={cardItem.public_url}
                                htmlContent={cardItem.html_content}
                                emailImage={cardItem.content_category === 'email' ? cardItem.public_url : undefined}
                                isFavorite={!!favorites[cardItem.id]}
                                isActive={highlightedId === cardItem.id}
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
        >
          <>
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
