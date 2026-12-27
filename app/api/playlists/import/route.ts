import { getDb } from "@/lib/db";
import { getAccessToken, getProfileId } from "@/lib/session";
import { parsePlaylistId, spotifyApi } from "@/lib/spotify/api";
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

const PAGE_SIZE = 50;

export async function POST(request: Request) {
  const profileId = await getProfileId();
  const accessToken = await getAccessToken();
  if (!profileId || !accessToken) return json({ error: "No autenticado" }, 401);

  const body = await request.json().catch(() => null);
  const spotifyPlaylistId = parsePlaylistId(String(body?.url ?? ""));
  if (!spotifyPlaylistId) {
    return json({ error: "Pega una URL o ID válido de playlist de Spotify" }, 400);
  }

  const meta = await spotifyApi<{ name: string }>(
    accessToken,
    `/playlists/${spotifyPlaylistId}?fields=name`,
  );

  const tracks = new Map<
    string,
    { spotify_track_id: string; name: string; artist: string; year: number; duration_ms: number; image_url: string | null }
  >();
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
    if (!page.next || page.items.length < PAGE_SIZE) break;
  }

  const db = getDb();
  const { data: playlist, error: playlistError } = await db
    .from("playlists")
    .upsert(
      { user_id: profileId, spotify_playlist_id: spotifyPlaylistId, name: meta.name },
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

  return json({ playlistId: playlist.id, name: playlist.name, trackCount: rows.length });
}
