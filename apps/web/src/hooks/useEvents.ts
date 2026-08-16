import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

export interface EventItem {
  id: string;
  name: string;
  description?: string;
  created_at?: string;
  start_time?: string;
  status?: string;
  metadata?: {
    event_type?: string;
    mode?: string;
    location?: string;
    target_audience?: string;
    theme?: string;
  };
}

const INITIAL_MOCK_EVENTS: EventItem[] = [
  {
    id: "evt-dev-summit-2026",
    name: "Global AI & Agent Developers Summit 2026",
    description: "A premier gathering of AI engineers and multi-agent architects building next-gen autonomous applications.",
    created_at: new Date(Date.now() - 86400000 * 2).toISOString(),
    start_time: "2026-10-15T09:00:00+05:30",
    status: "active",
    metadata: {
      event_type: "Conference",
      mode: "Hybrid",
      location: "San Francisco & Online",
      target_audience: "AI Engineers & Developers",
      theme: "Autonomous Futures"
    }
  },
  {
    id: "evt-hackathon-kickoff",
    name: "Agentic Hackathon Kickoff & Jam Session",
    description: "Hands-on collaborative session designing multimodal event storytelling and creative tools.",
    created_at: new Date(Date.now() - 86400000).toISOString(),
    start_time: "2026-09-01T14:00:00+05:30",
    status: "active",
    metadata: {
      event_type: "Hackathon",
      mode: "Online",
      location: "Discord & Live Stream",
      target_audience: "Hackathon Participants",
      theme: "Creative Agents"
    }
  },
  {
    id: "evt-community-meetup",
    name: "Full-Stack AI Community Meetup",
    description: "Casual evening meetup discussing Google ADK, Gemini 2.5/3.x, and real-time audio workflows.",
    created_at: new Date().toISOString(),
    start_time: "2026-08-28T18:30:00+05:30",
    status: "active",
    metadata: {
      event_type: "Meetup",
      mode: "Offline",
      location: "Downtown Innovation Hub",
      target_audience: "Local Tech Community",
      theme: "Modern AI Engineering"
    }
  }
];

let localEventsStore: EventItem[] = [...INITIAL_MOCK_EVENTS];

export function useEvents() {
  return useQuery({
    queryKey: ['events'],
    queryFn: async () => {
      return { items: [...localEventsStore] };
    },
  });
}

export function useEvent(id: string) {
  return useQuery({
    queryKey: ['events', id],
    queryFn: async () => {
      const found = localEventsStore.find(e => e.id === id);
      if (found) return found;
      return {
        id,
        name: "New Event Space",
        description: "Explore ideas, generate visuals, and plan event logistics with your AI agent.",
        created_at: new Date().toISOString(),
        status: "active",
        metadata: {
          event_type: "Conference",
          mode: "Online"
        }
      } as EventItem;
    },
  });
}

export function useCreateEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (eventData: { name: string; description?: string; event_type?: string }) => {
      const newId = `evt-${Date.now().toString(36)}`;
      const newEvent: EventItem = {
        id: newId,
        name: eventData.name,
        description: eventData.description,
        created_at: new Date().toISOString(),
        status: "active",
        metadata: {
          event_type: eventData.event_type || "Meetup",
          mode: "Online"
        }
      };
      localEventsStore = [newEvent, ...localEventsStore];
      return { event_id: newId, event: newEvent };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
    }
  });
}
