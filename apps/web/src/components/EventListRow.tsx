import React from 'react';
import { Heart, Calendar, MoreHorizontal, ArrowRight } from 'lucide-react';
import type { EventItem } from '../hooks/useEvents';
import { Button } from './ui/button';
import { Badge } from './ui/badge';

/**
 * Formats an ISO date string into a short human-readable format.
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

interface EventListRowProps {
  event: EventItem;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  onClick: (id: string) => void;
}

export const EventListRow: React.FC<EventListRowProps> = ({ event, isFavorite, onToggleFavorite, onClick }) => {
  const eventType = event.metadata?.event_type || event.status || '';

  return (
    <div 
      className="group flex items-center gap-6 p-4 border-b border-neutral-800/60 hover:bg-neutral-900/50 transition-colors cursor-pointer"
      onClick={() => onClick(event.id)}
    >
      {/* Mini Gradient Placeholder */}
      <div className="h-12 w-12 rounded-xl overflow-hidden shrink-0 border border-neutral-800 bg-gradient-to-br from-amber-500/20 to-orange-500/10 flex items-center justify-center">
        <span className="text-lg font-bold text-amber-400 select-none">
          {(event.name || 'E').charAt(0).toUpperCase()}
        </span>
      </div>

      {/* Event Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-3">
          <h4 className="font-semibold text-base truncate group-hover:text-amber-400 transition-colors text-neutral-100">
            {event.name || 'Untitled Event'}
          </h4>
          {eventType && (
            <Badge variant="outline" className="h-5 text-[10px] tracking-widest font-bold uppercase opacity-80">
              {eventType}
            </Badge>
          )}
        </div>
      </div>

      {/* Date Created */}
      <div className="flex items-center gap-2 text-sm text-neutral-400 w-40 hidden sm:flex">
        <Calendar className="h-4 w-4 text-neutral-500" />
        <span>{formatDate(event.created_at)}</span>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 shrink-0">
        {onToggleFavorite && (
          <Button 
            variant="ghost" 
            size="icon" 
            className="h-8 w-8 hover:bg-neutral-800 text-neutral-400 hover:text-amber-400"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(event.id);
            }}
          >
            <Heart className={`h-4 w-4 ${isFavorite ? "fill-amber-400 text-amber-400" : ""}`} />
          </Button>
        )}
        <Button variant="ghost" size="icon" className="h-8 w-8 text-neutral-500 hover:text-neutral-200">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
        <ArrowRight className="h-4 w-4 text-neutral-500 group-hover:text-amber-400 group-hover:translate-x-1 transition-all" />
      </div>
    </div>
  );
};
