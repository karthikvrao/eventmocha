import { useState, useEffect, useRef, useCallback } from 'react';
import { getAuth } from 'firebase/auth';
import { useChatHistory, useEventMedia, eventKeys } from './useEvents';
import type { WsAgentMessage, ChatMessage, ContentCard, MediaRef } from '../types/chat';
import { ASSET_TYPES } from '../types/chat';
import { useQueryClient } from '@tanstack/react-query';
import { formatTime } from '../lib/utils';

export function useEventSession(eventId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [contentCards, setContentCards] = useState<ContentCard[]>([]);
  const [isChatConnected, setIsChatConnected] = useState(false);
  const [isAgentThinking, setIsAgentThinking] = useState(false);
  const [sessionInfo, setSessionInfo] = useState<{ userId: string; sessionId: string } | null>(null);
  const [isFetchingSession, setIsFetchingSession] = useState(false);
  const queryClient = useQueryClient();
  
  const websocketRef = useRef<WebSocket | null>(null);

  // Reset messages and cards when session changes
  useEffect(() => {
    setMessages([]);
    setContentCards([]);
  }, [sessionInfo?.sessionId]);

  const handleAgentResponse = (agentPayload: WsAgentMessage) => {
    setIsAgentThinking(false);
    
    if (agentPayload.text) {
      const newAgentMessage: ChatMessage = {
        role: 'agent',
        text: agentPayload.text,
        mediaRefs: agentPayload.media_refs || [],
        workspaceResults: agentPayload.workspace_results || [],
        timestamp: formatTime(),
      };
      
      setMessages(previousMessages => {
        const lastMessage = previousMessages[previousMessages.length - 1];
        if (lastMessage && lastMessage.role === 'agent' && lastMessage.text === newAgentMessage.text) {
          const noExtraData = (!newAgentMessage.mediaRefs || newAgentMessage.mediaRefs.length === 0) &&
                              (!newAgentMessage.workspaceResults || newAgentMessage.workspaceResults.length === 0) &&
                              (!lastMessage.mediaRefs || lastMessage.mediaRefs.length === 0) &&
                              (!lastMessage.workspaceResults || lastMessage.workspaceResults.length === 0);
          if (noExtraData) {
            console.log("[useEventSession] Skipping duplicate agent message:", newAgentMessage.text);
            return previousMessages;
          }
        }
        return [...previousMessages, newAgentMessage];
      });
    }

    // Hydrate real-time media assets into content cards gallery
    if (agentPayload.media_refs && agentPayload.media_refs.length > 0) {
      const batchTimestamp = new Date().toISOString();
      const newCards: ContentCard[] = agentPayload.media_refs.map((mediaRef) => ({
        id: mediaRef.asset_id,
        title: mediaRef.title || `Generated ${mediaRef.asset_type === ASSET_TYPES.IMAGE ? 'Image' : 'Video'}`,
        asset_type: mediaRef.asset_type,
        content_category: mediaRef.content_category || (mediaRef.asset_type === ASSET_TYPES.VIDEO ? 'video' : 'poster'),
        public_url: mediaRef.url,
        thumbnail_url: mediaRef.thumbnail_url,
        html_content: mediaRef.html_content || agentPayload.html_content,
        subject: mediaRef.subject,
        created_at: batchTimestamp,
      }));

      setContentCards(previousCards => {
        const existingIds = new Set(previousCards.map(cardItem => cardItem.id));
        const uniqueNewCards = newCards.filter(cardItem => !existingIds.has(cardItem.id));
        return [...previousCards, ...uniqueNewCards];
      });
    }
  };

  // 1. Determine Session ID by fetching from the backend
  useEffect(() => {
    const firebaseAuth = getAuth();
    let isCancelled = false;

    const unsubscribe = firebaseAuth.onAuthStateChanged(async (currentUser) => {
      if (!currentUser || !eventId) {
        setSessionInfo(null);
        return;
      }

      try {
        setIsFetchingSession(true);
        const authToken = await currentUser.getIdToken();
        const apiBaseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
        const response = await fetch(
          `${apiBaseUrl}/api/events/${eventId}/session`,
          { headers: { Authorization: `Bearer ${authToken}` } }
        );
        if (!response.ok) {
          console.error('Failed to fetch session info:', response.status);
          return;
        }
        const sessionRecord = await response.json();
        if (!isCancelled) {
          setSessionInfo({ userId: currentUser.uid, sessionId: sessionRecord.session_id });
        }
      } catch (errorDetail) {
        console.error('Error fetching session info:', errorDetail);
      } finally {
        if (!isCancelled) {
          setIsFetchingSession(false);
        }
      }
    });

    return () => {
      isCancelled = true;
      unsubscribe();
    };
  }, [eventId]);

  // 2. Fetch Initial History & Media
  const { data: historyData, isLoading: isLoadingHistory } = useChatHistory(sessionInfo?.sessionId || '');
  const { data: mediaData, isLoading: isLoadingMedia } = useEventMedia(eventId, sessionInfo?.sessionId || '');

  useEffect(() => {
    if (historyData?.messages && Array.isArray(historyData.messages)) {
      const formattedHistory: ChatMessage[] = historyData.messages.map((historyItem: any) => ({
        role: historyItem.role === 'assistant' ? 'agent' : historyItem.role,
        text: historyItem.text,
        mediaRefs: historyItem.media_refs || [],
        timestamp: formatTime(historyItem.timestamp ? historyItem.timestamp : Date.now()),
      }));
      setMessages(formattedHistory);
    }
  }, [historyData]);

  useEffect(() => {
    if (mediaData?.media_assets && Array.isArray(mediaData.media_assets)) {
      // Sort content cards chronologically (ascending)
      const sortedMedia = [...(mediaData.media_assets as ContentCard[])].sort(
        (cardA, cardB) => new Date(cardA.created_at).getTime() - new Date(cardB.created_at).getTime()
      );
      setContentCards(sortedMedia);
    }
  }, [mediaData]);

  // 3. WebSocket Connection for interactive text mode
  useEffect(() => {
    if (!sessionInfo || !eventId) return;

    let ws: WebSocket;
    let reconnectTimeout: ReturnType<typeof setTimeout>;
    let reconnectAttempts = 0;
    const maxReconnectDelayMs = 30000;
    let isActive = true;

    const connectWebSocket = async () => {
      try {
        const firebaseAuth = getAuth();
        const authToken = await firebaseAuth.currentUser?.getIdToken();
        if (!authToken || !isActive) return;

        const userTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const apiBaseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
        const wsUrl = `${apiBaseUrl?.replace('http', 'ws')}/api/chat/ws/${eventId}/${sessionInfo.userId}/${sessionInfo.sessionId}?token=${authToken}&timezone=${encodeURIComponent(userTimezone)}`;
        ws = new WebSocket(wsUrl);
        websocketRef.current = ws;

        ws.onopen = () => {
          setIsChatConnected(true);
          reconnectAttempts = 0;
        };

        ws.onmessage = (eventMessage) => {
          try {
            const agentPayload = JSON.parse(eventMessage.data) as WsAgentMessage;
            
            if (agentPayload.type === 'error') {
              setIsAgentThinking(false);
              console.error('Agent error received:', agentPayload.text);
              return;
            }

            if (agentPayload.type === 'state_update') {
              // Trigger a refetch of the event details (e.g. name, type)
              queryClient.invalidateQueries({ queryKey: eventKeys.detail(eventId) });
              return;
            }
            
            if (agentPayload.type === 'message') {
              handleAgentResponse(agentPayload);
            }
          } catch (parseError) {
            console.error('Failed to parse WebSocket message', parseError);
          }
        };

        ws.onclose = () => {
          setIsChatConnected(false);
          const delayMs = Math.min(1000 * Math.pow(2, reconnectAttempts), maxReconnectDelayMs);
          reconnectAttempts += 1;
          reconnectTimeout = setTimeout(connectWebSocket, delayMs);
        };
      } catch (connectError) {
        console.error('WebSocket connection initialization failed', connectError);
        const delayMs = Math.min(1000 * Math.pow(2, reconnectAttempts), maxReconnectDelayMs);
        reconnectAttempts += 1;
        reconnectTimeout = setTimeout(connectWebSocket, delayMs);
      }
    };

    connectWebSocket();

    return () => {
      isActive = false;
      clearTimeout(reconnectTimeout);
      if (ws) {
        ws.onmessage = null;
        ws.onclose = null;
        ws.close();
      }
    };
  }, [sessionInfo, eventId]);

  const handleSendMessage = async (messageText: string, attachedFiles?: File[]) => {
    const isSocketOpen = websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN;

    if ((!messageText.trim() && (!attachedFiles || attachedFiles.length === 0)) || !isSocketOpen) return;

    // Build local preview media refs for immediate rendering in user message bubble
    const localPreviews: MediaRef[] = (attachedFiles || [])
      .filter(fileItem => fileItem.type.startsWith('image/'))
      .map(fileItem => ({
        asset_id: `local-${Math.random().toString(36).slice(2, 9)}`,
        url: URL.createObjectURL(fileItem),
        thumbnail_url: URL.createObjectURL(fileItem),
        mime_type: fileItem.type,
        asset_type: ASSET_TYPES.IMAGE,
      }));

    const userMessage: ChatMessage = {
      role: 'user',
      text: messageText,
      mediaRefs: localPreviews.length > 0 ? localPreviews : undefined,
      timestamp: formatTime()
    };

    setMessages(previousMessages => [...previousMessages, userMessage]);
    setIsAgentThinking(true);

    // Upload files to storage and collect GCS / local URIs
    const uploadedImageUrls: string[] = [];
    if (attachedFiles && attachedFiles.length > 0 && sessionInfo) {
      const firebaseAuth = getAuth();
      const authToken = await firebaseAuth.currentUser?.getIdToken();

      if (!authToken) {
        console.error('No auth token for file upload');
        return;
      }

      const apiBaseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
      const bucketName = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET;

      for (const fileItem of attachedFiles) {
        try {
          // 1. Get signed upload URL from backend
          const queryParams = new URLSearchParams({
            event_id: eventId,
            session_id: sessionInfo.sessionId,
            object_name: fileItem.name,
            content_type: fileItem.type,
          });

          const signedResponse = await fetch(`${apiBaseUrl}/api/media/signed-url?${queryParams}`, {
            headers: { Authorization: `Bearer ${authToken}` },
          });

          if (!signedResponse.ok) {
            console.error('Failed to get signed URL:', signedResponse.status);
            continue;
          }

          const { signed_url, dest_path } = await signedResponse.json();

          // 2. Upload the file binary
          await fetch(signed_url, {
            method: 'PUT',
            headers: { 'Content-Type': fileItem.type },
            body: fileItem,
          });

          // 3. Construct storage URI
          const storageUri = bucketName ? `gs://${bucketName}/${dest_path}` : `local://${dest_path}`;
          uploadedImageUrls.push(storageUri);

          // 4. Record uploaded media asset in Firestore
          await fetch(`${apiBaseUrl}/api/events/${eventId}/media`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${authToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              session_id: sessionInfo.sessionId,
              gcs_path: storageUri,
              asset_type: fileItem.type.startsWith('image/') ? ASSET_TYPES.IMAGE : ASSET_TYPES.DOCUMENT,
              mime_type: fileItem.type,
              title: fileItem.name,
            }),
          });
        } catch (uploadError) {
          console.error(`Failed to upload ${fileItem.name}:`, uploadError);
        }
      }
    }

    const payload: Record<string, unknown> = { text: messageText };
    if (uploadedImageUrls.length > 0) {
      payload.image_urls = uploadedImageUrls;
    }

    websocketRef.current?.send(JSON.stringify(payload));
  };

  const handleRetryAction = useCallback((action: string) => {
    const formattedAction = action.replace(/_/g, ' ');
    handleSendMessage(`Please retry: ${formattedAction}`);
  }, [handleSendMessage]);

  return {
    messages,
    contentCards,
    isChatConnected,
    isAgentThinking,
    handleSendMessage,
    handleRetryAction,
    sessionInfo,
    setMessages,
    setContentCards,
    isLoading: isFetchingSession || isLoadingHistory || isLoadingMedia,
  };
}
