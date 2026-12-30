import { getDb } from "@/lib/db";
import { getAccessToken, getProfileId } from "@/lib/session";
import { parsePlaylistId, SpotifyApiError, spotifyApi } from "@/lib/spotify/api";
import { getSpotifyRateLimit, recordSpotifyRateLimit } from "@/lib/spotify/rate-limit";
import { json } from "@/lib/http";

type SpotifyTrack = {
  id: string;
  type: string;
  name: string;
  artists: { name: string }[];
  album?: { release_date?: string; images?: { url: string }[] };
  duration_ms?: number;
  is_local?: boolean;
};

type SpotifyPlaylistItems = {
  items: ({ item?: SpotifyTrack | null; track?: SpotifyTrack | null } | null)[];
  next: string | null;
};

type SpotifyPlaylistMetadata = {
  name: string;
  images?: { url: string }[] | null;
};

const PAGE_SIZE = 50;

export async function POST(request: Request) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const body = await request.json().catch(() => null);
  const spotifyPlaylistId = parsePlaylistId(String(body?.url ?? ""));
  const forceSync = body?.forceSync === true;
  if (!spotifyPlaylistId) {
    return json({ error: "Pega una URL o ID válido de playlist de Spotify" }, 400);
  }

  const db = getDb();
  const { data: savedPlaylist, error: savedPlaylistError } = await db
    .from("playlists")
    .select("id, name")
    .eq("user_id", profileId)
    .eq("spotify_playlist_id", spotifyPlaylistId)
    .maybeSingle();
  if (savedPlaylistError) return json({ error: savedPlaylistError.message }, 500);

  if (savedPlaylist && !forceSync) {
    const { count, error: countError } = await db
      .from("tracks")
      .select("id", { count: "exact", head: true })
      .eq("playlist_id", savedPlaylist.id);
    if (countError) return json({ error: countError.message }, 500);
    if (count && count > 0) {
      return json({
        playlistId: savedPlaylist.id,
        name: savedPlaylist.name,
        trackCount: count,
        cached: true,
      });
    }
  }

  const cooldown = getSpotifyRateLimit(profileId);
  if (cooldown) {
    const response = json(
      {
        error: cooldown.reason === "QUOTA_EXCEEDED"
          ? "Spotify agotó la cuota de esta app; espera el tiempo indicado antes de intentar otra playlist."
          : "Spotify está limitando las solicitudes; espera antes de intentar otra playlist.",
        retryAfter: cooldown.retryAfter,
        reason: cooldown.reason,
      },
      429,
    );
    response.headers.set("Retry-After", cooldown.retryAfter);
    return response;
  }

  const accessToken = await getAccessToken();
  if (!accessToken) return json({ error: "No autenticado" }, 401);

  let playlistName: string;
  let playlistImageUrl: string | null = null;
  const tracks = new Map<
    string,
    { spotify_track_id: string; name: string; artist: string; year: number; duration_ms: number; image_url: string | null }
  >();
  try {
    const meta = await spotifyApi<SpotifyPlaylistMetadata>(
      accessToken,
      `/playlists/${spotifyPlaylistId}?fields=name,images`,
    );
    playlistName = meta.name;
    playlistImageUrl = meta.images?.[0]?.url ?? null;

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await spotifyApi<SpotifyPlaylistItems>(
        accessToken,
        `/playlists/${spotifyPlaylistId}/items?limit=${PAGE_SIZE}&offset=${offset}&additional_types=track`,
      );
      for (const entry of page.items) {
        const track = entry?.item ?? entry?.track;
        const year = Number.parseInt(track?.album?.release_date?.slice(0, 4) ?? "", 10);
        if (!track || track.type !== "track" || track.is_local || !track.id || Number.isNaN(year)) continue;
        tracks.set(track.id, {
          spotify_track_id: track.id,
          name: track.name,
          artist: track.artists.map((a) => a.name).join(", "),
          year,
          duration_ms: track.duration_ms ?? 0,
          image_url: track.album?.images?.[0]?.url ?? null,
        });
      }
      if (!page.next || page.items.length === 0) break;
    }
  } catch (error) {
    if (error instanceof SpotifyApiError) {
      if (error.status === 429) {
        recordSpotifyRateLimit(profileId, error.retryAfter, error.reason);
      }
      const status = error.status === 429 ? 429 : error.status === 404 ? 404 : 502;
      const response = json(
        {
          error: error.reason === "QUOTA_EXCEEDED"
            ? "Spotify agotó la cuota de esta app; espera el tiempo indicado antes de intentar actualizar la playlist."
            : error.status === 429
              ? "Spotify sigue limitando las solicitudes; espera el tiempo indicado e inténtalo de nuevo."
              : "No se pudo obtener la playlist desde Spotify.",
          retryAfter: error.retryAfter,
          reason: error.reason,
        },
        status,
      );
      if (status === 429 && error.retryAfter) {
        response.headers.set("Retry-After", error.retryAfter);
      }
      return response;
    }
    return json({ error: "No se pudo obtener la playlist desde Spotify." }, 502);
  }

  if (tracks.size === 0) {
    return json(
      { error: "Spotify no devolvió canciones compatibles; la copia local no se modificó." },
      422,
    );
  }

  const { data: playlist, error: playlistError } = await db
    .from("playlists")
    .upsert(
      {
        user_id: profileId,
        spotify_playlist_id: spotifyPlaylistId,
        name: playlistName,
        image_url: playlistImageUrl,
      },
      { onConflict: "user_id,spotify_playlist_id" },
    )
    .select("id, name")
    .single();
  if (playlistError) return json({ error: playlistError.message }, 500);

  const rows = [...tracks.values()].map((t) => ({ ...t, playlist_id: playlist.id }));
  if (rows.length > 0) {
    const { error: tracksError } = await db
      .from("tracks")
      .upsert(rows, { onConflict: "playlist_id,spotify_track_id" });
    if (tracksError) return json({ error: tracksError.message }, 500);
  }

  const { data: existingTracks, error: existingTracksError } = await db
    .from("tracks")
    .select("id, spotify_track_id")
    .eq("playlist_id", playlist.id);
  if (existingTracksError) return json({ error: existingTracksError.message }, 500);

  const currentTrackIds = new Set(rows.map((track) => track.spotify_track_id));
  const staleTrackIds = existingTracks
    .filter((track) => !currentTrackIds.has(track.spotify_track_id))
    .map((track) => track.id);

  if (staleTrackIds.length > 0) {
    const { error: deleteError } = await db.from("tracks").delete().in("id", staleTrackIds);
    if (deleteError) return json({ error: deleteError.message }, 500);
  }

  return json({ playlistId: playlist.id, name: playlist.name, trackCount: rows.length });
}
