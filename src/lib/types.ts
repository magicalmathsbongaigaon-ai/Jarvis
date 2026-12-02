export type MemoryCategory =
  | "profile"
  | "goal"
  | "preference"
  | "person"
  | "task"
  | "meeting"
  | "fact";

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  source: "auto" | "manual" | "meeting";
  createdAt: string;
  updatedAt: string;
}

export interface WatchlistItem {
  symbol: string;
  name: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  memoriesSaved?: string[];
  actionResult?: ChatActionResult | null;
  sources?: Array<{ title: string; uri: string }>;
  searchSuggestions?: string;
}

export interface PendingCalendarEvent {
  title: string;
  startIso: string;
  endIso: string;
  description?: string;
  timeZone?: string;
}

export interface ChatActionResult {
  type:
    | "calendar_created"
    | "calendar_needs_auth"
    | "calendar_needs_write"
    | "open_morning_brief"
    | "youtube_hint"
    | "calendar_proposal"
    | "reminder_proposal"
    | "open_url";
  approvalToken?: string;
  message: string;
  event?: PendingCalendarEvent & { htmlLink?: string };
  authUrl?: string;
  url?: string;
  label?: string;
  preferApp?: boolean;
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  location?: string;
  hangoutLink?: string;
  htmlLink?: string;
  allDay?: boolean;
}

export interface YouTubeChannelStats {
  id: string;
  title: string;
  customUrl?: string;
  thumbnail?: string;
  subscriberCount: string;
  viewCount: string;
  videoCount: string;
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  publishedAt: string;
  thumbnail?: string;
  viewCount: string;
  likeCount: string;
  commentCount: string;
}

export interface YouTubeCommentItem {
  id: string; // top-level comment ID (parentId for reply)
  videoId: string;
  videoTitle: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  likeCount: number;
  publishedAt: string;
}

export interface CommentReplyDraft {
  approvalToken?: string;
  commentId: string;
  videoTitle: string;
  originalAuthor: string;
  originalComment: string;
  draftReply: string;
  posted?: boolean;
}

export interface MorningBriefData {
  generatedAt: string;
  greeting: string;
  calendarSummary: string;
  youtubeSummary: string;
  marketBrief: string;
  spokenScript: string;
  disclaimer: string;
  events: CalendarEventItem[];
  channel: YouTubeChannelStats | null;
  sources: Array<{ title: string; uri: string }>;
}

export interface MeetingSummaryData {
  title: string;
  summary: string;
  keyPoints: string[];
  actionItems: Array<{
    task: string;
    owner?: string;
    due?: string;
  }>;
  spokenRecap: string;
  savedMemories: MemoryItem[];
}

export interface AppStatusResponse {
  isWorkspaceOwner?: boolean;
  ownerAllowed?: boolean;
  hasGmailRead?: boolean;
  hasGeminiKey: boolean;
  hasElevenLabs: boolean;
  hasGoogleOAuthConfig: boolean;
  hasServerMemoryStore: boolean;
  google: {
    connected: boolean;
    email?: string;
    name?: string;
    picture?: string;
    scopes: string[];
    hasCalendarRead: boolean;
    hasCalendarWrite: boolean;
    hasYouTubeRead: boolean;
    hasYouTubeWrite: boolean;
  };
}
