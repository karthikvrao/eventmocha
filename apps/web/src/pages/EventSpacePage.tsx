import { useState, useRef, useEffect } from 'react';
import { useParams } from 'react-router';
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
import type { ChatMessage as ChatMessageType, ContentCard as ContentCardType } from '../types/chat';

const INITIAL_MOCK_CONTENT: ContentCardType[] = [
  {
    id: "card-poster-1",
    title: "Keynote Teaser Poster",
    asset_type: "image",
    content_category: "images",
    public_url: "https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=1200&q=80",
    created_at: new Date().toISOString()
  },
  {
    id: "card-video-1",
    title: "Cinematic Veo Teaser Video",
    asset_type: "video",
    content_category: "videos",
    public_url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
    created_at: new Date().toISOString()
  },
  {
    id: "card-email-1",
    title: "Official Attendee Invitation Email",
    asset_type: "document",
    content_category: "email",
    public_url: "",
    subject: "You're Invited: Experience the Future of Multi-Agent AI",
    html_content: `
      <div style="font-family: inherit; color: #e5e5e5; line-height: 1.6;">
        <h2 style="color: #f59e0b; margin-top: 0;">You're Invited!</h2>
        <p>Join us for an exclusive, hands-on session exploring next-generation collaborative agents and real-time storytelling.</p>
        <div style="background: rgba(255,255,255,0.05); padding: 16px; border-radius: 12px; margin: 16px 0;">
          <strong>Date:</strong> October 15, 2026<br/>
          <strong>Location:</strong> San Francisco & Live Online
        </div>
        <p>Reserve your spot today to receive early access to workshops and interactive demos.</p>
      </div>
    `,
    created_at: new Date().toISOString()
  }
];

const INITIAL_MOCK_MESSAGES: ChatMessageType[] = [
  {
    role: "agent",
    text: "Welcome to your event space! I'm your collaborative agent. I can help brainstorm event concepts, draft invitations, design posters, or produce teaser videos. What shall we work on first?",
    timestamp: "Just now"
  }
];

export default function EventSpacePage() {
  const { id } = useParams<{ id: string }>();
  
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

  // Mock messages & content cards for Phase 2
  const [messages, setMessages] = useState<ChatMessageType[]>(INITIAL_MOCK_MESSAGES);
  const contentCards = INITIAL_MOCK_CONTENT;

  const { data: eventData } = useEvent(id || '');
  const activeEventName = eventData?.name || "Loading...";
  const createEventMutation = useCreateEvent();

  // Sidebar drag handlers
  const handleLeftMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingLeft.current = true;
    setIsResizing(true);
  };

  const handleRightMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingRight.current = true;
    setIsResizing(true);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingLeft.current) {
        const newWidth = Math.max(200, Math.min(400, e.clientX));
        setLeftSidebarWidth(newWidth);
      }
      if (isDraggingRight.current) {
        const newWidth = Math.max(280, Math.min(500, window.innerWidth - e.clientX));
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

  const handleCreateEvent = async (eventData: { name: string; description?: string; type?: string }) => {
    await createEventMutation.mutateAsync({
      name: eventData.name,
      description: eventData.description,
      event_type: eventData.type,
    });
    setIsModalOpen(false);
  };

  const handleSendMessage = (text: string) => {
    const userMsg: ChatMessageType = {
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    const agentReply: ChatMessageType = {
      role: 'agent',
      text: `Got it! I'm analyzing your request: "${text}". In the next phase, I'll connect to the ADK Python backend to generate live multimodal assets and run grounding research.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setMessages(prev => [...prev, userMsg, agentReply]);
  };

  const handleToggleFavorite = (cardId: string) => {
    setFavorites(prev => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  const handleToggleSelect = (cardId: string) => {
    setSelectedContentIds(prev => 
      prev.includes(cardId) ? prev.filter(i => i !== cardId) : [...prev, cardId]
    );
  };

  const filteredContent = contentCards.filter(item => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'favorites') return !!favorites[item.id];
    return item.content_category === activeFilter;
  });

  const viewerItems: MediaItem[] = contentCards
    .filter(c => c.public_url)
    .map(c => ({
      id: c.id,
      title: c.title,
      type: c.asset_type === 'video' ? 'video' : 'poster',
      image: c.public_url,
      timestamp: new Date(c.created_at).toLocaleDateString(),
      isFavorite: !!favorites[c.id],
      isSelected: selectedContentIds.includes(c.id)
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
                <p className="text-xs mt-1">Use the agent panel on the right to generate new event assets.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {filteredContent.map((card, idx) => (
                  <ContentCard
                    key={card.id}
                    id={card.id}
                    title={card.title}
                    type={card.asset_type === 'video' ? 'video' : card.content_category === 'email' ? 'email' : 'poster'}
                    image={card.public_url}
                    subject={card.subject}
                    htmlContent={card.html_content}
                    isFavorite={!!favorites[card.id]}
                    isSelected={selectedContentIds.includes(card.id)}
                    onFavorite={() => handleToggleFavorite(card.id)}
                    onSelect={() => handleToggleSelect(card.id)}
                    onOpenViewer={() => {
                      setActiveViewerIndex(idx);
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
          selectedContent={contentCards.filter(c => selectedContentIds.includes(c.id))}
          onRemoveSelected={handleToggleSelect}
          onSend={handleSendMessage}
        >
          {messages.map((msg, i) => (
            <ChatMessage
              key={i}
              role={msg.role}
              text={msg.text}
              mediaRefs={msg.mediaRefs}
              timestamp={msg.timestamp}
              onMediaClick={(mediaId) => {
                const idx = viewerItems.findIndex(v => v.id === mediaId);
                if (idx !== -1) {
                  setActiveViewerIndex(idx);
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
