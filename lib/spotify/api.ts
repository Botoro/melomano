import "server-only";

export class SpotifyApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter: string | null = null,
    public reason: string | null = null,
  ) {
    super(message);
  }
}

const MAX_RATE_LIMIT_RETRIES = 3;

function retryDelayMs(header: string | null): number | null {
  if (!header) return null;

  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;

  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function spotifyApi<T>(
  accessToken: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  for (let retry = 0; ; retry++) {
    const res = await fetch(`https://api.spotify.com/v1${path}`, {
      ...init,
      headers: {
        ...init?.headers,
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
    });

    if (res.ok) {
      if (res.status === 204) return undefined as T;
      return res.json();
    }

    const retryAfter = res.headers.get("Retry-After");
    const detail = await res.text();
    let reason: string | null = null;
    try {
      reason = JSON.parse(detail)?.error?.reason ?? null;
    } catch {
      // Some Spotify error responses are not JSON.
    }

    if (res.status === 429 && reason !== "QUOTA_EXCEEDED" && retry < MAX_RATE_LIMIT_RETRIES) {
      const delay = retryDelayMs(retryAfter);
      if (delay !== null) {
        await wait(delay);
        continue;
      }
    }

    throw new SpotifyApiError(
      res.status,
      `Spotify ${res.status}: ${detail.slice(0, 200)}`,
      retryAfter,
      reason,
    );
  }
}

export function parsePlaylistId(input: string): string | null {
  const trimmed = input.trim();
  const uri = trimmed.match(/^spotify:playlist:([A-Za-z0-9]+)$/);
  if (uri) return uri[1];
  const url = trimmed.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?playlist\/([A-Za-z0-9]+)/);
  if (url) return url[1];
  if (/^[A-Za-z0-9]{10,}$/.test(trimmed)) return trimmed;
  return null;
}
