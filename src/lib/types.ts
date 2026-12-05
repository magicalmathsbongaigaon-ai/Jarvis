export type MemoryCategory =
  | "profile"
  | "goal"
  | "preference"
  | "person"
  | "task"
  | "meeting"
  | "project"
  | "episodic"
  | "fact";

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  source: "auto" | "manual" | "meeting" | "mission";
  createdAt: string;
  updatedAt: string;
  importance?: number; // 1-5
  confidence?: number; // 0-1
  supersededBy?: string;
}

export interface WatchlistItem {
  symbol: string;
  name: string;
}

export interface VoiceSettings {
  autoSpeak: boolean;
  wakeWordEnabled: boolean;
  conversationEnabled: boolean;
  bargeInEnabled: boolean;
  useBrowserVoice: boolean;
  speechLang: string;
  rate: number;
  pitch: number;
  preferredVoiceName?: string;
}

export interface ProactiveSettings {
  morningBriefEnabled: boolean;
  calendarRemindersEnabled: boolean;
  emailAlertsEnabled: boolean;
  taskFollowUpsEnabled: boolean;
  projectUpdatesEnabled: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
}

export interface UserPreferences {
  preferredProvider: "auto" | "gemini" | "openai";
  voice: VoiceSettings;
  proactive: ProactiveSettings;
  updatedAt: string;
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
  confidence?: "high" | "medium" | "low";
  uncertaintyNote?: string;
  toolsUsed?: string[];
}

export interface PendingCalendarEvent {
  eventId?: string;
  title: string;
  startIso: string;
  endIso: string;
  description?: string;
  location?: string;
  timeZone?: string;
}

export interface PendingEmailAction {
  to: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
}

export interface ChatActionResult {
  type:
    | "calendar_created"
    | "calendar_needs_auth"
    | "calendar_needs_write"
    | "calendar_proposal"
    | "calendar_update_proposal"
    | "calendar_cancel_proposal"
    | "gmail_send_proposal"
    | "gmail_needs_send"
    | "open_morning_brief"
    | "youtube_hint"
    | "reminder_proposal"
    | "mission_created"
    | "open_url";
  approvalToken?: string;
  message: string;
  event?: PendingCalendarEvent & { htmlLink?: string };
  emailDraft?: PendingEmailAction;
  missionId?: string;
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
  description?: string;
  hangoutLink?: string;
  htmlLink?: string;
  allDay?: boolean;
}

export interface CalendarConflict {
  first: CalendarEventItem;
  second: CalendarEventItem;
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

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  kind: string;
  status: "proposed" | "approved" | "rejected" | "cancelled" | "executing" | "done" | "uncertain" | "failed";
  summary: string;
  detail?: string;
}

export type MissionStatus =
  | "planned"
  | "running"
  | "waiting_approval"
  | "paused"
  | "completed"
  | "cancelled"
  | "failed";

export type MissionStepTool =
  | "memory_search"
  | "calendar_read"
  | "gmail_triage"
  | "youtube_stats"
  | "web_research"
  | "synthesize_report"
  | "propose_calendar"
  | "propose_reminder"
  | "propose_email";

export interface MissionStep {
  id: string;
  title: string;
  tool: MissionStepTool;
  input: string;
  status: "pending" | "running" | "waiting_approval" | "done" | "failed" | "skipped";
  output?: string;
  error?: string;
  approvalToken?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface MissionRecord {
  id: string;
  goal: string;
  status: MissionStatus;
  steps: MissionStep[];
  finalResult?: string;
  sources?: Array<{ title: string; uri: string }>;
  error?: string;
  createdAt: string;
  updatedAt: string;
  timeoutMs: number;
  maxSteps: number;
}

export interface ProactiveAlert {
  id: string;
  category: "calendar" | "email" | "task" | "project" | "brief";
  severity: "info" | "attention";
  title: string;
  detail: string;
  timestamp: string;
  actionHref?: string;
}

export interface AppStatusResponse {
  isWorkspaceOwner?: boolean;
  ownerAllowed?: boolean;
  hasGmailRead?: boolean;
  hasGmailSend?: boolean;
  hasGeminiKey: boolean;
  hasOpenAIKey?: boolean;
  aiProviders?: {
    active: string;
    configured: string[];
    model: string;
  };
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
