import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/game";
import { json } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Playlist no encontrada" }, 404);

  const db = getDb();
  const { data: playlist, error: playlistError } = await db
    .from("public_playlists")
    .select("id, name")
    .eq("id", id)
    .maybeSingle();
  if (playlistError) return json({ error: "No se pudo leer la playlist." }, 500);
  if (!playlist) return json({ error: "Playlist no encontrada" }, 404);

  const { data: tracks, error: tracksError } = await db
    .from("public_tracks")
    .select("id, name, artist, year, spotify_track_id, duration_ms, image_url")
    .eq("public_playlist_id", playlist.id);
  if (tracksError) return json({ error: "No se pudieron leer las canciones." }, 500);

  return json({
    name: playlist.name,
    tracks: (tracks ?? []).map((track) => ({
      id: track.id,
      name: track.name,
      artist: track.artist,
      year: track.year,
      spotifyTrackId: track.spotify_track_id,
      durationMs: track.duration_ms ?? 0,
      imageUrl: track.image_url,
    })),
  });
}
