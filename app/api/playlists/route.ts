import { getDb } from "@/lib/db";
import { getAccessToken, getProfileId } from "@/lib/session";
import { SpotifyApiError, spotifyApi } from "@/lib/spotify/api";
import {
  clearSpotifyRateLimit,
  getSpotifyRateLimit,
  recordSpotifyRateLimit,
} from "@/lib/spotify/rate-limit";
import { json } from "@/lib/http";

type SpotifyPlaylistList = {
  items: ({ id: string; name: string; images?: { url: string }[] | null } | null)[];
  next: string | null;
};

const PAGE_SIZE = 50;
const CATALOG_CACHE_MS = 15 * 60 * 1000;

type PlaylistEntry = NonNullable<SpotifyPlaylistList["items"][number]>;
type PlaylistCatalog = { playlists: PlaylistEntry[] };

const catalogCache = new Map<string, { catalog: PlaylistCatalog; expiresAt: number }>();
const catalogRequests = new Map<string, Promise<PlaylistCatalog>>();

export async function GET() {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const cached = catalogCache.get(profileId);
  let catalog = cached?.expiresAt && cached.expiresAt > Date.now() ? cached.catalog : undefined;
  let spotifyLimited = false;
  let spotifyRetryAfter: string | null = null;
  let spotifyLimitReason: string | null = null;
  const cooldown = getSpotifyRateLimit(profileId);
  if (!catalog && cooldown) {
    spotifyLimited = true;
    spotifyRetryAfter = cooldown.retryAfter;
    spotifyLimitReason = cooldown.reason;
    catalog = cached?.catalog ?? { playlists: [] };
  }

  if (!catalog) {
    const accessToken = await getAccessToken();
    if (!accessToken) return json({ error: "No autenticado" }, 401);

    let request = catalogRequests.get(profileId);
    if (!request) {
      request = loadCatalog(accessToken);
      catalogRequests.set(profileId, request);
    }

    try {
      catalog = await request;
      catalogCache.set(profileId, { catalog, expiresAt: Date.now() + CATALOG_CACHE_MS });
      clearSpotifyRateLimit(profileId);
    } catch (error) {
      if (error instanceof SpotifyApiError && error.status === 429) {
        spotifyLimited = true;
        spotifyRetryAfter = error.retryAfter;
        spotifyLimitReason = error.reason;
        recordSpotifyRateLimit(profileId, error.retryAfter, error.reason);
      }
      if (cached) {
        catalog = cached.catalog;
      } else if (error instanceof SpotifyApiError && error.status === 429) {
        catalog = {
          playlists: [],
        };
        spotifyLimited = true;
      } else {
        return json({ error: "No se pudieron cargar tus playlists de Spotify." }, 502);
      }
    } finally {
      if (catalogRequests.get(profileId) === request) catalogRequests.delete(profileId);
    }
  }

  const db = getDb();
  const { data: savedPlaylists, error: savedPlaylistsError } = await db
    .from("playlists")
    .select("name, spotify_playlist_id, image_url")
    .eq("user_id", profileId)
    .order("created_at", { ascending: false });
  if (savedPlaylistsError) return json({ error: savedPlaylistsError.message }, 500);

  if (!spotifyLimited) {
    const catalogById = new Map(catalog.playlists.map((playlist) => [playlist.id, playlist]));
    const imageUpdates = (savedPlaylists ?? []).flatMap((saved) => {
      const current = catalogById.get(saved.spotify_playlist_id);
      return current
        ? [{
            user_id: profileId,
            spotify_playlist_id: saved.spotify_playlist_id,
            name: current.name,
            image_url: current.images?.[0]?.url ?? null,
          }]
        : [];
    });
    if (imageUpdates.length > 0) {
      const { error: imageUpdateError } = await db
        .from("playlists")
        .upsert(imageUpdates, { onConflict: "user_id,spotify_playlist_id" });
      if (imageUpdateError) return json({ error: imageUpdateError.message }, 500);
    }
  }

  const userPlaylists = spotifyLimited
    ? (savedPlaylists ?? []).map((playlist) => ({
        id: playlist.spotify_playlist_id,
        name: playlist.name,
        images: playlist.image_url ? [{ url: playlist.image_url }] : null,
      }))
    : catalog.playlists;

  return json({
    playlists: userPlaylists.map((p) => ({ id: p.id, name: p.name, image: p.images?.[0]?.url ?? null })),
    spotifyLimited,
    retryAfter: spotifyRetryAfter,
    spotifyLimitReason,
  });
}

async function loadCatalog(accessToken: string): Promise<PlaylistCatalog> {
  const playlists: PlaylistEntry[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await spotifyApi<SpotifyPlaylistList>(
      accessToken,
      `/me/playlists?limit=${PAGE_SIZE}&offset=${offset}`,
    );
    playlists.push(...page.items.filter((item): item is PlaylistEntry => Boolean(item)));
    if (!page.next || page.items.length === 0) break;
  }

  return { playlists };
}
