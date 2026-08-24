import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Navbar } from '../components/Navbar';
import { EventCard } from '../components/EventCard';
import { EventListRow } from '../components/EventListRow';
import { Button } from '../components/ui/button';
import { Plus, LayoutGrid, List, Filter, Sparkles, Search, Loader2 } from 'lucide-react';
import { Input } from '../components/ui/input';
import { CreateEventModal } from '../components/modals/CreateEventModal';
import { useEvents, useCreateEvent } from '../hooks/useEvents';
import { WorkspaceConnectionBanner } from '../components/WorkspaceConnectionBanner';

export default function EventsListPage() {
  const [view, setView] = useState<'card' | 'list'>('card');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState('All');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});

  const navigate = useNavigate();

  // ── Server state via TanStack Query store ──────────────────────────────
  const { data, isLoading, error } = useEvents();
  const createEventMutation = useCreateEvent();

  const events = data?.items ?? [];

  // ── Handlers ───────────────────────────────────────────────────────────
  const handleCreateEvent = async (eventData: { name: string; description?: string; type?: string }) => {
    try {
      const result = await createEventMutation.mutateAsync({
        name: eventData.name,
        description: eventData.description,
        event_type: eventData.type,
      });
      setIsCreateModalOpen(false);
      // Navigate to the newly created event space
      navigate(`/events/${result.event_id}`);
    } catch (err) {
      console.error('Failed to create event:', err);
    }
  };

  const handleToggleFavorite = (id: string) => {
    setFavorites(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // ── Filtering (client-side on already-fetched data) ────────────────────
  const EVENT_TYPES = ['All', ...Array.from(new Set(events.map(e => e.metadata?.event_type).filter(Boolean) as string[]))];

  const filteredEvents = events.filter(e => {
    const name = (e.name || '').toLowerCase();
    const desc = (e.description || '').toLowerCase();
    const q = searchQuery.toLowerCase();
    const matchesSearch = name.includes(q) || desc.includes(q);
    const matchesType = selectedType === 'All' || e.metadata?.event_type === selectedType;
    return matchesSearch && matchesType;
  });

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      <Navbar />
      <WorkspaceConnectionBanner />
      
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-in fade-in duration-300">
        {/* Page Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-neutral-100">My Events</h1>
            <p className="text-neutral-400 text-sm mt-1">Manage and collaborate on your event creative spaces.</p>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Mobile Search */}
            <div className="md:hidden relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-500" />
              <Input 
                placeholder="Search" 
                className="pl-9 h-10 w-full bg-neutral-900 border-neutral-800"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            
            <Button 
              className="bg-amber-500 hover:bg-amber-400 text-neutral-950 shadow-lg shadow-amber-500/20 flex items-center gap-2 px-6 h-11 font-bold group rounded-xl"
              onClick={() => setIsCreateModalOpen(true)}
            >
              <Plus className="h-5 w-5 group-hover:rotate-90 transition-transform duration-300" />
              <span>Create Event</span>
            </Button>
          </div>
        </div>

        {/* Filters and View Toggles */}
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 mb-8 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {EVENT_TYPES.map(type => (
              <button
                key={type}
                onClick={() => setSelectedType(type)}
                className={`px-4 py-2 rounded-full text-sm font-semibold transition-all duration-200 border cursor-pointer ${
                  selectedType === type 
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-400 shadow-sm' 
                    : 'bg-neutral-900/60 border-neutral-800 text-neutral-400 hover:border-neutral-700 hover:bg-neutral-800/60'
                }`}
              >
                {type}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 w-full lg:w-auto overflow-x-auto">
            {/* Desktop Search Input */}
            <div className="relative hidden md:block w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-500" />
              <Input 
                placeholder="Filter events..." 
                className="pl-8 h-9 text-xs bg-neutral-900/50 border-neutral-800"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {/* View Switcher */}
            <div className="flex items-center p-1 bg-neutral-900 rounded-xl border border-neutral-800">
              <button 
                className={`p-2 rounded-lg transition-all cursor-pointer ${view === 'card' ? 'bg-neutral-800 shadow-sm text-amber-400' : 'text-neutral-500 hover:text-neutral-300'}`}
                onClick={() => setView('card')}
                title="Card View"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button 
                className={`p-2 rounded-lg transition-all cursor-pointer ${view === 'list' ? 'bg-neutral-800 shadow-sm text-amber-400' : 'text-neutral-500 hover:text-neutral-300'}`}
                onClick={() => setView('list')}
                title="List View"
              >
                <List className="h-4 w-4" />
              </button>
            </div>

            <div className="h-8 w-[1px] bg-border/50 mx-1 hidden sm:block" />
            
            <Button variant="outline" size="sm" className="hidden sm:flex border-border/50 text-muted-foreground hover:text-foreground h-10 rounded-xl px-4">
              <Filter className="h-4 w-4 mr-2" />
              Filters
            </Button>
          </div>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <Loader2 className="h-10 w-10 text-amber-400 animate-spin mb-4" />
            <p className="text-neutral-400">Loading your events…</p>
          </div>
        )}

        {/* Error State */}
        {error && !isLoading && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="p-6 rounded-full bg-red-500/10 mb-6">
              <Sparkles className="h-12 w-12 text-red-400" />
            </div>
            <h3 className="text-2xl font-bold mb-2 text-neutral-100">Something went wrong</h3>
            <p className="text-neutral-400 max-w-xs mx-auto mb-8">
              {error instanceof Error ? error.message : 'Failed to load events.'}
            </p>
          </div>
        )}

        {/* Dynamic Content Rendering */}
        {!isLoading && !error && (
          filteredEvents.length > 0 || events.length === 0 ? (
            view === 'card' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {/* New Event Card (Placeholder) */}
                <div 
                  className="group relative flex flex-col items-center justify-center h-full min-h-[300px] border-2 border-dashed border-neutral-800 hover:border-amber-500/50 rounded-2xl bg-neutral-900/20 hover:bg-neutral-900/40 transition-all duration-300 cursor-pointer text-center p-6"
                  onClick={() => setIsCreateModalOpen(true)}
                >
                  <div className="p-4 rounded-full bg-amber-500/10 text-amber-400 group-hover:bg-amber-500 group-hover:text-neutral-950 transition-all duration-500 mb-4 scale-110">
                    <Plus className="h-8 w-8" />
                  </div>
                  <h3 className="font-bold text-lg mb-2 text-neutral-200">Create New Event</h3>
                  <p className="text-sm text-neutral-500 px-4">Ready to start a new event space?</p>
                </div>

                {filteredEvents.map(event => (
                  <EventCard 
                    key={event.id} 
                    event={event} 
                    isFavorite={!!favorites[event.id]}
                    onToggleFavorite={handleToggleFavorite}
                    onClick={(id: string) => navigate(`/events/${id}`)}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-neutral-900/30 backdrop-blur-md rounded-2xl border border-neutral-800 overflow-hidden shadow-sm">
                <div className="flex flex-col">
                  {filteredEvents.map(event => (
                    <EventListRow 
                      key={event.id} 
                      event={event} 
                      isFavorite={!!favorites[event.id]}
                      onToggleFavorite={handleToggleFavorite}
                      onClick={(id) => navigate(`/events/${id}`)}
                    />
                  ))}
                </div>
              </div>
            )
          ) : (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div className="p-6 rounded-full bg-amber-500/10 mb-6">
                <Sparkles className="h-12 w-12 text-amber-400" />
              </div>
              <h3 className="text-2xl font-bold mb-2 text-neutral-100">No events found</h3>
              <p className="text-neutral-400 max-w-xs mx-auto mb-8">
                We couldn't find any events matching your current search or filters.
              </p>
              <Button 
                variant="outline" 
                className="border-amber-500/30 text-amber-400 hover:bg-amber-500/10 rounded-xl h-11 px-8"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedType('All');
                }}
              >
                Clear all filters
              </Button>
            </div>
          )
        )}
      </main>

      <CreateEventModal 
        isOpen={isCreateModalOpen} 
        onClose={() => setIsCreateModalOpen(false)} 
        onCreate={handleCreateEvent}
        isCreating={createEventMutation.isPending}
      />
    </div>
  );
}
