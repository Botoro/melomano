import { getDb } from "@/lib/db";
import { getProfileId } from "@/lib/session";
import { isUuid } from "@/lib/game";
import { json } from "@/lib/http";

export async function GET() {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const db = getDb();
  const { data, error } = await db
    .from("group_playlist_history")
    .select("playlists!inner(name, spotify_playlist_id, image_url)")
    .eq("user_id", profileId)
    .order("last_played_at", { ascending: false })
    .limit(50);
  if (error) return json({ error: error.message }, 500);

  const playlists = (data ?? []).flatMap((entry) => {
    const related = entry.playlists as unknown as
      | { name: string; spotify_playlist_id: string; image_url: string | null }
      | { name: string; spotify_playlist_id: string; image_url: string | null }[]
      | null;
    const playlist = Array.isArray(related) ? related[0] : related;
    return playlist
      ? [{ id: playlist.spotify_playlist_id, name: playlist.name, image: playlist.image_url }]
      : [];
  });

  return json({ playlists });
}

export async function POST(request: Request) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const body = await request.json().catch(() => null);
  const playlistId = body?.playlistId;
  if (typeof playlistId !== "string" || !isUuid(playlistId)) {
    return json({ error: "Playlist no válida" }, 400);
  }

  const db = getDb();
  const { data: playlist } = await db
    .from("playlists")
    .select("id")
    .eq("id", playlistId)
    .eq("user_id", profileId)
    .maybeSingle();
  if (!playlist) return json({ error: "Playlist no encontrada" }, 404);

  const { error } = await db
    .from("group_playlist_history")
    .upsert(
      { user_id: profileId, playlist_id: playlistId, last_played_at: new Date().toISOString() },
      { onConflict: "user_id,playlist_id" },
    );
  if (error) return json({ error: error.message }, 500);

  return json({ recorded: true });
}
