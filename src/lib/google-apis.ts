import { calendarDayWindow } from "./calendar-time";
import type {
  CalendarConflict,
  CalendarEventItem,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "./types";

export async function fetchTodayCalendarEvents(
  accessToken: string,
  timeZone = "Asia/Kolkata"
): Promise<CalendarEventItem[]> {
  const window = calendarDayWindow(timeZone);
  return fetchCalendarEventsRange(accessToken, window.start, window.end, timeZone, 15);
}

export async function fetchUpcomingCalendarEvents(
  accessToken: string,
  timeZone = "Asia/Kolkata",
  days = 7
): Promise<CalendarEventItem[]> {
  const start = new Date().toISOString();
  const end = new Date(Date.now() + Math.min(30, Math.max(1, days)) * 86_400_000).toISOString();
  return fetchCalendarEventsRange(accessToken, start, end, timeZone, 40);
}

export async function fetchCalendarEventsRange(
  accessToken: string,
  timeMin: string,
  timeMax: string,
  timeZone = "Asia/Kolkata",
  maxResults = 25
): Promise<CalendarEventItem[]> {
  const url = new URL(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events"
  );
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", String(maxResults));
  url.searchParams.set("timeZone", timeZone);

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Calendar API error (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      location?: string;
      hangoutLink?: string;
      htmlLink?: string;
    }>;
  };

  return (data.items || []).map((item) => ({
    id: item.id,
    summary: item.summary || "(Untitled Event)",
    description: item.description,
    start: item.start?.dateTime || item.start?.date || "",
    end: item.end?.dateTime || item.end?.date || "",
    allDay: Boolean(item.start?.date && !item.start?.dateTime),
    location: item.location,
    hangoutLink: item.hangoutLink,
    htmlLink: item.htmlLink,
  }));
}

export function findCalendarConflicts(events: CalendarEventItem[]): CalendarConflict[] {
  const timed = events
    .filter((e) => !e.allDay && Number.isFinite(Date.parse(e.start)) && Number.isFinite(Date.parse(e.end)))
    .map((e) => ({ event: e, start: Date.parse(e.start), end: Date.parse(e.end) }))
    .sort((a, b) => a.start - b.start);

  const conflicts: CalendarConflict[] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      if (timed[j].start < timed[i].end) {
        conflicts.push({ first: timed[i].event, second: timed[j].event });
      } else {
        break;
      }
    }
  }
  return conflicts;
}

