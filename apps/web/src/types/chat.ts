// Server -> client WebSocket message types
export const WS_MESSAGE_TYPES = {
  MESSAGE: 'message',
  STATE_UPDATE: 'state_update',
  ERROR: 'error',
  STREAM: 'stream',
} as const;

export type WsMessageType = typeof WS_MESSAGE_TYPES[keyof typeof WS_MESSAGE_TYPES];

// Server -> client WebSocket message envelope
export interface WsAgentMessage {
  type: 'message' | 'thinking' | 'error' | 'state_update' | 'stream';
  author?: string;
  text?: string;
  media_refs?: MediaRef[];
  html_content?: string;
  event_info?: Record<string, unknown>;
}

export const ASSET_TYPES = {
  IMAGE: 'image',
  VIDEO: 'video',
  DOCUMENT: 'document',
} as const;

export type AssetType = typeof ASSET_TYPES[keyof typeof ASSET_TYPES];

export interface MediaRef {
  asset_id: string;
  url: string;
  thumbnail_url?: string;
  mime_type: string;
  asset_type: AssetType;
  title?: string;
  content_category?: string;
  html_content?: string;
  subject?: string;
}

export interface ChatMessage {
  role: 'user' | 'agent';
  text: string;
  mediaRefs?: MediaRef[];
  timestamp: string;
}

export interface ContentCard {
  id: string;
  title: string;
  asset_type: AssetType;
  content_category: string;
  public_url: string;
  thumbnail_url?: string;
  html_content?: string;
  subject?: string;
  created_at: string;
}
