import React from 'react';
import { Heart, Calendar, Clock, MapPin, MoreHorizontal } from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import type { EventItem } from '../hooks/useEvents';

/**
 * Formats an ISO date string into a short human-readable format.
 * Falls back to "—" if the value is missing or invalid.
 */
function formatDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

// Gradient placeholder colours for events without a cover image
const GRADIENT_PALETTES = [
  'from-amber-600/40 to-orange-800/40',
  'from-blue-600/40 to-indigo-800/40',
  'from-emerald-600/40 to-teal-800/40',
  'from-purple-600/40 to-fuchsia-800/40',
  'from-rose-600/40 to-pink-800/40',
  'from-cyan-600/40 to-sky-800/40',
];

function gradientForId(id: string): string {
  // Simple hash to pick a consistent gradient per event id
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return GRADIENT_PALETTES[Math.abs(hash) % GRADIENT_PALETTES.length];
}

interface EventCardProps {
  event: EventItem;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  onClick: (id: string) => void;
}

export const EventCard: React.FC<EventCardProps> = ({ event, isFavorite, onToggleFavorite, onClick }) => {
  const eventType = event.metadata?.event_type || event.status || '';
  const location = event.metadata?.location;
  const dateLabel = formatDate(event.created_at);

  return (
    <div 
      className="group relative flex flex-col bg-neutral-900/40 backdrop-blur-sm border border-neutral-800/80 rounded-2xl overflow-hidden hover:border-amber-500/40 hover:shadow-xl hover:shadow-amber-500/5 transition-all duration-300 cursor-pointer"
      onClick={() => onClick(event.id)}
    >
      {/* Image / Gradient Placeholder */}
      <div className="relative h-48 w-full overflow-hidden">
        <div className={`h-full w-full bg-gradient-to-br ${gradientForId(event.id)} flex items-center justify-center`}>
          <span className="text-5xl font-bold text-white/30 select-none">
            {(event.name || 'E').charAt(0).toUpperCase()}
          </span>
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-neutral-950 via-transparent to-transparent" />
        
        {/* Badges */}
        {eventType && (
          <div className="absolute top-3 left-3 flex gap-2">
            <Badge className="bg-amber-500/90 text-neutral-950 border-none font-bold uppercase text-[10px] tracking-widest px-2 py-0.5">
              {eventType}
            </Badge>
          </div>
        )}

        {/* Favorite Button */}
        {onToggleFavorite && (
          <button 
            className="absolute top-3 right-3 p-2 rounded-full bg-neutral-950/40 backdrop-blur-md border border-white/10 text-neutral-300 hover:text-amber-400 hover:bg-neutral-900 transition-all z-10 cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(event.id);
            }}
          >
            <Heart className={`h-4 w-4 ${isFavorite ? "fill-amber-400 text-amber-400" : ""}`} />
          </button>
        )}

        <div className="absolute bottom-3 left-3 text-white">
          <div className="flex items-center gap-1.5 text-xs font-medium text-white/90">
            <Calendar className="h-3 w-3 text-amber-400" />
            <span>{dateLabel}</span>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex flex-col flex-1 p-5 space-y-3">
        <div className="flex justify-between items-start gap-2">
          <h3 className="font-bold text-lg leading-tight group-hover:text-amber-400 transition-colors line-clamp-2 text-neutral-100">
            {event.name || 'Untitled Event'}
          </h3>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-neutral-500 opacity-0 group-hover:opacity-100 transition-opacity">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </div>
        
        <p className="text-sm text-neutral-400 line-clamp-2 leading-relaxed">
          {event.description || 'No description yet'}
        </p>

        <div className="pt-2 flex items-center justify-between mt-auto border-t border-neutral-800/40">
          {event.start_time ? (
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              <Clock className="h-3 w-3 text-neutral-500" />
              <span>{formatDate(event.start_time)}</span>
            </div>
          ) : (
            <span className="text-[11px] text-neutral-500">Draft</span>
          )}
          {location && (
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              <MapPin className="h-3 w-3 text-neutral-500" />
              <span className="truncate max-w-[120px]">{location}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
