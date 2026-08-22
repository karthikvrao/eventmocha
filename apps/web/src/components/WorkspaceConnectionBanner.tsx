import React, { useState, useEffect } from 'react';
import { X, Info } from "lucide-react";
import { Button } from './ui/button';
import { useWorkspaceStatus } from '@/hooks/useWorkspaceStatus';
import { WorkspacePermissionsModal } from './WorkspacePermissionsModal';
import { GoogleIcon } from './icons/GoogleIcon';

export const WorkspaceConnectionBanner: React.FC = () => {
  const { hasConsent, isLoading, connect, isConnecting, revoke } = useWorkspaceStatus();
  const [isVisible, setIsVisible] = useState(false);
  const [isInfoModalOpen, setIsInfoModalOpen] = useState(false);

  useEffect(() => {
    // Wait for loading to finish before deciding to show/hide the banner
    if (isLoading) return;

    // Show banner only if user hasn't connected and hasn't dismissed it in THIS session
    const isDismissed = sessionStorage.getItem('workspace-banner-dismissed');
    if (hasConsent === false && !isDismissed) {
      setIsVisible(true);
    } else {
      setIsVisible(false);
    }
  }, [hasConsent, isLoading]);

  const handleDismiss = () => {
    setIsVisible(false);
    sessionStorage.setItem('workspace-banner-dismissed', 'true');
  };

  if (!isVisible) return null;

  return (
    <>
      <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 w-full max-w-xl px-4 pointer-events-none">
        <div className="pointer-events-auto flex items-center justify-between gap-3.5 p-2 pl-4 pr-2 rounded-full 
          bg-neutral-950/90 backdrop-blur-xl border border-neutral-800 shadow-2xl ring-1 ring-amber-500/20 animate-in fade-in slide-in-from-top-4 duration-300">
          
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex-shrink-0 w-8 h-8 rounded-full bg-neutral-900 flex items-center justify-center border border-neutral-800">
              <GoogleIcon className="w-4 h-4" />
            </div>
            <p className="text-xs font-medium text-neutral-200 truncate">
              Connect Google Workspace for AI drafting & sync
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsInfoModalOpen(true)}
              className="w-7 h-7 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 transition-colors"
              title="View permissions info"
            >
              <Info className="w-3.5 h-3.5" />
            </Button>

            <Button
              size="sm"
              onClick={connect}
              disabled={isConnecting}
              className="h-7 rounded-full px-3 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-semibold text-xs transition-all active:scale-95 disabled:opacity-50"
            >
              {isConnecting ? 'Connecting...' : 'Connect'}
            </Button>
            
            <button
              onClick={handleDismiss}
              className="p-1.5 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <WorkspacePermissionsModal 
        isOpen={isInfoModalOpen} 
        onOpenChange={setIsInfoModalOpen}
        hasConsent={hasConsent}
        onDisconnect={revoke}
      />
    </>
  );
};
