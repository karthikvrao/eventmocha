import React from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../contexts/AuthContext';
import { Logo } from './brand/Logo';
import { Input } from './ui/input';
import { Search, LogOut, ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";

interface NavbarProps {
  eventName?: string;
  showSearch?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({ eventName, showSearch = true }) => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate('/signin');
  };

  return (
    <nav className="sticky top-0 z-40 w-full border-b border-neutral-800/80 bg-neutral-950/80 backdrop-blur-md">
      <div className="max-w-[98%] mx-auto px-4 h-14 flex items-center justify-between gap-4">
        {/* Left: Brand */}
        <div className="flex items-center gap-2 cursor-pointer shrink-0" onClick={() => navigate('/events')}>
          <Logo showText={true} />
        </div>

        {/* Middle: Search or Event Name */}
        <div className="flex-1 flex justify-center overflow-hidden">
          {eventName ? (
            <div className="flex items-center gap-1.5 truncate px-4">
              <span className="text-neutral-400 text-xs font-normal shrink-0">Event /</span>
              <span className="text-sm md:text-base font-bold text-neutral-100 truncate">{eventName}</span>
            </div>
          ) : showSearch && (
            <div className="flex-1 max-w-xl hidden md:flex relative group">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-500 group-focus-within:text-amber-400 transition-colors" />
              <Input 
                placeholder="Search events by name or topic..." 
                className="pl-9 h-9 bg-neutral-900/40 border-neutral-800 focus:border-amber-500/50 transition-all rounded-full text-xs"
              />
            </div>
          )}
        </div>

        {/* Right: User Profile Dropdown */}
        <div className="flex items-center gap-2 shrink-0">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-2 p-1 hover:bg-neutral-800/60 rounded-full transition-all cursor-pointer outline-none border-none bg-transparent">
              <Avatar className="h-8 w-8 border border-neutral-800">
                <AvatarImage src={user?.photoURL || ""} alt={user?.displayName || "User"} />
                <AvatarFallback>
                  {user?.displayName?.[0] || user?.email?.[0] || "U"}
                </AvatarFallback>
              </Avatar>
              <ChevronDown className="h-4 w-4 text-neutral-400" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  <div className="flex flex-col space-y-0.5">
                    <p className="text-xs font-bold text-neutral-200">{user?.displayName || "Profile"}</p>
                    <p className="text-[11px] text-neutral-500 truncate">{user?.email}</p>
                  </div>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-red-400 hover:bg-red-500/10 hover:text-red-300" onClick={handleSignOut}>
                <LogOut className="mr-2 h-3.5 w-3.5" />
                <span>Sign Out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </nav>
  );
};
