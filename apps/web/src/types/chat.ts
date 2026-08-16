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
