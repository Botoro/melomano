import { getDb } from "@/lib/db";
import { getProfileId } from "@/lib/session";
import { isUuid } from "@/lib/game";
import { json } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Playlist no encontrada" }, 404);

  const db = getDb();
  const { data: playlist } = await db
    .from("playlists")
    .select("id, name")
    .eq("id", id)
    .eq("user_id", profileId)
    .maybeSingle();
  if (!playlist) return json({ error: "Playlist no encontrada" }, 404);

  const { data: tracks, error } = await db
    .from("tracks")
    .select("id, name, artist, year, spotify_track_id, duration_ms, image_url")
    .eq("playlist_id", id);
  if (error) return json({ error: error.message }, 500);

  return json({
    name: playlist.name,
    tracks: tracks.map((t) => ({
      id: t.id,
      name: t.name,
      artist: t.artist,
      year: t.year,
      spotifyTrackId: t.spotify_track_id,
      durationMs: t.duration_ms ?? 0,
      imageUrl: t.image_url,
    })),
  });
}
