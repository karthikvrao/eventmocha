/**
 * TanStack Query hooks for event and session API operations.
 *
 * Acts as the frontend "store" for server state — handles caching,
 * refetching, loading states, and optimistic updates automatically.
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiPost } from '../lib/api';

// Types matching backend data schemas
export interface EventMetadata {
  target_audience?: string;
  key_highlights?: string[];
  speakers?: string[];
  agenda_items?: string[];
  location?: string;
  contact_info?: string;
  theme?: string;
  specific_title?: string;
  tagline?: string;
  logo_urls?: Record<string, string>;
  hosts?: string[];
  specific_content_types?: string[];
  event_type?: string;
  mode?: string;
}

export interface EventItem {
  id: string;
  name?: string;
  description?: string;
  start_time?: string;
  end_time?: string;
  created_by?: string;
  updated_by?: string;
  status?: string;
  metadata?: EventMetadata;
  created_at?: string;
  updated_at?: string;
}

export interface PaginatedEventsResponse {
  items: EventItem[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface InitChatResponse {
  event_id: string;
  session_id: string;
}

export interface CreateEventPayload {
  name: string;
  description?: string;
  event_type?: string;
}

// Centralized Query Keys for cache invalidation
export const eventKeys = {
  all: ['events'] as const,
  list: (page: number, pageSize: number) => [...eventKeys.all, 'list', page, pageSize] as const,
  detail: (eventId: string) => [...eventKeys.all, 'detail', eventId] as const,
  media: (eventId: string, sessionId?: string) => [...eventKeys.all, 'media', eventId, sessionId] as const,
  chat: (sessionId?: string) => ['chat', sessionId] as const,
};

/**
 * Fetch the authenticated user's events list with pagination.
 */
export function useEvents(pageNumber = 1, pageSize = 50) {
  return useQuery<PaginatedEventsResponse>({
    queryKey: eventKeys.list(pageNumber, pageSize),
    queryFn: () => apiFetch<PaginatedEventsResponse>(`/api/events?page=${pageNumber}&page_size=${pageSize}`),
    // Keep previous page data visible while the next page loads
    placeholderData: (previousData) => previousData,
  });
}

/**
 * Fetch a single event document by its ID.
 */
export function useEvent(eventId: string) {
  return useQuery<EventItem>({
    queryKey: eventKeys.detail(eventId),
    queryFn: () => apiFetch<EventItem>(`/api/events/${eventId}`),
    enabled: !!eventId,
  });
}

/**
 * Fetch media assets for a specific event (and optionally filtered by session_id).
 */
export function useEventMedia(eventId: string, sessionId?: string) {
  return useQuery<{ media_assets: unknown[] }>({
    queryKey: eventKeys.media(eventId, sessionId),
    queryFn: () => {
      let queryPath = `/api/events/${eventId}/media`;
      if (sessionId) {
        queryPath += `?session_id=${sessionId}`;
      }
      return apiFetch<{ media_assets: unknown[] }>(queryPath);
    },
    enabled: !!eventId && !!sessionId,
  });
}

/**
 * Fetch chat history for an active session.
 */
export function useChatHistory(sessionId?: string) {
  return useQuery<{ messages: unknown[] }>({
    queryKey: eventKeys.chat(sessionId),
    queryFn: () => apiFetch<{ messages: unknown[] }>(`/api/chat/${sessionId || 'undefined'}/history`),
    enabled: !!sessionId,
  });
}

/**
 * Create a new event and associated chat session via POST /api/chat/init.
 * On success, invalidates the events list cache so the new event appears.
 */
export function useCreateEvent() {
  const queryClient = useQueryClient();

  return useMutation<InitChatResponse, Error, CreateEventPayload>({
    mutationFn: (eventPayload) =>
      apiPost<InitChatResponse>('/api/chat/init', {
        name: eventPayload.name,
        description: eventPayload.description,
        event_type: eventPayload.event_type,
      }),
    onSuccess: () => {
      // Invalidate events list so the new event shows up when user navigates back
      queryClient.invalidateQueries({ queryKey: eventKeys.all });
    },
  });
}
