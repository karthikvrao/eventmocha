import { useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getWorkspaceStatus, getWorkspaceAuthUrl, revokeWorkspaceConsent } from '../lib/api';
import { toast } from 'sonner';

/**
 * Hook to manage Google Workspace connection status and logic.
 * 
 * Handles:
 * 1. Fetching the current consent status (hasConsent).
 * 2. Opening the OAuth popup for connection.
 * 3. Listening for the postMessage signal from the popup.
 * 4. Refreshing the status after a successful connection.
 */
export function useWorkspaceStatus() {
  const queryClient = useQueryClient();
  const [isConnecting, setIsConnecting] = useState(false);

  // Use TanStack Query to manage the status state
  const { data, isLoading } = useQuery({
    queryKey: ['workspace-status'],
    queryFn: getWorkspaceStatus,
    // Keep the status fresh but don't over-fetch
    staleTime: 1000 * 60 * 5, // 5 minutes
    retry: 1,
  });

  /**
   * Opens the Workspace OAuth consent flow in a centered popup.
   */
  const connect = useCallback(async () => {
    if (isConnecting) return;
    
    setIsConnecting(true);
    
    try {
      const url = await getWorkspaceAuthUrl();
      
      // Center the popup on the screen
      const width = 550;
      const height = 650;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      
      const popup = window.open(
        url,
        'eventmocha-workspace-auth',
        `width=${width},height=${height},left=${left},top=${top},status=no,menubar=no,toolbar=no`
      );

      if (!popup) {
        toast.error('Popup blocked. Please enable popups to connect your Google Workspace.');
        setIsConnecting(false);
        return;
      }

      // Heartbeat to detect if user closes popup manually without connecting
      // try/catch suppresses COOP (Cross-Origin-Opener-Policy) console errors
      let intervalId: ReturnType<typeof setInterval>;
      
      const cleanup = () => {
        if (intervalId) clearInterval(intervalId);
        window.removeEventListener('message', handleMessage);
        window.removeEventListener('beforeunload', handleUnload);
        setIsConnecting(false);
      };

      const handleUnload = () => cleanup();

      // Listener for completion/error signals from the popup
      const handleMessage = (event: MessageEvent) => {
        // Only trust messages from our own backend origin
        const backendUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
        try {
          const backendOrigin = new URL(backendUrl).origin;
          if (event.origin !== backendOrigin) return;
        } catch {
          if (event.origin !== 'http://localhost:8000') return;
        }

        const { type, reason } = event.data || {};

        if (type === 'WORKSPACE_CONNECTED') {
          toast.success('Successfully connected to Google Workspace! 🎉');
          // Invalidate the status query to trigger a background refresh
          queryClient.invalidateQueries({ queryKey: ['workspace-status'] });
          cleanup();
        } else if (type === 'WORKSPACE_ERROR') {
          let errorDetail = 'An error occurred during authentication.';
          
          if (reason === 'denied') {
            errorDetail = 'Access was denied. Please grant all requested permissions.';
          } else if (reason === 'partial_consent') {
            errorDetail = 'Incomplete permissions! Please grant all requested access to enable event sync.';
          } else if (reason === 'no_refresh_token') {
            errorDetail = 'Failed to obtain permanent access. Please try again.';
          } else if (reason === 'server_error') {
            errorDetail = 'A server error occurred. Please try again later.';
          }
          
          toast.error(errorDetail);
          cleanup();
        }
      };

      window.addEventListener('message', handleMessage);
      window.addEventListener('beforeunload', handleUnload);

      intervalId = setInterval(() => {
        try {
          if (popup.closed) {
            cleanup();
          }
        } catch {
          // Ignore COOP errors until the popup navigates back to our origin
          // or is closed by the user.
        }
      }, 1000);

    } catch (error) {
      console.error('Workspace connect error:', error);
      toast.error('Failed to initiate connection. Please try again.');
      setIsConnecting(false);
    }
  }, [isConnecting, queryClient]);

  const revoke = useCallback(async () => {
    try {
      await revokeWorkspaceConsent();
      toast.success('Google Workspace disconnected.');
      queryClient.invalidateQueries({ queryKey: ['workspace-status'] });
    } catch (error) {
      console.error('Workspace revoke error:', error);
      toast.error('Failed to disconnect Google Workspace.');
    }
  }, [queryClient]);

  return {
    hasConsent: !!data?.hasConsent,
    isLoading,
    isConnecting,
    connect,
    revoke,
  };
}
