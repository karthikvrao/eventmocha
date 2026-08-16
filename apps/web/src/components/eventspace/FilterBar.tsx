import React from 'react';
import { 
  LayoutGrid, 
  Heart, 
  Mail, 
  Image as ImageIcon, 
  Video 
} from 'lucide-react';
import { Button } from '../ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import { cn } from '../../lib/utils';

interface FilterBarProps {
  activeFilter: string;
  onFilterChange: (filter: string) => void;
}

const filters = [
  { id: 'all', label: 'All', icon: LayoutGrid },
  { id: 'favorites', label: 'Favorites', icon: Heart },
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'images', label: 'Images', icon: ImageIcon },
  { id: 'videos', label: 'Videos', icon: Video },
];

export const FilterBar: React.FC<FilterBarProps> = ({ activeFilter, onFilterChange }) => {
  return (
    <div className="h-12 border-b border-neutral-800/80 flex items-center pr-6 justify-end gap-2 bg-neutral-950/50 backdrop-blur-sm">
      <TooltipProvider>
        {filters.map((filter) => {
          const Icon = filter.icon;
          const isActive = activeFilter === filter.id;
          
          return (
            <Tooltip key={filter.id}>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-9 w-9 rounded-xl transition-all duration-200",
                    isActive 
                      ? "bg-amber-500/10 text-amber-400 shadow-inner shadow-amber-500/10" 
                      : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/60"
                  )}
                  onClick={() => onFilterChange(filter.id)}
                >
                  <Icon className={cn("h-4 w-4", isActive && "fill-current/10")} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <p>{filter.label}</p>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </TooltipProvider>
    </div>
  );
};