export function suggestAvailableSlots(
  events: CalendarEventItem[],
  durationMinutes = 30,
  now = new Date()
): Array<{ startIso: string; endIso: string }> {
  const durationMs = Math.min(240, Math.max(15, durationMinutes)) * 60_000;
  const busy = events
    .filter((e) => !e.allDay && Number.isFinite(Date.parse(e.start)) && Number.isFinite(Date.parse(e.end)))
    .map((e) => ({ start: Date.parse(e.start), end: Date.parse(e.end) }))
    .sort((a, b) => a.start - b.start);

  const suggestions: Array<{ startIso: string; endIso: string }> = [];
  // Scan next 48 hours in 30-minute increments during reasonable daytime hours (09:00-20:00 UTC/local heuristic)
  let cursor = Math.ceil(now.getTime() / (30 * 60_000)) * 30 * 60_000 + 30 * 60_000;
  const horizon = now.getTime() + 48 * 3_600_000;

  while (cursor + durationMs <= horizon && suggestions.length < 4) {
    const slotEnd = cursor + durationMs;
    const overlaps = busy.some((b) => cursor < b.end && slotEnd > b.start);
    if (!overlaps) {
      suggestions.push({
        startIso: new Date(cursor).toISOString(),
        endIso: new Date(slotEnd).toISOString(),
      });
      cursor += Math.max(durationMs, 60 * 60_000);
    } else {
      cursor += 30 * 60_000;
    }
  }

  return suggestions;
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  event: {
    title: string;
    startIso: string;
    endIso: string;
    description?: string;
    location?: string;
    timeZone?: string;
  }
) {
  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: event.title,
        description: event.description || "Scheduled by J.A.R.V.I.S.",
        ...(event.location ? { location: event.location } : {}),
        start: {
          dateTime: event.startIso,
          ...(event.timeZone ? { timeZone: event.timeZone } : {}),
        },
        end: {
          dateTime: event.endIso,
          ...(event.timeZone ? { timeZone: event.timeZone } : {}),
        },
      }),
      signal: AbortSignal.timeout(10000),
    }
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Calendar create error (${res.status}): ${text}`);
  }

  return (await res.json()) as {
    id: string;
    summary: string;
    htmlLink?: string;
    start?: { dateTime?: string };
    end?: { dateTime?: string };
  };
}

export async function updateGoogleCalendarEvent(
  accessToken: string,
  eventId: string,
  event: {
    title?: string;
    startIso?: string;
    endIso?: string;
    description?: string;
    location?: string;
    timeZone?: string;
  }
) {
  if (!/^[a-zA-Z0-9_-]{3,200}$/.test(eventId)) {
    throw new Error("Invalid Calendar event ID.");
  }
  const patch: Record<string, unknown> = {};
  if (event.title) patch.summary = event.title;
  if (event.description !== undefined) patch.description = event.description;
  if (event.location !== undefined) patch.location = event.location;
  if (event.startIso) {
    patch.start = {
      dateTime: event.startIso,
      ...(event.timeZone ? { timeZone: event.timeZone } : {}),
    };
  }
  if (event.endIso) {
    patch.end = {
      dateTime: event.endIso,
      ...(event.timeZone ? { timeZone: event.timeZone } : {}),
    };
  }

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(patch),
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Calendar update error (${res.status}): ${text}`);
  }
  return (await res.json()) as {
    id: string;
    summary: string;
    htmlLink?: string;
  };
}

export async function deleteGoogleCalendarEvent(
  accessToken: string,
  eventId: string
) {
  if (!/^[a-zA-Z0-9_-]{3,200}$/.test(eventId)) {
    throw new Error("Invalid Calendar event ID.");
  }
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!res.ok && res.status !== 204 && res.status !== 410) {
    const text = await res.text().catch(() => "");
    throw new Error(`Calendar cancel error (${res.status}): ${text}`);
  }
  return { deleted: true, eventId };
}

