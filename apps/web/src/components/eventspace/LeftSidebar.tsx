import React from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Calendar,
  History
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import { useNavigate } from 'react-router';
import { 
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import { useEvents } from '../../hooks/useEvents';

interface LeftSidebarProps {
  isCollapsed: boolean;
  width?: number;
  isResizing?: boolean;
  onMouseDown?: (e: React.MouseEvent) => void;
  onToggle: () => void;
  onNewEvent: () => void;
  activeEventId?: string;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({ 
  isCollapsed, 
  width = 256,
  isResizing = false,
  onMouseDown,
  onToggle, 
  onNewEvent,
  activeEventId 
}) => {
  const navigate = useNavigate();
  const { data: eventsData, isLoading: isLoadingEvents } = useEvents();
  const recentEvents = eventsData?.items || [];

  return (
    <TooltipProvider delay={0}>
      <aside 
        style={{ width: isCollapsed ? 64 : width }}
        className={cn(
          "border-r border-neutral-800/80 bg-neutral-950/40 backdrop-blur-md flex flex-col relative z-40",
          !isResizing && "transition-[width] duration-300",
          isCollapsed ? "w-16" : ""
        )}
      >
        {/* Resize Handle */}
        {!isCollapsed && (
          <div 
            className="absolute top-0 right-0 w-1 h-full cursor-col-resize z-50 hover:bg-amber-500/20 transition-colors"
            onMouseDown={onMouseDown}
          />
        )}

        {/* Toggle Button */}
        <Button 
          variant="secondary" 
          size="icon" 
          className="absolute -right-3 top-20 h-6 w-6 rounded-full border border-neutral-800 shadow-md z-50 bg-neutral-900 hover:bg-neutral-800 text-neutral-300"
          onClick={onToggle}
        >
          {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronLeft className="h-3 w-3" />}
        </Button>

        <div className="flex-1 py-6 flex flex-col gap-8 overflow-y-auto">
          {/* Quick Links */}
          <div className="px-4">
            {!isCollapsed && (
              <h2 className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-4 px-2">
                Quick Links
              </h2>
            )}
            <Tooltip>
              <TooltipTrigger asChild onClick={() => navigate('/events')}>
                <Button 
                  title="All Events"
                  variant="ghost" 
                  className={cn(
                    "w-full justify-start gap-3 text-sm font-medium hover:bg-amber-500/10 hover:text-amber-400 transition-all duration-200 group rounded-xl",
                    isCollapsed ? "px-2 justify-center" : "px-4"
                  )}
                >
                  <Calendar className="h-4 w-4 shrink-0 transition-transform group-hover:scale-110" />
                  {!isCollapsed && <span>All Events</span>}
                </Button>
              </TooltipTrigger>
              {isCollapsed && (
                <TooltipContent side="right">
                  All Events
                </TooltipContent>
              )}
            </Tooltip>
          </div>

          {/* Recent Events */}
          <div className="px-4">
            {!isCollapsed && (
              <h2 className="text-[10px] font-bold text-neutral-500 uppercase tracking-[0.2em] mb-4 px-2 flex items-center gap-2">
                <History className="h-3 w-3" />
                Recent Events
              </h2>
            )}
            <div className="space-y-1">
              {isLoadingEvents ? (
                <div className="text-xs text-neutral-500 px-4">Loading...</div>
              ) : recentEvents.length > 0 ? (
                recentEvents.map((event) => {
                  const isActive = event.id === activeEventId;
                  return (
                    <Tooltip key={event.id}>
                      <TooltipTrigger asChild onClick={() => navigate(`/events/${event.id}`)}>
                        <Button 
                          title={event.name || 'Untitled Event'}
                          variant="ghost" 
                          className={cn(
                            "w-full justify-start text-sm transition-all duration-200 group text-left rounded-xl",
                            isCollapsed ? "px-2 justify-center" : "px-4",
                            isActive 
                              ? "bg-amber-500/10 text-amber-400 font-bold shadow-sm" 
                              : "font-medium text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900"
                          )}
                        >
                          {isCollapsed ? (
                            <span className="w-6 h-6 rounded-lg bg-neutral-900 border border-neutral-800 flex items-center justify-center text-[10px] font-bold text-amber-400">
                              {event.name?.charAt(0) || 'E'}
                            </span>
                          ) : (
                            <span className="truncate">{event.name || 'Untitled Event'}</span>
                          )}
                          {!isCollapsed && isActive && (
                            <div className="ml-auto w-1.5 h-1.5 rounded-full bg-amber-400" />
                          )}
                        </Button>
                      </TooltipTrigger>
                      {isCollapsed && (
                        <TooltipContent side="right">
                          {event.name || 'Untitled Event'}
                        </TooltipContent>
                      )}
                    </Tooltip>
                  );
                })
              ) : (
                <div className="text-xs text-neutral-500 px-4">No recent events</div>
              )}
            </div>
          </div>
        </div>

        {/* New Event Button at bottom */}
        <div className="p-4 border-t border-neutral-800/80 bg-neutral-950/60 flex justify-center">
          <Tooltip>
            <TooltipTrigger asChild onClick={onNewEvent}>
              <Button 
                title="New Event"
                className={cn(
                  "bg-amber-500 hover:bg-amber-400 text-neutral-950 shadow-lg shadow-amber-500/10 transition-all duration-300 group w-full font-bold",
                  isCollapsed ? "w-10 h-10 rounded-xl p-0 shrink-0" : "h-11 px-4 gap-2 rounded-xl"
                )}
              >
                <Plus className={cn("h-4 w-4 transition-transform group-hover:rotate-90", !isCollapsed && "shrink-0")} />
                {!isCollapsed && <span>New Event</span>}
              </Button>
            </TooltipTrigger>
            {isCollapsed && (
              <TooltipContent side="right">
                New Event
              </TooltipContent>
            )}
          </Tooltip>
        </div>
      </aside>
    </TooltipProvider>
  );
};
