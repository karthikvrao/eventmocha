import { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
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

export default function EventSpacePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  // UI State
  const [leftSidebarWidth, setLeftSidebarWidth] = useState(256);
  const [rightSidebarWidth, setRightSidebarWidth] = useState(340);
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(false);
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState('all');
  const [selectedContentIds, setSelectedContentIds] = useState<string[]>([]);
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
  } = useEventSession(id || '');

  const { data: eventData } = useEvent(id || '');
  const activeEventName = eventData?.name || 'Loading...';
  const createEventMutation = useCreateEvent();

  // Sidebar drag handlers
  const handleLeftMouseDown = (mouseEvent: React.MouseEvent) => {
    mouseEvent.preventDefault();
    isDraggingLeft.current = true;
    setIsResizing(true);
  };

  const handleRightMouseDown = (mouseEvent: React.MouseEvent) => {
    mouseEvent.preventDefault();
    isDraggingRight.current = true;
    setIsResizing(true);
  };

  useEffect(() => {
    const handleMouseMove = (mouseEvent: MouseEvent) => {
      if (isDraggingLeft.current) {
        const newWidth = Math.max(200, Math.min(400, mouseEvent.clientX));
        setLeftSidebarWidth(newWidth);
      }
      if (isDraggingRight.current) {
        const newWidth = Math.max(280, Math.min(500, window.innerWidth - mouseEvent.clientX));
        setRightSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      if (isDraggingLeft.current || isDraggingRight.current) {
        isDraggingLeft.current = false;
        isDraggingRight.current = false;
        setIsResizing(false);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const handleCreateEvent = async (newEventData: { name: string; description?: string; type?: string }) => {
    try {
      const result = await createEventMutation.mutateAsync({
        name: newEventData.name,
        description: newEventData.description,
        event_type: newEventData.type,
      });
      setIsModalOpen(false);
      navigate(`/events/${result.event_id}`);
    } catch (createError) {
      console.error('Failed to create event:', createError);
    }
  };

  const handleToggleFavorite = (cardId: string) => {
    setFavorites(previousFavorites => ({ ...previousFavorites, [cardId]: !previousFavorites[cardId] }));
  };

  const handleToggleSelect = (cardId: string) => {
    setSelectedContentIds(previousSelected => 
      previousSelected.includes(cardId) 
        ? previousSelected.filter(existingId => existingId !== cardId) 
        : [...previousSelected, cardId]
    );
  };

  const filteredContent = contentCards.filter(contentItem => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'favorites') return !!favorites[contentItem.id];
    return contentItem.content_category === activeFilter;
  });

  const viewerItems: MediaItem[] = contentCards
    .filter(contentItem => contentItem.public_url)
    .map(contentItem => ({
      id: contentItem.id,
      title: contentItem.title,
      type: contentItem.asset_type === 'video' ? 'video' : 'poster',
      image: contentItem.public_url,
      timestamp: new Date(contentItem.created_at).toLocaleDateString(),
      isFavorite: !!favorites[contentItem.id],
      isSelected: selectedContentIds.includes(contentItem.id)
    }));

  return (
    <div className="h-screen flex flex-col bg-neutral-950 text-neutral-100 overflow-hidden">
      <Navbar eventName={activeEventName} showSearch={false} />

      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Sidebar */}
        <LeftSidebar
          isCollapsed={leftSidebarCollapsed}
          width={leftSidebarWidth}
          isResizing={isResizing}
          onMouseDown={handleLeftMouseDown}
          onToggle={() => setLeftSidebarCollapsed(!leftSidebarCollapsed)}
          onNewEvent={() => setIsModalOpen(true)}
          activeEventId={id}
        />

        {/* Central Workspace: FilterBar + Content Grid */}
        <main className="flex-1 flex flex-col min-w-0 bg-neutral-950 overflow-hidden">
          <FilterBar 
            activeFilter={activeFilter} 
            onFilterChange={setActiveFilter} 
          />

          <div className="flex-1 p-6 overflow-y-auto">
            {filteredContent.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 text-neutral-500">
                <p className="text-sm font-semibold">No assets found in this filter.</p>
                <p className="text-xs mt-1">Use the agent panel on the right to brainstorm event concepts and generate assets.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {filteredContent.map((contentCard, cardIndex) => (
                  <ContentCard
                    key={contentCard.id}
                    id={contentCard.id}
                    title={contentCard.title}
                    type={contentCard.asset_type === 'video' ? 'video' : contentCard.content_category === 'email' ? 'email' : 'poster'}
                    image={contentCard.public_url}
                    subject={contentCard.subject}
                    htmlContent={contentCard.html_content}
                    isFavorite={!!favorites[contentCard.id]}
                    isSelected={selectedContentIds.includes(contentCard.id)}
                    onFavorite={() => handleToggleFavorite(contentCard.id)}
                    onSelect={() => handleToggleSelect(contentCard.id)}
                    onOpenViewer={() => {
                      setActiveViewerIndex(cardIndex);
                      setIsViewerOpen(true);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </main>

        {/* Right AI Assistant Panel */}
        <AiAssistantPanel
          isCollapsed={rightSidebarCollapsed}
          width={rightSidebarWidth}
          isResizing={isResizing}
          onMouseDown={handleRightMouseDown}
          onToggle={() => setRightSidebarCollapsed(!rightSidebarCollapsed)}
          selectedContent={contentCards.filter(contentItem => selectedContentIds.includes(contentItem.id))}
          onRemoveSelected={handleToggleSelect}
          onSend={handleSendMessage}
          connected={isChatConnected}
          isThinking={isAgentThinking}
        >
          {messages.map((chatMessage, messageIndex) => (
            <ChatMessage
              key={messageIndex}
              role={chatMessage.role}
              text={chatMessage.text}
              mediaRefs={chatMessage.mediaRefs}
              timestamp={chatMessage.timestamp}
              onMediaClick={(mediaId) => {
                const targetIndex = viewerItems.findIndex(viewerItem => viewerItem.id === mediaId);
                if (targetIndex !== -1) {
                  setActiveViewerIndex(targetIndex);
                  setIsViewerOpen(true);
                }
              }}
            />
          ))}
        </AiAssistantPanel>
      </div>

      {/* Media Viewer Lightbox */}
      <MediaViewerModal
        isOpen={isViewerOpen}
        onClose={() => setIsViewerOpen(false)}
        items={viewerItems}
        currentIndex={activeViewerIndex}
        onIndexChange={setActiveViewerIndex}
        onFavorite={handleToggleFavorite}
        onSelect={handleToggleSelect}
      />

      {/* Create Event Modal */}
      <CreateEventModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onCreate={handleCreateEvent}
        isCreating={createEventMutation.isPending}
      />
    </div>
  );
}
