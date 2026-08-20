import { useState, useEffect, useRef } from 'react';
import { getAuth } from 'firebase/auth';
import { useChatHistory, eventKeys } from './useEvents';
import type { WsAgentMessage, ChatMessage, ContentCard } from '../types/chat';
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
    
    if (!agentPayload.text) return;

    const newAgentMessage: ChatMessage = {
      role: 'agent',
      text: agentPayload.text,
      mediaRefs: agentPayload.media_refs || [],
      timestamp: formatTime()
    };
    
    setMessages(previousMessages => {
      const lastMessage = previousMessages[previousMessages.length - 1];
      if (lastMessage && lastMessage.role === 'agent' && lastMessage.text === newAgentMessage.text) {
        return previousMessages;
      }
      return [...previousMessages, newAgentMessage];
    });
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

  // 2. Fetch Initial History
  const { data: historyData, isLoading: isLoadingHistory } = useChatHistory(sessionInfo?.sessionId || '');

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

  const handleSendMessage = (messageText: string) => {
    const isSocketOpen = websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN;

    if (!messageText.trim() || !isSocketOpen) return;

    const userMessage: ChatMessage = {
      role: 'user',
      text: messageText,
      timestamp: formatTime()
    };

    setMessages(previousMessages => [...previousMessages, userMessage]);
    setIsAgentThinking(true);

    websocketRef.current?.send(JSON.stringify({ text: messageText }));
  };

  return {
    messages,
    contentCards,
    isChatConnected,
    isAgentThinking,
    handleSendMessage,
    sessionInfo,
    setMessages,
    setContentCards,
    isLoading: isFetchingSession || isLoadingHistory,
  };
}
