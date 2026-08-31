// Server -> client WebSocket message types
export const WS_MESSAGE_TYPES = {
  TRANSCRIPT: 'transcript',
  MESSAGE: 'message',
  STATE_UPDATE: 'state_update',
  ERROR: 'error',
  INTERRUPTED: 'interrupted',
  STREAM: 'stream',
} as const;

export type WsMessageType = typeof WS_MESSAGE_TYPES[keyof typeof WS_MESSAGE_TYPES];

// Client -> server WebSocket message types
export const WS_CLIENT_MESSAGE_TYPES = {
  TEXT: 'text',
  END_OF_TURN: 'end_of_turn',
} as const;

export type WsClientMessageType = typeof WS_CLIENT_MESSAGE_TYPES[keyof typeof WS_CLIENT_MESSAGE_TYPES];

// Server -> client WebSocket message envelope
export interface WsAgentMessage {
  type: 'message' | 'thinking' | 'error' | 'state_update' | 'stream' | 'transcript' | 'interrupted';
  author?: string;
  text?: string;
  media_refs?: MediaRef[];
  html_content?: string;
  event_info?: Record<string, unknown>;
  workspace_results?: WorkspaceResult[];
  role?: 'user' | 'agent';
  partial?: boolean;
  go_away?: boolean;
}

export interface WorkspaceResult {
  action: string;
  status: 'success' | 'error';
  message: string;
  link?: string;
  error_code?: string;
  action_type?: string; // 'calendar_event', 'task', 'email_draft'
}

export interface ChatMessage {
  role: 'user' | 'agent';
  text: string;
  mediaRefs?: MediaRef[];
  timestamp: string;
  workspaceResults?: WorkspaceResult[];
}

export interface ContentCard {
  id: string;
  title: string;
  asset_type: AssetType;
  content_category: string;
  public_url: string;
  thumbnail_url?: string;
  html_content?: string;
  rich_content?: string;
  subject?: string;
  created_at: string;
  root_asset_id?: string;
  parent_asset_id?: string | null;
  version?: number;
  revision_notes?: string;
  versions?: ContentCard[];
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
  root_asset_id?: string;
  parent_asset_id?: string | null;
  version?: number;
  revision_notes?: string;
}
