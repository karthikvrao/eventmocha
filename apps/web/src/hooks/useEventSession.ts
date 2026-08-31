import { useState, useEffect, useRef, useCallback } from 'react';
import { getAuth } from 'firebase/auth';
import { useChatHistory, useEventMedia, eventKeys } from './useEvents';
import { ASSET_TYPES, type WsAgentMessage, type ChatMessage, type ContentCard, type MediaRef } from '../types/chat';
import { useQueryClient } from '@tanstack/react-query';
import { useVoiceStream } from './useVoiceStream';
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

  // Reset messages and cards when session changes (e.g. event changes)
  useEffect(() => {
    setMessages([]);
    setContentCards([]);
  }, [sessionInfo?.sessionId]);

  const handleAgentResponse = useCallback((agentPayload: WsAgentMessage) => {
    setIsAgentThinking(false);
    console.log("[useEventSession] handleAgentResponse received payload:", {
      textLength: agentPayload.text?.length,
      mediaCount: agentPayload.media_refs?.length || 0,
      workspaceCount: agentPayload.workspace_results?.length || 0,
      payload: agentPayload,
    });
    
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
        root_asset_id: mediaRef.root_asset_id,
        parent_asset_id: mediaRef.parent_asset_id,
        version: mediaRef.version,
        revision_notes: mediaRef.revision_notes,
      }));

      setContentCards(previousCards => {
        const existingIds = new Set(previousCards.map(cardItem => cardItem.id));
        const uniqueNewCards = newCards.filter(cardItem => !existingIds.has(cardItem.id));
        return [...previousCards, ...uniqueNewCards];
      });
    }
  }, []);

  // Live voice streaming state
  const [audioTranscript, setAudioTranscript] = useState<{ text: string; role: 'user' | 'agent' } | null>(null);
  const accumulatedUserTranscriptRef = useRef<string>('');
  const accumulatedAgentTranscriptRef = useRef<string>('');

  const voiceStream = useVoiceStream({
    eventId,
    userId: sessionInfo?.userId || '',
    sessionId: sessionInfo?.sessionId || '',
    onTranscript: (incomingText, speechRole) => {
      if (speechRole === 'user') {
        // 1. If agent was previously speaking, commit agent's accumulated transcript as an Agent message
        const pendingAgentText = accumulatedAgentTranscriptRef.current.trim();
        if (pendingAgentText) {
          accumulatedAgentTranscriptRef.current = '';
          setMessages(previousMessages => {
            const lastMessage = previousMessages[previousMessages.length - 1];
            if (lastMessage && lastMessage.role === 'agent' && lastMessage.text === pendingAgentText) {
              return previousMessages;
            }
            return [
              ...previousMessages,
              {
                role: 'agent',
                text: pendingAgentText,
                timestamp: formatTime(),
              }
            ];
          });
        }

        // 2. Update user transcript: replace if cumulative hypothesis update, or append if distinct sentence
        const previousUserText = accumulatedUserTranscriptRef.current.trim();
        const cleanIncoming = incomingText.trim();
        
        if (!previousUserText || cleanIncoming.toLowerCase().startsWith(previousUserText.toLowerCase())) {
          accumulatedUserTranscriptRef.current = cleanIncoming;
        } else if (previousUserText.toLowerCase().endsWith(cleanIncoming.toLowerCase())) {
          // Already contains incoming text, no-op
        } else {
          // Additional sentence in the same turn
          accumulatedUserTranscriptRef.current = `${previousUserText} ${cleanIncoming}`;
        }
        
        setAudioTranscript({ text: accumulatedUserTranscriptRef.current, role: 'user' });
        setIsAgentThinking(true);
      } else if (speechRole === 'agent') {
        // 1. If user was previously speaking, commit user's accumulated transcript as a User message
        const pendingUserText = accumulatedUserTranscriptRef.current.trim();
        if (pendingUserText) {
          accumulatedUserTranscriptRef.current = '';
          setMessages(previousMessages => {
            const lastMessage = previousMessages[previousMessages.length - 1];
            if (lastMessage && lastMessage.role === 'user' && lastMessage.text === pendingUserText) {
              return previousMessages;
            }
            return [
              ...previousMessages,
              {
                role: 'user',
                text: pendingUserText,
                timestamp: formatTime(),
              }
            ];
          });
        }

        // 2. Update agent transcript buffer: replace if cumulative update, or append if delta
        const previousAgentText = accumulatedAgentTranscriptRef.current.trim();
        const cleanIncoming = incomingText.trim();

        if (!previousAgentText || cleanIncoming.toLowerCase().startsWith(previousAgentText.toLowerCase())) {
          accumulatedAgentTranscriptRef.current = cleanIncoming;
        } else if (previousAgentText.toLowerCase().endsWith(cleanIncoming.toLowerCase())) {
          // Already contains incoming text, no-op
        } else {
          accumulatedAgentTranscriptRef.current = `${previousAgentText} ${cleanIncoming}`;
        }

        setAudioTranscript({ text: accumulatedAgentTranscriptRef.current, role: 'agent' });
        setIsAgentThinking(false);
      }
    },
    onResponse: (responsePayload) => {
      setIsAgentThinking(false);
      // 1. Commit any remaining user utterance if not yet committed
      const pendingUserText = accumulatedUserTranscriptRef.current.trim();
      if (pendingUserText) {
        accumulatedUserTranscriptRef.current = '';
        setMessages(previousMessages => {
          const lastMessage = previousMessages[previousMessages.length - 1];
          if (lastMessage && lastMessage.role === 'user' && lastMessage.text === pendingUserText) {
            return previousMessages;
          }
          return [
            ...previousMessages,
            {
              role: 'user',
              text: pendingUserText,
              timestamp: formatTime(),
            }
          ];
        });
      }

      // 2. Determine final agent response text and commit
      const finalAgentText = (responsePayload.text || accumulatedAgentTranscriptRef.current || '').trim();
      accumulatedAgentTranscriptRef.current = '';
      setAudioTranscript(null);

      const hasMedia = responsePayload.media_refs && responsePayload.media_refs.length > 0;
      const hasWorkspace = responsePayload.workspace_results && responsePayload.workspace_results.length > 0;

      if (finalAgentText || hasMedia || hasWorkspace) {
        handleAgentResponse({
          ...responsePayload,
          text: finalAgentText,
        });
      }
    },
    onStateUpdate: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.detail(eventId) });
    },
    onError: (errorMessage) => {
      setIsAgentThinking(false);
      alert(errorMessage);
    },
  });

  const toggleVoiceMode = useCallback(() => {
    console.log("[useEventSession] toggleVoiceMode called. Current isActive:", voiceStream.isActive);
    if (voiceStream.isActive) {
      console.log("[useEventSession] Stopping voice mode...");
      voiceStream.stopVoice();
    } else {
      console.log("[useEventSession] Starting voice mode...");
      voiceStream.startVoice();
    }
  }, [voiceStream]);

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
          console.log("[useEventSession] Session info fetched successfully:", sessionRecord);
          setSessionInfo({ userId: currentUser.uid, sessionId: sessionRecord.session_id });
        }
      } catch (errorDetail) {
        console.error('[useEventSession] Error fetching session info:', errorDetail);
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
      // Input is usually chronological from backend, so we append
      // If backend history is reversed, we'd .reverse() it here
      const formattedHistory: ChatMessage[] = historyData.messages.map((historyItem: any) => ({
        role: historyItem.role === 'assistant' ? 'agent' : historyItem.role,
        text: historyItem.text,
        mediaRefs: historyItem.media_refs || [],
        workspaceResults: historyItem.workspace_results || [],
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
    if (!sessionInfo || !eventId || voiceStream.isActive) return;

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
            
            // "thinking" is sent immediately when the agent starts processing,
            // before potentially long image generation completes.
            if (agentPayload.type === 'error') {
              setIsAgentThinking(false);
              // Handle as alert for immediate user feedback
              alert(agentPayload.text || "Oops! I encountered an error. Please try again.");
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
  }, [eventId, sessionInfo, handleAgentResponse, queryClient, voiceStream.isActive]);

  const handleSendMessage = async (
    messageText: string,
    attachedFiles?: File[],
    selectedAssetIds?: string[],
  ) => {
    const isTextWsOpen = websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN;
    const isVoiceActive = voiceStream.isActive;

    if (
      (!messageText.trim() && (!attachedFiles || attachedFiles.length === 0) && (!selectedAssetIds || selectedAssetIds.length === 0)) ||
      (!isTextWsOpen && !isVoiceActive)
    ) return;

    // Reset transcript accumulators when sending a new message
    accumulatedUserTranscriptRef.current = '';
    accumulatedAgentTranscriptRef.current = '';
    setAudioTranscript(null);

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

    // Upload files to storage and collect storage URIs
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

          await fetch(signed_url, {
            method: 'PUT',
            headers: { 'Content-Type': fileItem.type },
            body: fileItem,
          });

          const storageUri = bucketName ? `gs://${bucketName}/${dest_path}` : `local://${dest_path}`;
          uploadedImageUrls.push(storageUri);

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

    // Send the message (with optional image URIs & selected assets) over the active WebSocket
    if (isVoiceActive) {
      voiceStream.sendTextMessage(messageText, uploadedImageUrls, selectedAssetIds);
    } else if (websocketRef.current) {
      const payload: Record<string, unknown> = { text: messageText };
      if (uploadedImageUrls.length > 0) {
        payload.image_urls = uploadedImageUrls;
      }
      if (selectedAssetIds && selectedAssetIds.length > 0) {
        payload.selected_asset_ids = selectedAssetIds;
      }
      websocketRef.current.send(JSON.stringify(payload));
    }
  };

  /**
   * Retries a failed Workspace action by sending a directed instruction to the agent.
   */
  const handleRetryAction = useCallback((action: string) => {
    const isTextWsOpen = websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN;
    const isVoiceActive = voiceStream.isActive;

    if (!isTextWsOpen && !isVoiceActive) return;
    
    const retryText = `Please retry the action: ${action.replace(/_/g, ' ')}`;
    
    // Add optimistic user message
    const userMessage: ChatMessage = {
      role: 'user',
      text: retryText,
      timestamp: formatTime()
    };
    setMessages(previousMessages => [...previousMessages, userMessage]);
    setIsAgentThinking(true);
    
    if (isVoiceActive) {
      voiceStream.sendTextMessage(retryText);
    } else if (websocketRef.current) {
      websocketRef.current.send(JSON.stringify({ text: retryText }));
    }
  }, [voiceStream]);

  return {
    messages,
    contentCards,
    isChatConnected: voiceStream.isActive ? !voiceStream.isConnecting : isChatConnected,
    isAgentThinking,
    handleSendMessage,
    handleRetryAction,
    sessionInfo,
    setMessages,
    setContentCards,
    isLoading: isFetchingSession || isLoadingHistory || isLoadingMedia,
    isVoiceActive: voiceStream.isActive,
    isVoiceConnecting: voiceStream.isConnecting,
    audioTranscript,
    toggleVoiceMode,
    micAnalyser: voiceStream.micAnalyser,
    playbackAnalyser: voiceStream.playbackAnalyser,
    isMuted: voiceStream.isMuted,
    toggleMute: voiceStream.toggleMute,
  };
}
