/**
 * Shared Types and Constants for EventMocha
 */

export const EVENT_CATEGORIES = [
  "Tech & Hackathon",
  "Meetup & Community",
  "Conference & Summit",
  "Celebration & Party",
  "Workshop & Webinar",
  "Other"
] as const;

export type EventCategory = typeof EVENT_CATEGORIES[number];

export interface EventMetadata {
  event_type?: string;
  theme?: string;
  target_audience?: string;
  budget_level?: string;
}

export interface EventModel {
  id: string;
  name: string;
  description?: string;
  date?: string;
  time?: string;
  location?: string;
  category?: EventCategory;
  metadata?: EventMetadata;
  created_at?: string;
  updated_at?: string;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  timestamp: string;
}