export async function fetchYouTubeDashboard(accessToken: string): Promise<{
  channel: YouTubeChannelStats | null;
  videos: YouTubeVideoItem[];
  comments: YouTubeCommentItem[];
}> {
  const chanUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
  chanUrl.searchParams.set("part", "snippet,statistics,contentDetails");
  chanUrl.searchParams.set("mine", "true");

  const chanRes = await fetch(chanUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!chanRes.ok) {
    const text = await chanRes.text().catch(() => "");
    throw new Error(`YouTube channel error (${chanRes.status}): ${text}`);
  }

  const chanData = (await chanRes.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
      statistics?: {
        subscriberCount?: string;
        viewCount?: string;
        videoCount?: string;
      };
      contentDetails?: {
        relatedPlaylists?: { uploads?: string };
      };
    }>;
  };

  const ch = chanData.items?.[0];
  if (!ch) {
    return { channel: null, videos: [], comments: [] };
  }

  const channel: YouTubeChannelStats = {
    id: ch.id,
    title: ch.snippet?.title || "My YouTube Channel",
    customUrl: ch.snippet?.customUrl,
    thumbnail:
      ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url,
    subscriberCount: ch.statistics?.subscriberCount || "0",
    viewCount: ch.statistics?.viewCount || "0",
    videoCount: ch.statistics?.videoCount || "0",
  };

  const uploadsId = ch.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsId) {
    return { channel, videos: [], comments: [] };
  }

  const plUrl = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
  plUrl.searchParams.set("part", "contentDetails");
  plUrl.searchParams.set("playlistId", uploadsId);
  plUrl.searchParams.set("maxResults", "6");

  const plRes = await fetch(plUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!plRes.ok) {
    return { channel, videos: [], comments: [] };
  }
  const plData = (await plRes.json()) as {
    items?: Array<{ contentDetails?: { videoId?: string } }>;
  };

  const videoIds = (plData.items || [])
    .map((i) => i.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));

  if (!videoIds.length) {
    return { channel, videos: [], comments: [] };
  }

  const vidUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  vidUrl.searchParams.set("part", "snippet,statistics");
  vidUrl.searchParams.set("id", videoIds.join(","));

  const vidRes = await fetch(vidUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const vidData = vidRes.ok
    ? ((await vidRes.json()) as {
        items?: Array<{
          id: string;
          snippet?: {
            title?: string;
            publishedAt?: string;
            thumbnails?: { medium?: { url?: string } };
          };
          statistics?: {
            viewCount?: string;
            likeCount?: string;
            commentCount?: string;
          };
        }>;
      })
    : { items: [] };

  const videos: YouTubeVideoItem[] = (vidData.items || []).map((v) => ({
    id: v.id,
    title: v.snippet?.title || "Untitled Video",
    publishedAt: v.snippet?.publishedAt || "",
    thumbnail: v.snippet?.thumbnails?.medium?.url,
    viewCount: v.statistics?.viewCount || "0",
    likeCount: v.statistics?.likeCount || "0",
    commentCount: v.statistics?.commentCount || "0",
  }));

  const comments: YouTubeCommentItem[] = [];
  for (const video of videos.slice(0, 3)) {
    try {
      const cUrl = new URL(
        "https://www.googleapis.com/youtube/v3/commentThreads"
      );
      cUrl.searchParams.set("part", "snippet");
      cUrl.searchParams.set("videoId", video.id);
      cUrl.searchParams.set("order", "relevance");
      cUrl.searchParams.set("maxResults", "4");
      cUrl.searchParams.set("textFormat", "plainText");

      const cRes = await fetch(cUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      if (!cRes.ok) continue;

      const cData = (await cRes.json()) as {
        items?: Array<{
          id: string;
          snippet?: {
            topLevelComment?: {
              id: string;
              snippet?: {
                authorDisplayName?: string;
                authorProfileImageUrl?: string;
                textDisplay?: string;
                likeCount?: number;
                publishedAt?: string;
              };
            };
          };
        }>;
      };

      for (const thread of cData.items || []) {
        const top = thread.snippet?.topLevelComment;
        if (!top?.snippet?.textDisplay) continue;
        comments.push({
          id: top.id,
          videoId: video.id,
          videoTitle: video.title,
          authorName: top.snippet.authorDisplayName || "Viewer",
          authorAvatar: top.snippet.authorProfileImageUrl,
          text: top.snippet.textDisplay,
          likeCount: top.snippet.likeCount || 0,
          publishedAt: top.snippet.publishedAt || "",
        });
      }
    } catch {
      // Skip videos with disabled comments
    }
  }

  return { channel, videos, comments };
}

export async function verifyYouTubeComment(accessToken: string, id: string) {
  if (!/^[a-zA-Z0-9_.-]{5,200}$/.test(id)) {
    throw new Error(
      "Invalid comment ID. Refresh comments and prepare a fresh draft."
    );
  }
  const url = new URL("https://www.googleapis.com/youtube/v3/comments");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("id", id);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(
      "Could not verify this YouTube comment. Reconnect Google or refresh comments."
    );
  }
  const data = (await response.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        parentId?: string;
        textOriginal?: string;
        authorDisplayName?: string;
      };
    }>;
  };
  const comment = data.items?.find((item) => item.id === id && !item.snippet?.parentId);
  if (!comment) {
    throw new Error(
      "This parent comment no longer exists or is unavailable. Refresh comments and regenerate the reply."
    );
  }
  return comment;
}

export async function postYouTubeCommentReply(
  accessToken: string,
  parentId: string,
  textOriginal: string
) {
  await verifyYouTubeComment(accessToken, parentId);
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/comments?part=snippet",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        snippet: {
          parentId,
          textOriginal,
        },
      }),
    }
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      res.status === 404 || text.includes("parentCommentNotFound")
        ? "The parent comment was removed or became unavailable. Refresh comments and regenerate the reply."
        : "YouTube did not confirm this reply. Check its permissions and the comment before trying again."
    );
  }

  return res.json();
}
